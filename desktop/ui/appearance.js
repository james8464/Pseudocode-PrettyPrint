import { colourLabels, normalizeTheme, presets, readAppearance, themeFonts } from "./themes.js";
import { newLocalId, readLocal, writeLocal } from "./workspace.js";

function paintTheme(element, theme) {
  const style = element.style;
  style.setProperty("--paper", theme.background);
  style.setProperty("--ink", theme.colours.plain);
  for (const [role, colour] of Object.entries(theme.colours)) {
    style.setProperty("--" + role, colour);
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
  const { choices, active } = readAppearance(readLocal(key));
  const menu = get("output-palette");
  const dialog = get("theme-dialog");
  const form = get("theme-form");
  const name = get("theme-name");
  const base = get("theme-base");
  const error = get("theme-error");
  const colourInputs = {};
  let current = active;
  let editing;

  for (const [role, label] of Object.entries({ ...colourLabels, background: "Background" })) {
    const chip = document.createElement("label");
    const input = document.createElement("input");
    input.type = "color";
    input.id = "colour-" + role;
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
      if (!writeLocal(key, { active: current.id, custom })) {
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
    editing = theme.id.startsWith("theme-") ? theme : null;
    name.value = editing ? theme.name : "";
    base.value = theme.id;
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
    updateSample();
  }

  function selectedTheme(select) {
    return choices.find((item) => item.id === select.value);
  }

  menu.addEventListener("change", () => applyTheme(selectedTheme(menu)));
  get("customise").addEventListener("click", () => {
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
    applyTheme(current === editing ? choices[0] : current);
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
    applyTheme(theme);
    dialog.close();
  });
  applyTheme(active, false);
  return () => current;
}
