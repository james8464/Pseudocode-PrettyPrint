import {
  parseThemeFile,
  roleStyle,
  colourLabels,
  normalizeTheme,
  presets,
  readAppearance,
  themeFonts,
} from "./themes.js";
import { newLocalId, readLocal, writeLocal } from "./workspace.js";

function paintTheme(element, theme) {
  const style = element.style;
  style.setProperty("--paper", theme.background);
  style.setProperty("--ink", theme.colours.plain);
  for (const [role, colour] of Object.entries(theme.colours)) {
    style.setProperty("--" + role, colour);
    const emphasis = roleStyle(theme, role);
    style.setProperty("--" + role + "-weight", emphasis.bold ? "700" : "400");
    style.setProperty("--" + role + "-style", emphasis.italic ? "italic" : "normal");
    style.setProperty("--" + role + "-line", emphasis.underline ? "underline" : "none");
  }
  style.setProperty("--weight", theme.bold ? "650" : "400");
  style.setProperty("--slant", theme.italic ? "italic" : "normal");
  applyMetrics(element, theme);
}

function applyMetrics(element, theme) {
  const style = element.style;
  style.setProperty("--code-size", theme.size + "px");
  style.setProperty(
    "--code-font",
    '"' + theme.font + '", ui-monospace, Menlo, Consolas, monospace',
  );
  style.setProperty("--leading", theme.spacing);
  style.setProperty("--tabs", theme.tab);
}

export function setupAppearance(get, fitPicker, status) {
  const key = "prettyprint.appearance.v1";
  const settings = readAppearance(readLocal(key));
  const { choices, active } = settings;
  const menu = get("output-palette");
  const dialog = get("theme-dialog");
  const form = get("theme-form");
  const name = get("theme-name");
  const base = get("theme-base");
  const error = get("theme-error");
  const colourInputs = {};
  let current = active;
  let editing;
  const system = matchMedia("(prefers-color-scheme: dark)");
  let automatic = settings.automatic;
  let light = settings.light;
  let dark = settings.dark;
  let styles = {};
  let startingTheme = active;
  const invoke = globalThis.__TAURI__?.core?.invoke;

  // only fixed controls here, theme names are always added as text
  get("theme-title").insertAdjacentHTML(
    "afterend",
    `
    <div class="theme-bar">
      <button type="button" id="theme-gallery" aria-expanded="false" aria-controls="theme-browser">Gallery</button>
      <span class="spacer"></span>
      <button type="button" id="theme-import">Import…</button>
      <button type="button" id="theme-export">Export…</button>
      <button type="button" id="theme-reset" title="Undo changes to this theme">Reset</button>
      <input type="file" id="theme-file" accept=".json,application/json" hidden>
    </div>
    <div id="theme-browser" hidden>
      <div id="theme-cards"></div>
      <div class="checks"><label><input id="theme-automatic" type="checkbox"> Follow system appearance</label></div>
      <div class="form-pair" id="theme-pair">
        <label>Light<select id="theme-light"></select></label>
        <label>Dark<select id="theme-dark"></select></label>
      </div>
      <div class="dialog-actions">
        <button type="button" id="theme-back">Back</button>
        <button type="button" class="primary" id="theme-apply">Apply</button>
      </div>
    </div>
  `,
  );
  const editor = document.createElement("div");
  editor.id = "theme-editor";
  get("sample").before(editor);
  while (editor.nextElementSibling) editor.append(editor.nextElementSibling);
  const browser = get("theme-browser");
  const gallery = get("theme-gallery");
  const follow = get("theme-automatic");
  const lightMenu = get("theme-light");
  const darkMenu = get("theme-dark");
  let picked;

  const sample = get("sample");
  for (const node of Array.from(sample.childNodes)) {
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const span = document.createElement("span");
    span.className = "code-plain";
    node.replaceWith(span);
    span.append(node);
  }
  get("swatches").insertAdjacentHTML(
    "afterend",
    `
    <div class="role-options">
      <select id="theme-role" aria-label="Syntax element"></select>
      <div class="checks" id="role-styles">
        <label><input type="checkbox" id="role-bold"> Bold</label>
        <label><input type="checkbox" id="role-italic"> Italic</label>
        <label><input type="checkbox" id="role-underline"> Underline</label>
      </div>
      <button type="button" id="role-reset">Reset role</button>
    </div>
  `,
  );
  const roleMenu = get("theme-role");
  const emphasis = ["bold", "italic", "underline"];
  for (const [role, label] of Object.entries(colourLabels)) {
    roleMenu.add(new Option(label, role));
  }
  roleMenu.value = "keyword";

  function refreshRole() {
    const style = roleStyle(draftTheme(), roleMenu.value);
    for (const key of emphasis) get("role-" + key).checked = style[key];
  }

  roleMenu.addEventListener("change", refreshRole);
  for (const key of emphasis) {
    const option = get("role-" + key);
    option.addEventListener("input", () => {
      const role = roleMenu.value;
      styles[role] ??= {};
      styles[role][key] = option.checked;
    });
  }
  for (const [id, roles, key] of [
    ["theme-bold", ["keyword", "callable"], "bold"],
    ["theme-italic", ["comment"], "italic"],
  ]) {
    get(id).addEventListener("input", () => {
      for (const role of roles) delete styles[role]?.[key];
      refreshRole();
    });
  }

  get("role-reset").addEventListener("click", () => {
    const role = roleMenu.value;
    colourInputs[role].value = startingTheme.colours[role];
    styles[role] = roleStyle(startingTheme, role);
    refreshRole();
    updateSample();
  });
  get("theme-reset").addEventListener("click", () => startEditing(startingTheme));

  function themeById(id) {
    return choices.find((theme) => theme.id === id) ?? choices[0];
  }
  function systemTheme() {
    return themeById(system.matches ? dark : light);
  }
  system.addEventListener("change", () => {
    if (automatic) applyTheme(systemTheme(), false);
  });

  function selectCard(id) {
    picked = id;
    for (const card of get("theme-cards").children) {
      card.setAttribute("aria-pressed", String(card.dataset.id === id));
    }
  }

  function showGallery(visible) {
    gallery.setAttribute("aria-expanded", String(visible));
    editor.hidden = visible;
    browser.hidden = !visible;
    for (const id of ["theme-import", "theme-export", "theme-reset"]) get(id).hidden = visible;
    if (!visible) return;
    const cards = get("theme-cards");
    cards.replaceChildren();
    for (const theme of choices) {
      const card = document.createElement("button");
      card.type = "button";
      card.dataset.id = theme.id;
      const preview = document.createElement("span");
      preview.className = "theme-chip";
      preview.setAttribute("aria-hidden", "true");
      for (const [role, text] of [
        ["keyword", "IF "],
        ["plain", "x ≥ "],
        ["number", "5"],
        ["string", ' "Hi"'],
      ]) {
        const token = document.createElement("span");
        token.className = "code-" + role;
        token.textContent = text;
        preview.append(token);
      }
      paintTheme(preview, theme);
      const caption = document.createElement("span");
      caption.textContent = theme.name;
      card.title = theme.name;
      card.append(preview, caption);
      card.addEventListener("click", () => {
        selectCard(theme.id);
        if (follow.checked) {
          (system.matches ? darkMenu : lightMenu).value = theme.id;
        }
      });
      cards.append(card);
    }
    for (const select of [lightMenu, darkMenu]) {
      select.replaceChildren(...choices.map((theme) => new Option(theme.name, theme.id)));
    }
    lightMenu.value = light;
    darkMenu.value = dark;
    follow.checked = automatic;
    get("theme-pair").hidden = !automatic;
    selectCard(current.id);
  }

  gallery.addEventListener("click", () => showGallery(browser.hidden));
  get("theme-back").addEventListener("click", () => showGallery(false));
  for (const control of [follow, lightMenu, darkMenu]) {
    control.addEventListener("change", () => {
      get("theme-pair").hidden = !follow.checked;
      if (follow.checked) selectCard(system.matches ? darkMenu.value : lightMenu.value);
    });
  }
  get("theme-apply").addEventListener("click", () => {
    automatic = follow.checked;
    light = lightMenu.value;
    dark = darkMenu.value;
    applyTheme(automatic ? systemTheme() : themeById(picked));
    dialog.close();
  });

  const picker = get("theme-file");
  get("theme-import").addEventListener("click", () => picker.click());
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = "";
    if (!file) return;
    try {
      if (file.size > 32768) throw new Error("Choose a theme smaller than 32 KB.");
      const imported = parseThemeFile(await file.text());
      if (!dialog.open) return;

      startEditing(imported);
      const exists = choices.some(
        (item) => item.name.toLowerCase() === imported.name.toLowerCase(),
      );
      name.value = exists ? imported.name.slice(0, 30) + " copy" : imported.name;
      name.select();
    } catch (reason) {
      error.textContent =
        reason instanceof SyntaxError ? "Choose a valid theme JSON file." : reason.message;
      error.hidden = false;
    }
  });
  get("theme-export").addEventListener("click", async () => {
    for (const field of ["size", "tab", "spacing"]) {
      if (!get("theme-" + field).reportValidity()) return;
    }
    const label = name.value.trim() || startingTheme.name;
    const text = JSON.stringify({ version: 1, theme: { ...draftTheme(), name: label } }, null, 2);
    const filename = (label.replace(/[^a-z0-9_-]+/gi, "-") || "PrettyPrint") + ".theme.json";
    try {
      if (invoke) {
        await invoke("save_file", { name: filename, text, rich: false, format: "json" });
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch (reason) {
      error.textContent = String(reason);
      error.hidden = false;
    }
  });

  for (const [role, label] of Object.entries({ ...colourLabels, background: "Background" })) {
    const chip = document.createElement("label");
    const input = document.createElement("input");
    input.type = "color";
    input.id = "colour-" + role;
    if (role !== "background") {
      input.addEventListener("focus", () => {
        roleMenu.value = role;
        refreshRole();
      });
    }
    chip.append(input, label);
    get("swatches").append(chip);
    colourInputs[role] = input;
  }
  for (const font of themeFonts) {
    get("theme-font").add(new Option(font, font));
  }

  function applyTheme(theme, persist = true) {
    current = theme;
    for (const select of [menu, base]) {
      select.replaceChildren(...choices.map((item) => new Option(item.name, item.id)));
      select.value = theme.id;
    }
    fitPicker(menu);
    // the editor shares metrics with the preview so both gutters stay aligned
    const workspaceElement = get("workspace");
    applyMetrics(workspaceElement, theme);
    paintTheme(get("preview").parentElement, theme);
    if (persist) {
      const custom = choices.slice(presets.length);
      if (!writeLocal(key, { version: 2, active: current.id, custom, automatic, light, dark })) {
        status(
          "Storage unavailable. This theme is only available until you close the editor.",
          true,
        );
      }
    }
  }

  function draftTheme() {
    const colours = {};
    for (const role of Object.keys(colourLabels)) {
      colours[role] = colourInputs[role].value;
    }
    return normalizeTheme({
      colours,
      styles,
      background: colourInputs.background.value,
      font: get("theme-font").value,
      size: get("theme-size").valueAsNumber,
      spacing: get("theme-spacing").valueAsNumber,
      tab: get("theme-tab").valueAsNumber,
      bold: get("theme-bold").checked,
      italic: get("theme-italic").checked,
      includeBackground: get("theme-background-on").checked,
    });
  }

  function updateSample() {
    paintTheme(get("sample"), draftTheme());
    error.hidden = true;
  }

  function startEditing(theme) {
    startingTheme = theme;
    styles = normalizeTheme(theme).styles;
    editing = theme.id?.startsWith("theme-") ? theme : null;
    name.value = editing || !theme.id ? theme.name : "";
    base.querySelector('[value="imported"]')?.remove();
    if (!theme.id) {
      const imported = new Option("Imported theme", "imported");
      imported.disabled = true;
      base.add(imported);
    }
    base.value = theme.id ?? "imported";
    get("theme-delete").hidden = !editing;
    get("theme-duplicate").hidden = !editing;
    for (const [role, input] of Object.entries(colourInputs)) {
      input.value = theme.colours[role] ?? theme.background;
    }
    for (const field of ["font", "size", "spacing", "tab"]) {
      get("theme-" + field).value = theme[field];
    }
    get("theme-bold").checked = theme.bold;
    get("theme-italic").checked = theme.italic;
    get("theme-background-on").checked = theme.includeBackground;
    refreshRole();
    updateSample();
  }

  // reset a single field without discarding the other changes in progress
  for (const [field, label] of [
    ["font", "font"],
    ["size", "size"],
    ["spacing", "spacing"],
    ["tab", "tab width"],
  ]) {
    const input = get("theme-" + field);
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "reset-field";
    reset.textContent = "↺";
    reset.title = "Reset " + label;
    reset.setAttribute("aria-label", reset.title);
    const container = document.createElement("div");
    container.className = "field-control";
    const fieldLabel = input.parentElement;
    fieldLabel.before(container);
    container.append(fieldLabel, reset);
    reset.addEventListener("click", () => {
      input.value = startingTheme[field];
      updateSample();
    });
  }

  function selectedTheme(select) {
    return choices.find((item) => item.id === select.value);
  }

  function chooseTheme(theme) {
    if (automatic) {
      if (system.matches) dark = theme.id;
      else light = theme.id;
    }
    applyTheme(theme);
  }
  menu.addEventListener("change", () => chooseTheme(selectedTheme(menu)));
  get("customise").addEventListener("click", () => {
    showGallery(false);
    startEditing(current);
    dialog.showModal();
    name.focus();
  });
  base.addEventListener("change", () => {
    const previousName = name.value;
    startEditing(selectedTheme(base));
    if (!editing) name.value = previousName;
  });
  form.addEventListener("input", updateSample);
  get("theme-cancel").addEventListener("click", () => dialog.close());
  get("theme-duplicate").addEventListener("click", () => {
    editing = null;
    get("theme-delete").hidden = true;
    get("theme-duplicate").hidden = true;
    name.value = name.value.slice(0, 30) + " copy";
    name.select();
  });
  get("theme-delete").addEventListener("click", () => {
    if (!editing || !confirm("Delete “" + editing.name + "”?")) {
      return;
    }
    choices.splice(choices.indexOf(editing), 1);
    if (light === editing.id) light = "colour";
    if (dark === editing.id) dark = "xcode-dark";
    applyTheme(automatic ? systemTheme() : current === editing ? choices[0] : current);
    dialog.close();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const label = name.value.trim();
    const duplicate = choices.some(
      (item) => item !== editing && item.name.toLowerCase() === label.toLowerCase(),
    );
    if (!label || duplicate || (!editing && choices.length >= presets.length + 40)) {
      error.textContent =
        !label || duplicate
          ? "Choose a unique theme name."
          : "Delete a theme before adding another. You can save up to 40.";
      error.hidden = false;
      return;
    }
    const theme = { ...draftTheme(), id: editing?.id ?? "theme-" + newLocalId(), name: label };
    if (editing) choices[choices.indexOf(editing)] = theme;
    else choices.push(theme);
    chooseTheme(theme);
    dialog.close();
  });
  applyTheme(automatic ? systemTheme() : active, false);
  return () => current;
}
