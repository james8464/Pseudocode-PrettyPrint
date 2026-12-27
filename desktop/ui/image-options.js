import {
  imageSettings,
  setImageSettings,
  previewImage,
  renderSvg,
  pngPages,
  maxLinesPerPng,
} from "./image.js";
import { readLocal, writeLocal } from "./workspace.js";
import { zipFiles } from "./documents.js";

export function setupImages({ get, outputRuns, currentTheme, status, saveOutput }) {
  const key = "prettyprint.images.v1";
  let options = imageSettings(readLocal(key));
  setImageSettings(options);
  let snapshot = [];
  let timer;
  let exporting = false;

  const dialog = document.createElement("dialog");
  dialog.id = "image-options";
  dialog.setAttribute("aria-labelledby", "image-heading");
  dialog.innerHTML = `
    <form id="image-settings">
      <h2 id="image-heading">Image settings</h2>
      <div id="image-stage"></div>
      <p id="image-caption" role="status"></p>
      <div class="image-grid">
        <label>Background
          <select name="background">
            <option value="theme">Match theme</option>
            <option value="transparent">Transparent</option>
            <option value="solid">Solid colour</option>
            <option value="gradient">Gradient</option>
          </select>
        </label>
        <label>PNG scale
          <select name="scale">
            <option value="0">Automatic</option>
            <option value="1">1×</option>
            <option value="2">2×</option>
            <option value="3">3×</option>
          </select>
        </label>
        <label>Colour<input name="start" type="color"></label>
        <label>End colour<input name="end" type="color"></label>
        <label>Padding (px)<input name="padding" type="number" min="0" max="96" placeholder="Automatic"></label>
        <label>Corner radius (px)<input name="radius" type="number" required min="0" max="64"></label>
        <label>Title<input name="title" type="text" maxlength="60" placeholder="Optional"></label>
        <label>Lines per PNG<input name="linesPerPage" type="number" min="1" max="${maxLinesPerPng}" placeholder="Automatic"></label>
        <label class="image-check"><input name="frame" type="checkbox"> Window frame</label>
        <label class="image-check"><input name="numbers" type="checkbox"> Line numbers</label>
      </div>
      <div class="dialog-actions">
        <button type="button" id="image-reset">Reset</button>
        <span class="spacer"></span>
        <button type="button" id="image-cancel">Cancel</button>
        <button class="primary" type="submit">Apply</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const form = get("image-settings");
  const controls = form.elements;
  const stage = get("image-stage");
  const caption = get("image-caption");

  function draft() {
    return imageSettings({
      padding: controls.padding.valueAsNumber,
      radius: controls.radius.valueAsNumber,
      scale: Number(controls.scale.value),
      linesPerPage: controls.linesPerPage.valueAsNumber,
      title: controls.title.value,
      background: controls.background.value,
      start: controls.start.value,
      end: controls.end.value,
      frame: controls.frame.checked,
      numbers: controls.numbers.checked,
    });
  }

  function clearPreview() {
    const canvas = stage.querySelector("canvas");
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    stage.replaceChildren();
  }

  function showPreview() {
    clearTimeout(timer);
    clearPreview();
    if (!snapshot.length) {
      caption.textContent = "Enter pseudocode to preview your image.";
      return;
    }
    try {
      const { canvas, multiple } = previewImage(snapshot, currentTheme(), draft());
      canvas.setAttribute("aria-label", "Image preview");
      stage.append(canvas);
      const note = multiple
        ? " · First page shown. Export PNG saves a ZIP of all pages."
        : " · Applies to PNG and SVG";
      caption.textContent = canvas.width + " × " + canvas.height + " px" + note;
    } catch (error) {
      caption.textContent = error.message;
    }
  }

  function showColours() {
    const background = controls.background.value;
    controls.start.parentElement.hidden = background !== "solid" && background !== "gradient";
    controls.end.parentElement.hidden = background !== "gradient";
  }

  function loadFields(values) {
    for (const [name, value] of Object.entries(values)) {
      if (typeof value === "boolean") controls[name].checked = value;
      else controls[name].value = value ?? "";
    }
    showColours();
    showPreview();
  }

  form.addEventListener("input", () => {
    showColours();
    clearTimeout(timer);
    timer = setTimeout(showPreview, 100);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    options = draft();
    setImageSettings(options);
    if (!writeLocal(key, options)) status("Image settings apply until this window closes.", true);
    dialog.close();
  });
  get("image-cancel").addEventListener("click", () => dialog.close());
  get("image-reset").addEventListener("click", () => loadFields(imageSettings()));
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    snapshot = [];
    clearPreview();
  });

  function open() {
    snapshot = get("source").value.trim() ? outputRuns() : [];
    loadFields(options);
    dialog.showModal();
  }

  async function exportImage(kind, base = "Pseudocode", runs = outputRuns()) {
    if (exporting) return;
    if (!runs.length) return;
    const theme = currentTheme();
    exporting = true;
    try {
      if (kind === "svg") {
        return await saveOutput(base + ".svg", renderSvg(runs, theme, options), "svg");
      }
      const pages = pngPages(runs, theme, options);
      const first = await pages.next();
      const second = await pages.next();
      if (second.done) {
        return await saveOutput(base + ".png", first.value, "png");
      }
      const files = [];
      let bytes = 0;
      async function appendPage(image) {
        const index = files.length + 1;
        bytes += image.size;
        // bound the archive before base64 encoding on the desktop
        if (bytes > 32_000_000) {
          throw new Error("Too many images. Reduce the PNG scale or export a text document.");
        }
        status("Rendering image " + index + "…");
        const name = "Page-" + String(index).padStart(3, "0") + ".png";
        files.push({ name, data: new Uint8Array(await image.arrayBuffer()) });
      }
      await appendPage(first.value);
      await appendPage(second.value);
      for await (const image of pages) await appendPage(image);
      return await saveOutput(base + ".zip", zipFiles(files), "zip");
    } finally {
      exporting = false;
    }
  }

  return { open, exportImage };
}
