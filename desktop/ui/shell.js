import { readLocal, writeLocal } from "./workspace.js";
import { preferenceForm, preferencesKey, readPreferences } from "./preferences.js";
import { recentFiles, clearRecent } from "./tabs.js";

function enableInstall() {
  const link = document.createElement("link");
  link.rel = "manifest";
  link.href = "./manifest.webmanifest";
  document.head.append(link);
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {
      // the standalone download still works when installation is disabled
    });
  }
}

export function setupShell({
  get,
  invoke,
  hosted,
  source,
  status,
  tabs,
  loadFiles,
  smart,
  images,
  print,
  goToLine,
  exportSelection,
  copyReport,
}) {
  const palette = get("palette-dialog");
  const query = get("query");
  const list = get("actions");
  const root = document.documentElement;
  const settingsDialog = get("preferences");
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const modifier = mac ? "⌘" : "Ctrl+";
  const canInstall = hosted && !invoke;
  if (canInstall) enableInstall();
  let installPrompt;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
  });

  function apply(values) {
    root.classList.toggle("hide-lines", !values.lines);
    root.classList.toggle("more-contrast", values.contrast);
    root.classList.toggle("less-motion", values.motion);
    get("workspace").style.setProperty("--zoom", values.zoom / 100);
    if (!values.recent) clearRecent();
  }

  const show = preferenceForm(settingsDialog, apply, Boolean(invoke));
  function sync() {
    const values = readPreferences();
    apply(values);
    show(values);
  }
  sync();
  window.addEventListener("storage", (event) => {
    if (event.key === preferencesKey) sync();
  });

  function zoom(step) {
    const prefs = readPreferences();
    prefs.zoom = step ? Math.min(220, Math.max(60, prefs.zoom + step)) : 100;
    writeLocal(preferencesKey, prefs);
    apply(prefs);
    show(prefs);
    status("Editor zoom " + prefs.zoom + "%");
  }

  function focus() {
    const active = document.body.classList.toggle("focus-mode");
    get("leave-focus").hidden = !active;
    if (document.body.dataset.view === "view") get("preview").focus();
    else source.focus();
  }
  get("leave-focus").onclick = focus;
  async function fullscreen() {
    if (invoke) return invoke("toggle_fullscreen");
    if (document.fullscreenElement) return document.exitFullscreen();
    if (root.requestFullscreen) return root.requestFullscreen();
    status("Use your browser’s full-screen control.");
  }

  async function updates(quiet = false) {
    // one request per day at most for automatic checks, including offline starts
    writeLocal("prettyprint.lastCheck", Date.now());
    try {
      const latest = await invoke("check_updates");
      const installed = await invoke("installed_version");
      const parts = latest.split(".").map(Number);
      const local = installed.split(".").map(Number);
      const changed = parts.findIndex((part, i) => part !== local[i]);
      if (changed >= 0 && parts[changed] > local[changed]) {
        status("PrettyPrint " + latest + " is available on GitHub Releases.");
      } else if (!quiet) status("PrettyPrint " + installed + " is up to date.");
    } catch {
      if (!quiet) status("Couldn’t check GitHub for updates.", true);
    }
  }
  function checkWhenDue() {
    if (!invoke || !readPreferences().updates) return;
    const last = Number(readLocal("prettyprint.lastCheck"));
    if (Date.now() - last >= 86400000) updates(true);
  }
  checkWhenDue();
  if (invoke) window.addEventListener("focus", checkWhenDue);

  const actions = [
    ["tools", "Editing tools and templates", smart.open],
    ["find", "Find and replace", smart.find, "F"],
    ["go-to-line", "Go to line or select range…", goToLine, "G"],
    ["check", "Check pseudocode", smart.check],
    ["trace", "Trace table", smart.trace],
    [
      "gallery",
      "Theme gallery",
      () => {
        get("customise").click();
        get("theme-gallery").click();
      },
    ],
    ["images", "Image settings and preview", images.open],
    ["tabs", "New tab", () => tabs.create(), invoke ? "T" : ""],
    ["close", "Close tab", () => tabs.remove()],
    [
      "preferences",
      "Settings…",
      () => (invoke ? invoke("open_preferences") : settingsDialog.showModal()),
      ",",
    ],
    ["focus", "Toggle focus mode", focus],
    ["fullscreen", "Toggle full screen", fullscreen],
    ["open", "Open file…", () => get("open").click(), "O"],
    ["save", "Save source…", () => get("save").click(), "S"],
    ["export", "Export document…", () => get("export").click(), "E"],
    ["export-selection", "Export selection…", exportSelection, "Shift+E"],
    ["copy", "Copy for report", copyReport, "Shift+C"],
    ["copy-document", "Copy document in chosen format", () => get("copy").click()],
    ["print", "Print or save PDF…", print, "P"],
    ["zoom-in", "Zoom in", () => zoom(10), "+"],
    ["zoom-out", "Zoom out", () => zoom(-10), "-"],
    ["zoom-reset", "Actual size", () => zoom(0), "0"],
  ];
  if (invoke) actions.push(["updates", "Check for updates", () => updates()]);
  if (canInstall)
    actions.push([
      "install",
      "Install PrettyPrint",
      async () => {
        if (installPrompt) {
          await installPrompt.prompt();
          installPrompt = null;
        } else
          status(
            "Use File → Add to Dock in Safari or Install in your browser menu. You can also download the offline file.",
          );
      },
    ]);

  let index = 0;
  let filtered = [];
  function highlight(next) {
    index = next;
    for (const [i, item] of Array.from(list.children).entries()) {
      item.classList.toggle("active", i === index);
      item.setAttribute("aria-selected", String(i === index));
    }
    const selected = list.children[index];
    if (!filtered.length || !selected) {
      query.removeAttribute("aria-activedescendant");
      return;
    }
    query.setAttribute("aria-activedescendant", selected.id);
    selected.scrollIntoView({ block: "nearest" });
  }
  async function run(action) {
    if (!action) return;
    palette.close();
    try {
      await action[2]();
    } catch (error) {
      status(error.message ?? String(error), true);
    }
  }
  let files = [];
  function search() {
    const items = [...actions];
    for (const file of files) {
      items.push(["recent", "Recent • " + file.name, () => tabs.create(file.text, file.name)]);
    }
    if (files.length) items.push(["clear-recent", "Clear recent files", clearRecent]);
    const term = query.value.trim().toLowerCase();
    filtered = items.filter(([id, title]) => (id + " " + title).toLowerCase().includes(term));
    list.replaceChildren();
    filtered.forEach((action, i) => {
      const button = document.createElement("button");
      button.id = "action-" + i;
      button.dataset.command = action[0];
      button.setAttribute("role", "option");
      button.tabIndex = -1;
      button.textContent = action[1];
      if (action[3]) {
        const key = document.createElement("kbd");
        key.textContent = modifier + action[3];
        button.append(key);
      }
      button.onclick = () => run(action);
      button.onfocus = () => highlight(i);
      list.append(button);
    });
    if (!filtered.length) {
      const empty = document.createElement("p");
      empty.textContent = "No matching commands";
      list.append(empty);
    }
    highlight(0);
  }
  function open() {
    get("smart-search")?.close();
    files = recentFiles();
    query.value = "";
    palette.showModal();
    search();
    query.focus();
  }
  get("commands").onclick = open;
  get("dismiss").onclick = () => palette.close();
  query.addEventListener("input", search);
  query.addEventListener("keydown", (event) => {
    if (event.key === "Enter") run(filtered[index]);
    if (["ArrowDown", "ArrowUp"].includes(event.key) && filtered.length) {
      event.preventDefault();
      highlight((index + (event.key === "ArrowDown" ? 1 : -1) + filtered.length) % filtered.length);
    }
  });

  function command(id) {
    if (document.querySelector("dialog[open]:modal")) return;
    if (id === "commands") open();
    else run(actions.find((action) => action[0] === id));
  }
  window.addEventListener("prettyprint-command", (event) => command(event.detail));
  window.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || document.querySelector("dialog[open]"))
      return;
    if (event.key === "Escape" && document.body.classList.contains("focus-mode")) {
      focus();
      return;
    }
    if (event.altKey || (!event.metaKey && !event.ctrlKey)) return;
    if (event.key === "Tab") {
      event.preventDefault();
      tabs.next(event.shiftKey ? -1 : 1);
      return;
    }
    const id = {
      o: "open",
      s: "save",
      e: event.shiftKey ? "export-selection" : "export",
      c: event.shiftKey ? "copy" : undefined,
      g: "go-to-line",
      k: "commands",
      t: "tabs",
      p: "print",
      ",": "preferences",
      "=": "zoom-in",
      "+": "zoom-in",
      "-": "zoom-out",
      0: "zoom-reset",
    }[event.key.toLowerCase()];
    if (id) {
      event.preventDefault();
      command(id);
    }
  });

  // ignore text drags so the native textarea still supports moving a selection
  window.addEventListener("dragover", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    document.body.classList.add("dragging");
  });
  window.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) document.body.classList.remove("dragging");
  });
  window.addEventListener("drop", (event) => {
    document.body.classList.remove("dragging");
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    if (!document.querySelector("dialog[open]")) loadFiles([...event.dataTransfer.files]);
  });
}
