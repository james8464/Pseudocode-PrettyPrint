import { setupImages } from "./image-options.js";
import { documentOutput, printDocument } from "./documents.js";
import { setupShell } from "./shell.js";
import { setupTabs, rememberFile } from "./tabs.js";
import { setupTrace } from "./trace.js";
import { setupSmart } from "./smart.js";
import { readPreferences } from "./preferences.js";
import { appendRuns, largePreview, linkScrolling, syncEnabled, syncPosition } from "./large.js";
import { decodeRoles } from "./format.js";
import { setupAppearance } from "./appearance.js";
import { renderPng } from "./image.js";
import { readLocal, writeLocal } from "./workspace.js";
import { example, format, sliceRuns, toHtml, toRtf } from "./format.js";
import { decodeRuleFile, dialects, isDialect, parseRules, readableRules } from "./dialects.js";
import {
  discardDraft,
  loadDrafts,
  removeOwnDraft,
  loadSettings,
  newLocalId,
  saveDraft,
  saveSettings,
  sourceLimit,
} from "./workspace.js";

const get = (id) => document.getElementById(id);
const invoke = globalThis.__TAURI__?.core?.invoke;
const source = get("source");
const preview = get("preview");
const virtualThreshold = 24_000;
const virtualPreview = largePreview(preview);
window.addEventListener("pagehide", (event) => {
  if (!event.persisted) virtualPreview.close();
});
let sourceName = "";
let initialExample = true;
let saved = example;
let draftTimer;
let ownsDraft = false;
const draftOwner = newLocalId();
let editingProfile = null;
let pendingDrafts = loadDrafts();
let restoredDraft = null;
const settings = loadSettings();
const dialectSelect = get("dialect");
let rendered = null;
let statusTimer;
let refreshTimer;
let renderedSource;
let indexedSource;
let lineStarts = [0];
let displayedLineCount = 0;
let previewRuns = [];

const sourceLines = get("source-lines");
const previewLines = get("preview-lines");

const layoutButtons = document.querySelectorAll("[data-layout]");

function setLayout(layout) {
  document.body.dataset.view = layout;
  for (const button of layoutButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.layout === layout));
  }
  sourceLines.scrollTop = source.scrollTop;
  previewLines.scrollTop = preview.scrollTop;
}

for (const button of layoutButtons) {
  button.addEventListener("click", () => setLayout(button.dataset.layout));
}

const divider = get("divider");
const workspace = get("workspace");
let splitPercent = 50;

function resizePanes(percent) {
  // keep both headers usable when the window narrows
  const minPaneWidth = 278;
  const minimum = Math.min(50, Math.ceil((100 * minPaneWidth) / workspace.clientWidth));
  splitPercent = Math.max(minimum, Math.min(100 - minimum, percent));
  workspace.style.setProperty("--split", splitPercent + "%");
  divider.setAttribute("aria-valuemin", minimum);
  divider.setAttribute("aria-valuemax", 100 - minimum);
  divider.setAttribute("aria-valuenow", splitPercent);
}

divider.addEventListener("pointerdown", (event) => {
  if (event.button === 0) divider.setPointerCapture(event.pointerId);
});
divider.addEventListener("pointermove", (event) => {
  if (!divider.hasPointerCapture(event.pointerId)) {
    return;
  }
  const bounds = workspace.getBoundingClientRect();
  resizePanes(Math.round((100 * (event.clientX - bounds.left)) / bounds.width));
});
divider.addEventListener("dblclick", () => resizePanes(50));
divider.addEventListener("keydown", (event) => {
  const widths = {
    ArrowLeft: splitPercent - 2,
    ArrowRight: splitPercent + 2,
    Home: 0,
    End: 100,
    Enter: 50,
  };
  if (Object.hasOwn(widths, event.key)) {
    event.preventDefault();
    resizePanes(widths[event.key]);
  }
});
resizePanes(splitPercent);
window.addEventListener("resize", () => resizePanes(splitPercent));

function selectedProfile() {
  return settings.profiles.find((profile) => profile.id === settings.dialect);
}

function baseDialect() {
  return selectedProfile()?.base ?? settings.dialect;
}

function updateDialectOptions() {
  const options = Object.entries(dialects)
    .filter(([id]) => id !== "general" || settings.dialect === "general")
    .map(([id, dialect]) => new Option(dialect.name, id));
  for (const profile of settings.profiles) {
    options.push(new Option(profile.name, profile.id));
  }
  dialectSelect.replaceChildren(...options);
  dialectSelect.value = settings.dialect;
  fitPicker(dialectSelect);
}

function currentExample() {
  return dialects[baseDialect()].example || example;
}

// size each menu to its selection, including custom names
function fitPicker(select) {
  const label = select.selectedOptions[0].textContent;
  select.title = label;
  select.parentElement.dataset.label = label;
}

const currentTheme = setupAppearance(get, fitPicker, status);

updateDialectOptions();
source.value = currentExample();
source.setSelectionRange(0, 0);
saved = source.value;
const hosted = /^(https?:)$/.test(globalThis.location?.protocol ?? "");
get("offline-download").hidden = !hosted || Boolean(invoke);
try {
  get("wrap").checked = localStorage.getItem("wrap") === "true";
} catch {
  // storage can be disabled in private windows
}
document.documentElement.classList.toggle("wrap-lines", get("wrap").checked);

function status(message, error = false) {
  clearTimeout(statusTimer);
  get("status").textContent = message;
  get("status").classList.toggle("error", error);
}

function indexLines(text) {
  if (text === indexedSource) {
    return;
  }
  indexedSource = text;
  lineStarts = [0];
  // keep the index for cursor movements that don't change the document
  let newline = text.indexOf("\n");
  while (newline !== -1) {
    const start = newline + 1;
    lineStarts.push(start);
    newline = text.indexOf("\n", start);
  }
}

function lineAt(offset) {
  let low = 0,
    high = lineStarts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (lineStarts[middle] <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}

function updatePosition() {
  const text = source.value;
  indexLines(text);
  const offset =
    source.selectionDirection === "backward" ? source.selectionStart : source.selectionEnd;
  const line = lineAt(offset);
  let column = 1;
  for (let index = lineStarts[line]; index < offset; column++) {
    index += text.codePointAt(index) > 0xffff ? 2 : 1;
  }
  get("position").textContent = `Ln ${line + 1}, Col ${column}`;
}

const jumpDialog = get("jump-dialog");
const jumpInput = get("jump-range");

function goToLine() {
  indexLines(source.value);
  jumpInput.value = "";
  jumpInput.setCustomValidity("");
  get("jump-hint").textContent =
    lineStarts.length === 1
      ? "This document has one line."
      : `Enter a line from 1 to ${lineStarts.length} or a range like 1–${Math.min(5, lineStarts.length)}.`;
  jumpDialog.showModal();
  jumpInput.focus();
}

get("position").onclick = goToLine;
get("jump-cancel").onclick = () => jumpDialog.close();
jumpInput.oninput = () => jumpInput.setCustomValidity("");
get("jump-form").onsubmit = (event) => {
  event.preventDefault();
  const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(jumpInput.value.trim());
  const first = Number(match?.[1]);
  const last = Number(match?.[2] ?? first);
  if (!match || first < 1 || last < first || last > lineStarts.length) {
    jumpInput.setCustomValidity("Choose a line or ascending range within this document.");
    jumpInput.reportValidity();
    return;
  }
  jumpDialog.close();
  if (document.body.dataset.view === "view") setLayout("split");
  const start = lineStarts[first - 1];
  // leave the newline after the last requested line out of the excerpt
  const end = last === lineStarts.length ? source.value.length : lineStarts[last] - 1;
  source.focus();
  source.setSelectionRange(start, match[2] ? end : start, "backward");
  const height = parseFloat(getComputedStyle(source).lineHeight);
  source.scrollTop = Math.max(0, (first - 2) * height);
  source.scrollLeft = 0;
  updateSelectionCopy();
  updatePosition();
};

function updatePreview(previousRuns, nextRuns) {
  // keep existing nodes around the changed range
  let start = 0;
  let previousEnd = previousRuns.length;
  let nextEnd = nextRuns.length;
  const matches = (left, right) => left?.text === right?.text && left?.role === right?.role;
  while (start < previousEnd && start < nextEnd && matches(previousRuns[start], nextRuns[start])) {
    start++;
  }
  while (
    previousEnd > start &&
    nextEnd > start &&
    matches(previousRuns[previousEnd - 1], nextRuns[nextEnd - 1])
  ) {
    previousEnd--;
    nextEnd--;
  }

  const children = preview.childNodes;
  if (previousEnd > start) {
    const range = document.createRange();
    range.setStartBefore(children[start]);
    range.setEndAfter(children[previousEnd - 1]);
    range.deleteContents();
  }
  if (nextEnd === start) {
    return;
  }
  const fragment = document.createDocumentFragment();
  appendRuns(fragment, nextRuns.slice(start, nextEnd));
  preview.insertBefore(fragment, children[start] ?? null);
}

function lineNumbers(count) {
  return Array.from({ length: count }, (_, index) => index + 1).join("\n");
}

function outputRuns() {
  if (renderedSource !== source.value) refresh();
  if (!rendered) return [];
  if (rendered.runs) return rendered.runs;
  if (rendered.codes) return decodeRoles(renderedSource, rendered.codes);
  // the user may copy before the worker has finished the latest edit
  return format(source.value, selectedProfile()?.rules ?? null, baseDialect()).runs;
}

function selectedRuns(start, end) {
  // a small excerpt from a long document only needs its own highlighted spans
  if (rendered.codes) {
    return decodeRoles(renderedSource, rendered.codes, start, end);
  }
  return sliceRuns(outputRuns(), start, end);
}

function refresh() {
  clearTimeout(refreshTimer);
  const text = source.value;
  const previousRuns = previewRuns;
  renderedSource = text;
  const empty = !text.trim();
  const valid = !empty && text.length <= sourceLimit;
  const rules = selectedProfile()?.rules ?? null;
  const dialect = baseDialect();
  if (valid && text.length > virtualThreshold) {
    previewRuns = [];
    rendered = {};
    virtualPreview.show(text, rules, dialect, (result) => {
      rendered = result;
      if (syncEnabled() && source.clientHeight) {
        syncPosition(source, preview);
      }
      previewLines.scrollTop = preview.scrollTop;
      if (result.firstWarning && source.value === text) showDocumentStatus();
    });
  } else {
    virtualPreview.clear();
    const scroll = [preview.scrollLeft, preview.scrollTop];
    rendered = valid ? format(text, rules, dialect) : null;
    previewRuns = rendered?.runs ?? [];
    if (rendered && text.endsWith("\n")) {
      previewRuns = [...previewRuns, { text: "\n", role: "plain" }];
    }
    updatePreview(previousRuns, previewRuns);
    [preview.scrollLeft, preview.scrollTop] = scroll;
  }
  indexLines(text);
  const lineCount = lineStarts.length;
  if (displayedLineCount !== lineCount) {
    displayedLineCount = lineCount;
    const digits = String(lineCount).length;
    workspace.style.setProperty("--gutter-width", Math.max(46, 22 + digits * 8) + "px");
    sourceLines.textContent = lineNumbers(lineCount);
  }
  if (
    previewLines.childNodes.length === 0 ||
    previewLines.dataset.count !== String(valid ? lineCount : 0)
  ) {
    previewLines.textContent = valid ? sourceLines.textContent : "";
    previewLines.dataset.count = String(valid ? lineCount : 0);
  }
  sourceLines.scrollTop = source.scrollTop;
  previewLines.scrollTop = preview.scrollTop;
  get("empty").hidden = !empty;
  get("copy").disabled = !rendered;
  updateSelectionCopy();
  get("export").disabled = !rendered;
  get("clear").disabled = !text;
  get("file-name").textContent = sourceName || "Untitled";
  get("file-name").title = sourceName;
  get("document-state").textContent = initialExample ? "Example" : text === saved ? "" : "Edited";
  showDocumentStatus();
  updatePosition();
}

function showDocumentStatus() {
  const text = source.value;
  const lineCount = lineStarts.length;
  const empty = !rendered;
  if (text.length > sourceLimit)
    status("The document exceeds 2 million characters. Save the source to keep your edits.", true);
  else if (rendered?.firstWarning)
    status(rendered.firstWarning + ` · ${rendered.warnings} warning(s)`, true);
  else status(empty ? "Ready" : `${lineCount} ${lineCount === 1 ? "line" : "lines"}`);
}

function persistDraft() {
  clearTimeout(draftTimer);
  if (pendingDrafts.length) {
    return true;
  }

  tabs.update();
  const others = tabs.otherDrafts();
  if (source.value !== saved || others.length) {
    const stored = saveDraft(draftOwner, {
      others,
      dirty: source.value !== saved,
      text: source.value,
      name: sourceName,
      dialect: settings.dialect,
    });
    if (!stored) {
      status("Couldn’t store a draft. Save your changes before closing.", true);
      return false;
    }
    ownsDraft = true;
  } else if (ownsDraft) {
    if (!removeOwnDraft(draftOwner)) return false;
    ownsDraft = false;
  }

  // keep the old recovery copy until the replacement has actually been stored
  if (restoredDraft) {
    if (!discardDraft(restoredDraft)) return false;
    restoredDraft = null;
  }
  return true;
}

function setSource(text, name = "", isExample = false) {
  source.value = text;
  sourceName = name;
  initialExample = isExample;
  saved = source.value;
  source.setSelectionRange(0, 0);
  source.scrollTop = 0;
  preview.scrollTop = 0;
  persistDraft();
  refresh();
}

function canReplace() {
  return source.value === saved || window.confirm("Discard the unsaved pseudocode?");
}

const tabs = setupTabs({
  bar: get("tabs"),
  status,
  persist: persistDraft,
  snapshot() {
    return {
      text: source.value,
      name: sourceName,
      saved,
      dialect: settings.dialect,
      initialExample,
      selection: [source.selectionStart, source.selectionEnd],
      scrollTop: source.scrollTop,
    };
  },
  restore(page) {
    initialExample = Boolean(page.initialExample);
    saved = page.saved;
    sourceName = page.name;
    source.value = page.text;
    const valid =
      isDialect(page.dialect) || settings.profiles.some((profile) => profile.id === page.dialect);
    settings.dialect = valid ? page.dialect : "cambridge";
    updateDialectOptions();
    source.setSelectionRange(...(page.selection ?? [0, 0]));
    source.scrollTop = page.scrollTop ?? 0;
    preview.scrollTop = source.scrollTop;
    refresh();
    source.focus();
  },
});

function changed() {
  initialExample = false;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(persistDraft, 250);
  clearTimeout(refreshTimer);
  if (source.value.length > 10_000) {
    refreshTimer = setTimeout(refresh, 100);
    updatePosition();
  } else refresh();
}
source.addEventListener("input", changed);
for (const event of ["select", "keyup", "click"]) source.addEventListener(event, updatePosition);
linkScrolling(source, preview, sourceLines, previewLines);
get("wrap").addEventListener("input", (event) => {
  document.documentElement.classList.toggle("wrap-lines", event.target.checked);
  try {
    localStorage.setItem("wrap", String(event.target.checked));
  } catch {}
});

function openDocument(text, name) {
  if (initialExample || (!source.value && !sourceName)) {
    setSource(text, name);
  } else if (!tabs.create(text, name)) {
    return;
  }
  smart.detect();
  rememberFile({ text, name });
}

async function loadFiles(files) {
  for (const file of files.slice(0, 24)) {
    try {
      if (file.size > sourceLimit) throw new Error("Choose a file smaller than 2 MB.");
      const utf8 = new TextDecoder("utf-8", { fatal: true });
      const text = utf8.decode(await file.arrayBuffer());
      if (text.includes("\0")) throw new Error("Choose a text file.");
      openDocument(text, file.name);
    } catch (error) {
      status(error instanceof TypeError ? "The file is not valid UTF-8." : error.message, true);
    }
  }
}

get("open").addEventListener("click", async () => {
  try {
    if (invoke) {
      const file = await invoke("open_source");
      if (file) openDocument(file.text, file.name);
    } else get("file-picker").click();
  } catch (error) {
    status(String(error), true);
  }
});
get("file-picker").addEventListener("change", async (event) => {
  const files = [...event.target.files];
  event.target.value = "";
  await loadFiles(files);
});
get("example").addEventListener("click", () => {
  if (canReplace()) setSource(currentExample(), "", true);
});
get("clear").addEventListener("click", () => {
  if (canReplace()) {
    setSource("");
    source.focus();
  }
});

function download(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const copyFormat = get("copy-format");
const exportFormat = get("export-format");

// browsers generally accept formatted html but don't expose the system rtf type
if (!invoke) {
  copyFormat.querySelector('[value="rtf"]').remove();
}
const copyLabels = {
  html: "Formatted",
  png: "Image",
  txt: "Text",
  rtf: "RTF",
  markup: "HTML Code",
  rtfcode: "RTF Code",
};
const exportTypes = {
  html: "text/html",
  rtf: "application/rtf",
  png: "image/png",
  txt: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  zip: "application/zip",
  svg: "image/svg+xml",
  tex: "application/x-tex",
  md: "text/markdown",
};

function setOutputLabels() {
  const copyLabel = "Copy " + copyLabels[copyFormat.value];
  const exportLabel = "Export " + exportFormat.value.toUpperCase();
  get("copy").querySelector("span").textContent = copyLabel;
  get("copy").setAttribute("aria-label", copyLabel);
  get("copy-selection").title = copyLabel + " • Selection";
  get("export").querySelector("span").textContent = exportLabel;
  get("export").setAttribute("aria-label", exportLabel + "…");
  get("export").title = exportLabel + "…";
}

for (const select of [copyFormat, exportFormat]) {
  const key = "prettyprint." + select.id;
  const previous = readLocal(key);
  if ([...select.options].some((option) => option.value === previous)) {
    select.value = previous;
  }
  select.addEventListener("change", () => {
    writeLocal(key, select.value);
    setOutputLabels();
  });
}
setOutputLabels();

// pass just the base64 payload over the native bridge
function encodeBinary(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(blob);
  });
}

function exportContent(kind, runs) {
  const theme = currentTheme();
  if (["docx", "md", "tex"].includes(kind)) {
    return documentOutput(kind, runs, theme);
  }
  if (kind === "rtf") {
    return toRtf(runs, theme);
  }
  const header =
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">` +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Pseudocode</title>';
  return header + toHtml(runs, theme);
}

async function saveOutput(name, content, format) {
  if (invoke) {
    const text = content instanceof Blob ? await encodeBinary(content) : content;
    name = await invoke("save_file", { name, text, rich: format === "rtf", format });
  } else {
    download(content, name, exportTypes[format]);
  }
  if (name) status("Exported " + name);
  return name;
}

function printCurrent(runs = outputRuns()) {
  if (!runs.length) {
    status("Enter some pseudocode to print.", true);
    return;
  }
  return printDocument(runs, currentTheme(), readPreferences().margin);
}

async function copyPlainText(text) {
  if (invoke) return invoke("copy_text", { text });
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // the browser may still allow the copy event for a local file
    }
  }
  if (!copyInBrowser(text, null)) throw new Error("Clipboard unavailable.");
}

const trace = setupTrace({ source, get, tabs, saveOutput, copyText: copyPlainText });
const smart = setupSmart({ source, get, applyDialect, baseDialect, status, trace });
const images = setupImages({ get, outputRuns, currentTheme, status, saveOutput });
setupShell({
  get,
  invoke,
  hosted,
  source,
  status,
  tabs,
  loadFiles,
  smart,
  images,
  print: printCurrent,
  goToLine,
  exportSelection: () => save(true, true),
  copyReport: () => copyFormatted(source.selectionStart !== source.selectionEnd, "html"),
});

async function save(isExport, selectionOnly = false) {
  if (isExport && source.value !== renderedSource) refresh();
  if (isExport && !rendered) {
    return;
  }
  const kind = isExport ? exportFormat.value : "txt";
  const start = source.selectionStart;
  const end = source.selectionEnd;
  if (selectionOnly && start === end) {
    status("Select some pseudocode to export.", true);
    return;
  }
  let base = sourceName.replace(/\.[^.]+$/, "") || "Pseudocode";
  if (selectionOnly) {
    const first = lineAt(start) + 1;
    const last = lineAt(end - 1) + 1;
    base += first === last ? `-line-${first}` : `-lines-${first}-${last}`;
  }
  // never suggest an executable or web extension for plain source
  const sourceFile = /\.(txt|pseudo|pseudocode|psc)$/i.test(sourceName)
    ? sourceName
    : base + ".txt";
  let name = isExport ? base + "." + kind : sourceFile;
  try {
    let runs;
    if (kind !== "txt") {
      runs = selectionOnly ? selectedRuns(start, end) : outputRuns();
    }
    if (kind === "pdf") {
      await printCurrent(runs);
      return;
    }
    if (kind === "png" || kind === "svg") {
      await images.exportImage(kind, base, runs);
      return;
    }
    const page = tabs.current();
    let content;
    if (kind === "txt") {
      content = selectionOnly ? source.value.slice(start, end) : source.value;
    } else {
      content = await exportContent(kind, runs);
    }
    name = await saveOutput(name, content, kind);
    if (!name) return;

    // a native save dialog can stay open while the active document changes
    if (!isExport) {
      rememberFile({ name, text: content });
      if (tabs.current() !== page) {
        tabs.savedPage(page, content, name);
        persistDraft();
        return;
      }
      saved = content;
      clearTimeout(draftTimer);
      initialExample = false;
      sourceName = name;
      persistDraft();
      get("file-name").textContent = name;
      get("file-name").title = name;
      get("document-state").textContent = source.value === saved ? "" : "Edited";
    }
    status((isExport ? "Exported " : "Saved ") + name);
  } catch (error) {
    status(error.message ?? String(error), true);
  }
}

function copyInBrowser(text, html) {
  // offline safari may only expose the copy event
  let copied = false;
  function writeClipboard(event) {
    if (!event.clipboardData) {
      return;
    }
    event.clipboardData.setData("text/plain", text);
    if (html) event.clipboardData.setData("text/html", html);
    event.preventDefault();
    copied = true;
  }
  document.addEventListener("copy", writeClipboard, { once: true });
  try {
    document.execCommand("copy");
    return copied;
  } finally {
    document.removeEventListener("copy", writeClipboard);
  }
}

get("save").addEventListener("click", () => save(false));
get("export").addEventListener("click", () => save(true));
function updateSelectionCopy() {
  get("copy-selection").disabled = !rendered || source.selectionStart === source.selectionEnd;
}

source.addEventListener("selectionchange", updateSelectionCopy);
source.addEventListener("select", updateSelectionCopy);

get("copy").addEventListener("click", () => copyFormatted(false));
get("copy-selection").addEventListener("click", () => copyFormatted(true));

async function copyOutput(kind, text, runs) {
  const theme = currentTheme();
  if (kind === "png") {
    if (invoke) {
      const png = await encodeBinary(await renderPng(runs, theme));
      return invoke("copy_image", { png });
    }
    if (!navigator.clipboard?.write || !globalThis.ClipboardItem) {
      throw new Error("Image copy is unavailable. Use Export PNG.");
    }
    // safari needs the write call while the click is still active
    const item = new ClipboardItem({ "image/png": renderPng(runs, theme) });
    return navigator.clipboard.write([item]);
  }
  if (kind === "rtf") {
    return invoke("copy_rtf", { rtf: toRtf(runs, theme), text });
  }
  if (kind === "markup") text = toHtml(runs, theme);
  if (kind === "rtfcode") text = toRtf(runs, theme);
  const html = kind === "html" ? toHtml(runs, theme) : null;
  if (!html) return copyPlainText(text);
  if (invoke) return invoke("copy_formatted", { text, html });
  if (copyInBrowser(text, html)) {
    return;
  }
  if (!navigator.clipboard?.write || !globalThis.ClipboardItem) {
    throw new Error("Clipboard unavailable. Use Export to save a file.");
  }
  const items = { "text/plain": new Blob([text], { type: "text/plain" }) };
  if (html) items["text/html"] = new Blob([html], { type: "text/html" });
  return navigator.clipboard.write([new ClipboardItem(items)]);
}

async function copyFormatted(selectionOnly, kind = copyFormat.value) {
  if (source.value !== renderedSource) refresh();
  if (!rendered) {
    return;
  }
  const start = source.selectionStart;
  const end = source.selectionEnd;
  if (selectionOnly && start === end) {
    return;
  }
  const text = selectionOnly ? source.value.slice(start, end) : source.value;
  try {
    // plain text can skip the full highlighting pass on long documents
    let runs = [];
    if (kind !== "txt") {
      runs = selectionOnly ? selectedRuns(start, end) : outputRuns();
    }
    await copyOutput(kind, text, runs);
    const messages = {
      html: "formatted text",
      png: "image",
      txt: "plain text",
      rtf: "rich text",
      markup: "HTML code as plain text",
      rtfcode: "RTF code as plain text",
    };
    status("Copied " + messages[kind]);
    statusTimer = setTimeout(() => {
      if (source.value === renderedSource) showDocumentStatus();
    }, 2200);
  } catch (error) {
    status("Couldn’t copy. " + (error.message ?? error), true);
  }
}

globalThis.addEventListener("pagehide", persistDraft);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") persistDraft();
});
globalThis.addEventListener("beforeunload", (event) => {
  if (!persistDraft() && (source.value !== saved || tabs.otherDrafts().length)) {
    event.preventDefault();
    event.returnValue = "";
  }
});
refresh();

function applyDialect(dialect) {
  settings.dialect = dialect;
  updateDialectOptions();
  const savedSettings = saveSettings(settings);
  persistDraft();
  refresh();
  if (!savedSettings) status("Local storage is unavailable. Changes last for this session.", true);
  return savedSettings;
}

dialectSelect.addEventListener("change", () => {
  const showExample = initialExample;
  applyDialect(dialectSelect.value);
  if (showExample) setSource(currentExample(), "", true);
});

const rulesDialog = get("rules-dialog");
const rulesBase = get("rules-base");
rulesBase.replaceChildren(
  ...Object.entries(dialects).map(([id, dialect]) => new Option(dialect.name, id)),
);

function openRules() {
  editingProfile = selectedProfile() ?? null;
  get("rules-title").textContent = "Highlighting rules";
  get("rules-name").value = editingProfile?.name ?? "";
  rulesBase.value = baseDialect();
  const rules = editingProfile?.rules;
  get("rules-text").value = readableRules(rules ?? {});
  get("rules-error").hidden = true;
  get("delete-rules").hidden = !editingProfile;
  rulesDialog.showModal();
  get("rules-name").focus();
}

get("rules").addEventListener("click", openRules);
get("cancel-rules").addEventListener("click", () => rulesDialog.close());
const rulePicker = get("rule-picker");
get("import-rules").addEventListener("click", () => rulePicker.click());

rulePicker.addEventListener("change", async () => {
  const file = rulePicker.files[0];
  rulePicker.value = "";
  if (!file) {
    return;
  }
  const errorLabel = get("rules-error");
  try {
    if (file.size > 300_000) {
      throw new Error("This rule file is too large.");
    }
    const profile = decodeRuleFile(await file.text());
    if (!rulesDialog.open) {
      return;
    }
    editingProfile = null;
    get("rules-title").textContent = "Review imported rules";
    get("rules-name").value = profile.name;
    rulesBase.value = profile.base;
    get("rules-text").value = readableRules(profile.rules);
    get("delete-rules").hidden = true;
    errorLabel.hidden = true;
  } catch (error) {
    errorLabel.textContent = error.message ?? String(error);
    errorLabel.hidden = false;
  }
});

get("export-rules").addEventListener("click", async () => {
  const errorLabel = get("rules-error");
  try {
    const name = get("rules-name").value.trim();
    if (!name) {
      throw new Error("Enter a name for these rules.");
    }
    const profile = {
      version: 1,
      name,
      base: rulesBase.value,
      rules: parseRules(get("rules-text").value),
    };
    const text = JSON.stringify(profile, null, 2);
    const fileName = "PrettyPrint-rules.json";
    if (invoke) {
      await invoke("save_file", { name: fileName, text, rich: false, ruleFile: true });
    } else {
      download(text, fileName, "application/json");
    }
    errorLabel.hidden = true;
  } catch (error) {
    errorLabel.textContent = error.message ?? String(error);
    errorLabel.hidden = false;
  }
});

get("rules-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = get("rules-name").value.trim();
  const errorLabel = get("rules-error");
  try {
    if (!name) {
      throw new Error("Enter a name for these rules.");
    }
    if (
      settings.profiles.some(
        (profile) =>
          profile.id !== editingProfile?.id && profile.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw new Error("A saved rule set already has that name.");
    if (!editingProfile && settings.profiles.length >= 24) {
      throw new Error("Delete a rule set before adding another.");
    }

    const profile = {
      id: editingProfile?.id ?? `saved:${newLocalId()}`,
      name,
      base: rulesBase.value,
      rules: parseRules(get("rules-text").value),
    };
    const index = settings.profiles.findIndex((item) => item.id === profile.id);
    if (index === -1) {
      settings.profiles.push(profile);
    } else {
      settings.profiles[index] = profile;
    }

    rulesDialog.close();
    if (applyDialect(profile.id)) status(`Saved highlighting rules for ${name}`);
  } catch (error) {
    errorLabel.textContent = error.message ?? String(error);
    errorLabel.hidden = false;
  }
});

get("delete-rules").addEventListener("click", () => {
  if (!editingProfile || !window.confirm(`Delete the “${editingProfile.name}” rules?`)) {
    return;
  }
  settings.profiles = settings.profiles.filter((profile) => profile.id !== editingProfile.id);
  rulesDialog.close();
  applyDialect(editingProfile.base);
});

const draftDialog = get("draft-dialog");
const draftPicker = get("draft-picker");

function showDrafts() {
  if (!pendingDrafts.length) {
    draftDialog.close();
    return;
  }
  draftPicker.replaceChildren();
  get("draft-choice").hidden = pendingDrafts.length === 1;
  for (const { draft } of pendingDrafts) {
    const title = draft.name || "Untitled";
    const time = draft.updated ? new Date(draft.updated).toLocaleString() : "";
    const count = 1 + (draft.others?.length ?? 0);
    const summary = count > 1 ? count + " tabs" : draft.text.length + " characters";
    draftPicker.add(new Option([title, summary, time].filter(Boolean).join(" · ")));
  }
  if (!draftDialog.open) draftDialog.showModal();
}

function startFresh() {
  pendingDrafts = [];
  draftDialog.close();
  setSource("");
  source.focus();
}

draftDialog.addEventListener("cancel", startFresh);
get("skip-draft").onclick = startFresh;
get("restore-draft").addEventListener("click", () => {
  restoredDraft = pendingDrafts[draftPicker.selectedIndex];
  const { draft } = restoredDraft;
  pendingDrafts = [];
  draftDialog.close();

  if (
    isDialect(draft.dialect) ||
    settings.profiles.some((profile) => profile.id === draft.dialect)
  ) {
    settings.dialect = draft.dialect;
    updateDialectOptions();
  }
  source.value = draft.text;
  sourceName = draft.name;
  initialExample = false;
  saved = draft.dirty === false ? source.value : null;
  tabs.recover(draft.others);
  refresh();
  if (persistDraft()) status("Unsaved draft restored");
  source.focus();
});

get("discard-draft").addEventListener("click", () => {
  const index = draftPicker.selectedIndex;
  if (!discardDraft(pendingDrafts[index])) {
    get("draft-message").textContent = "Couldn’t remove the draft from this device.";
    return;
  }
  pendingDrafts.splice(index, 1);
  showDrafts();
});

showDrafts();
