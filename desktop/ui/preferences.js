import { readLocal, writeLocal } from "./workspace.js";

export const preferencesKey = "prettyprint.preferences.v2";
const defaults = {
  lines: true,
  sync: true,
  recent: true,
  contrast: false,
  motion: false,
  updates: false,
  zoom: 100,
  margin: 15,
};

export function readPreferences() {
  const data = readLocal(preferencesKey);
  const old = readLocal("prettyprint.preferences.v1");
  const values = data ?? old ?? {};
  const result = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (typeof values[key] === typeof defaults[key]) result[key] = values[key];
  }
  result.margin = Math.max(0, Math.min(50, result.margin));
  result.zoom = Math.max(60, Math.min(220, result.zoom));
  if (!data && old && writeLocal(preferencesKey, result)) {
    writeLocal("prettyprint.preferences.v1", null);
  }
  return result;
}

export function preferenceForm(container, onChange, native) {
  container.innerHTML = `
    <h2 id="preference-heading">Settings</h2>
    <fieldset><legend>Editor</legend>
      <label>Line numbers<input data-pref="lines" type="checkbox"></label>
      <label>Scroll panes together<input data-pref="sync" id="sync-scroll" type="checkbox"></label>
      <label>Editor zoom <output id="zoom-label"></output><input data-pref="zoom" type="range" min="60" max="220" step="10"></label>
      <label>Print margins (mm)<input type="number" min="0" max="50" data-pref="margin"></label>
    </fieldset>
    <fieldset><legend>Accessibility</legend>
      <label>Increase contrast<input data-pref="contrast" type="checkbox"></label>
      <label>Reduce motion<input data-pref="motion" type="checkbox"></label>
    </fieldset>
    <fieldset><legend>Privacy</legend>
      <label>Remember recent file contents locally<input data-pref="recent" type="checkbox"></label>
      <label id="update-pref">Check GitHub for updates daily<input data-pref="updates" type="checkbox"></label>
    </fieldset>
    <p role="status" id="preference-error" hidden>Storage unavailable. Settings could not be saved.</p>
    <div class="dialog-actions">
      <button type="button" id="defaults">Use Defaults</button>
      <span class="spacer"></span><button type="button" class="primary" id="done">Done</button>
    </div>`;
  container.querySelector("#update-pref").hidden = !native;
  function show(values) {
    for (const input of container.querySelectorAll("[data-pref]")) {
      const value = values[input.dataset.pref];
      if (input.type === "checkbox") input.checked = value;
      else input.value = value;
    }
    container.querySelector("#zoom-label").value = values.zoom + "%";
  }
  function commit(values) {
    container.querySelector("#preference-error").hidden = writeLocal(preferencesKey, values);
    if (!values.recent) writeLocal("prettyprint.recent.v1", null);
    show(values);
    onChange(values);
  }
  container.addEventListener("change", (event) => {
    const field = event.target;
    if (!field.dataset.pref) return;
    if (!field.checkValidity() || field.value === "") {
      show(readPreferences());
      return;
    }
    const value = field.type === "checkbox" ? field.checked : field.valueAsNumber;
    commit({ ...readPreferences(), [field.dataset.pref]: value });
  });
  container.querySelector("#defaults").addEventListener("click", () => commit({ ...defaults }));
  container.querySelector("#done").addEventListener("click", () => {
    if (container.tagName === "DIALOG") container.close();
    else window.__TAURI__.core.invoke("close_preferences");
  });
  show(readPreferences());
  return show;
}
