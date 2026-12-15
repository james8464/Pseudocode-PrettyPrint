import { preferenceForm, readPreferences, preferencesKey } from "./preferences.js";

function apply(values) {
  document.documentElement.classList.toggle("more-contrast", values.contrast);
  document.documentElement.classList.toggle("less-motion", values.motion);
}

const show = preferenceForm(document.querySelector("#preferences"), apply, true);
apply(readPreferences());
window.addEventListener("storage", (event) => {
  if (event.key === preferencesKey) {
    show(readPreferences());
    apply(readPreferences());
  }
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") window.__TAURI__.core.invoke("close_preferences");
});
