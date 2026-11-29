import { example, format, toHtml, toRtf } from "./format.js";

const get = id => document.getElementById(id);
const invoke = globalThis.__TAURI__?.core?.invoke;
const source = get("source");
const preview = get("preview");
const dialog = get("ai-dialog");
const maxPreview = 120_000;
let sourceName = "";
let initialExample = true;
let saved = example;
let classes = null;
let aiPending = false;
let revision = 0;
let rendered = null;
let statusTimer;
let refreshTimer;
let renderedSource;

source.value = example;
get("wrap").checked = localStorage.getItem("wrap") === "true";
document.documentElement.classList.toggle("wrap-lines", get("wrap").checked);

function status(message, error = false) {
  clearTimeout(statusTimer);
  get("status").textContent = message;
  get("status").classList.toggle("error", error);
}

function updatePosition() {
  const offset = source.selectionStart;
  const before = source.value.slice(0, offset);
  const line = before.split("\n").length;
  const column = Array.from(before.slice(before.lastIndexOf("\n") + 1)).length + 1;
  get("position").textContent = `Ln ${line}, Col ${column}`;
}

function refresh() {
  clearTimeout(refreshTimer);
  const text = source.value;
  renderedSource = text;
  const empty = !text.trim();
  const oversized = text.length > maxPreview;
  const scroll = [preview.scrollLeft, preview.scrollTop];
  rendered = empty || oversized ? null : format(text, classes);
  const fragment = document.createDocumentFragment();
  for (const { text, role } of rendered?.runs ?? []) {
    if (role === "plain") fragment.append(document.createTextNode(text));
    else {
      const part = document.createElement("span");
      part.className = `code-${role}`;
      part.textContent = text;
      fragment.append(part);
    }
  }
  if (rendered && text.endsWith("\n")) fragment.append("\n");
  preview.replaceChildren(fragment);
  [preview.scrollLeft, preview.scrollTop] = scroll;
  const lineCount = text.split("\n").length;
  const numbers = Array.from({ length: Math.min(lineCount, maxPreview) }, (_, index) => index + 1).join("\n");
  get("source-lines").textContent = numbers;
  get("preview-lines").textContent = rendered ? numbers : "";
  get("source-lines").scrollTop = source.scrollTop;
  get("preview-lines").scrollTop = preview.scrollTop;
  get("empty").hidden = !empty;
  get("copy").disabled = !rendered;
  get("export").disabled = !rendered;
  get("clear").disabled = !text;
  get("ai").disabled = empty || aiPending || text.length > 12_000;
  get("ai").title = text.length > 12_000 ? "AI accepts up to 12,000 characters" : "";
  get("mode").hidden = !classes;
  get("dialect").textContent = classes ? "AI Highlighting" : "Cambridge";
  get("file-name").textContent = sourceName || "Untitled";
  get("document-state").textContent = initialExample ? "Example" : (text === saved ? "" : "Edited");
  if (oversized) status("Live preview is limited to 120,000 characters.", true);
  else if (rendered?.firstWarning) status(rendered.firstWarning + ` · ${rendered.warnings} warning(s)`, true);
  else status(empty ? "Ready" : `${lineCount} ${lineCount === 1 ? "line" : "lines"}`);
  updatePosition();
}

function setSource(text, name = "", isExample = false) {
  source.value = text;
  sourceName = name;
  initialExample = isExample;
  saved = source.value;
  classes = null;
  revision++;
  source.setSelectionRange(0, 0);
  source.scrollTop = 0;
  preview.scrollTop = 0;
  refresh();
}

function canReplace() {
  return source.value === saved || window.confirm("Discard the unsaved pseudocode?");
}

function changed() {
  revision++;
  initialExample = false;
  classes = null;
  clearTimeout(refreshTimer);
  if (source.value.length > 10_000) {
    refreshTimer = setTimeout(refresh, 100);
    updatePosition();
  } else refresh();
}
source.addEventListener("input", changed);
for (const event of ["select", "keyup", "click"]) source.addEventListener(event, updatePosition);
source.addEventListener("scroll", () => { get("source-lines").scrollTop = source.scrollTop; });
preview.addEventListener("scroll", () => { get("preview-lines").scrollTop = preview.scrollTop; });
get("wrap").addEventListener("input", event => {
  localStorage.setItem("wrap", String(event.target.checked));
  document.documentElement.classList.toggle("wrap-lines", event.target.checked);
});

get("open").addEventListener("click", async () => {
  if (!canReplace()) return;
  try {
    if (invoke) {
      const file = await invoke("open_source");
      if (file) setSource(file.text, file.name);
    } else get("file-picker").click();
  } catch (error) {
    status(String(error), true);
  }
});
get("file-picker").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (file) {
    try {
      const utf8 = new TextDecoder("utf-8", { fatal: true });
      if (file.size > 2_000_000) throw new Error("Choose a file smaller than 2 MB.");
      setSource(utf8.decode(await file.arrayBuffer()), file.name);
    } catch (error) {
      status(error instanceof TypeError ? "The file is not valid UTF-8." : error.message, true);
    }
  }
  event.target.value = "";
});
get("example").addEventListener("click", () => {
  if (canReplace()) setSource(example, "", true);
});
get("clear").addEventListener("click", () => {
  if (canReplace()) {
    setSource("");
    source.focus();
  }
});

async function save(rich) {
  if (rich && source.value !== renderedSource) refresh();
  if (rich && !rendered) return;
  const text = rich ? toRtf(rendered.runs) : source.value;
  const base = sourceName?.replace(/\.[^.]+$/, "") || "Pseudocode";
  const suggested = rich ? `${base}.rtf` : (sourceName || "Pseudocode.txt");
  try {
    let name = suggested;
    if (invoke) {
      name = await invoke("save_file", { name, text, rich });
      if (!name) return;
    } else {
      const url = URL.createObjectURL(new Blob([text], { type: rich ? "application/rtf" : "text/plain" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    if (!rich) {
      saved = text;
      initialExample = false;
      sourceName = name;
      get("file-name").textContent = name;
      get("document-state").textContent = source.value === saved ? "" : "Edited";
    }
    status(`${rich ? "Exported" : "Saved"} ${name}`);
  } catch (error) {
    status(String(error), true);
  }
}

get("export").addEventListener("click", () => save(true));
get("copy").addEventListener("click", async () => {
  if (source.value !== renderedSource) refresh();
  if (!rendered) return;
  const text = source.value;
  const html = toHtml(rendered.runs);
  try {
    if (invoke) await invoke("copy_formatted", { text, html });
    else {
      await navigator.clipboard.write([new ClipboardItem({
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      })]);
    }
    status("Copied formatted text");
    statusTimer = setTimeout(() => {
      if (source.value !== renderedSource) return;
      const lines = source.value.split("\n").length;
      status(`${lines} ${lines === 1 ? "line" : "lines"}`);
    }, 2200);
  } catch (error) {
    status(`Couldn’t copy formatted text. ${error.message ?? error}`, true);
  }
});

get("ai").addEventListener("click", () => {
  if (!invoke) {
    status("AI Highlighting is available in the desktop app.");
    return;
  }
  dialog.showModal();
  get("model").focus();
});
get("cancel").addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => { get("key").value = ""; });
get("mode").addEventListener("click", () => {
  revision++;
  classes = null;
  refresh();
});
get("ai-form").addEventListener("submit", async event => {
  event.preventDefault();
  const text = source.value;
  const provider = get("provider").value;
  const model = get("model").value.trim();
  const key = get("key").value.trim();
  if (!model || !key) return;
  get("key").value = "";
  dialog.close();
  aiPending = true;
  get("ai").disabled = true;
  status(`Highlighting with ${provider}…`);
  const atStart = revision;
  try {
    const response = await invoke("classify", { provider, model, key, text });
    if (atStart !== revision) {
      status("The pseudocode changed. Run AI Highlighting again.");
    } else if (Object.keys(response).length) {
      classes = response;
      refresh();
      status("AI highlighting applied");
    } else status("The provider returned no usable highlights.", true);
  } catch (error) {
    if (atStart === revision) status(String(error), true);
  } finally {
    aiPending = false;
    get("ai").disabled = !source.value.trim() || source.value.length > 12_000;
  }
});

document.addEventListener("keydown", event => {
  if (dialog.open || event.altKey || !(event.metaKey || event.ctrlKey)) return;
  const buttonId = ({
    o: "open", e: "export", c: event.shiftKey ? "copy" : undefined,
  })[event.key.toLowerCase()];
  if (buttonId) {
    event.preventDefault();
    get(buttonId).click();
  } else if (event.key.toLowerCase() === "s") {
    event.preventDefault();
    save(false);
  }
});

globalThis.addEventListener("beforeunload", event => {
  if (source.value !== saved) event.preventDefault();
});
refresh();
