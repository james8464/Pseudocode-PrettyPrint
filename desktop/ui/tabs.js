import { readLocal, writeLocal, sourceLimit } from "./workspace.js";

const recentKey = "prettyprint.recent.v1";

function readableFile(file) {
  return (
    typeof file?.text === "string" &&
    file.text.length <= sourceLimit &&
    typeof file.name === "string" &&
    file.name.length <= 255 &&
    !/[\\/\x00-\x1f]/.test(file.name)
  );
}

export function recentFiles() {
  const files = readLocal(recentKey);
  return Array.isArray(files) ? files.filter(readableFile).slice(0, 8) : [];
}

export function rememberFile(file) {
  if (!file.name || !readableFile(file) || !getRecentPreference()) return;
  const files = recentFiles().filter((entry) => entry.name !== file.name);
  files.unshift({ text: file.text, name: file.name });
  // leave space for draft recovery even if a large file was just opened
  let remaining = 750000;
  const limited = files.slice(0, 8).filter((entry) => {
    if (entry.text.length > remaining) return false;
    remaining -= entry.text.length;
    return true;
  });
  writeLocal(recentKey, limited);
}

function getRecentPreference() {
  return readLocal("prettyprint.preferences.v2")?.recent !== false;
}

export function clearRecent() {
  writeLocal(recentKey, null);
}

export function setupTabs({ bar, snapshot, restore, persist, status }) {
  let active = {};
  let pages = [active];

  function stash() {
    Object.assign(active, snapshot());
    active.dirty = active.text !== active.saved;
  }

  function draw() {
    bar.hidden = pages.length < 2;
    bar.replaceChildren();
    if (bar.hidden) return;
    for (const [index, page] of pages.entries()) {
      const item = document.createElement("div");
      const button = document.createElement("button");
      const title = page.name || "Untitled " + (index + 1);
      button.textContent = (page.dirty ? "• " : "") + title;
      button.title = title;
      button.setAttribute("aria-pressed", String(page === active));
      button.addEventListener("click", () => select(page));
      const close = document.createElement("button");
      close.setAttribute("aria-label", "Close " + title);
      close.textContent = "×";
      close.addEventListener("click", () => remove(page));
      item.append(button, close);
      bar.append(item);
    }
    const add = document.createElement("button");
    add.textContent = "+";
    add.setAttribute("aria-label", "New tab");
    add.addEventListener("click", () => create());
    bar.append(add);
    bar
      .querySelector('[aria-pressed="true"]')
      .scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function activate(page) {
    active = page;
    restore(page);
    draw();
    if (!persist()) status("Draft storage is full. Save your changes before closing.", true);
  }

  function select(page) {
    if (page === active) return;
    stash();
    activate(page);
  }

  function create(text = "", name = "") {
    if (pages.length >= 24) {
      status("Close a tab before opening another.", true);
      return false;
    }
    stash();
    const page = { text, name, saved: text, dialect: active.dialect };
    pages.push(page);
    activate(page);
    return true;
  }

  function remove(page = active) {
    stash();
    if (page.dirty && !confirm("Discard unsaved changes in " + (page.name || "this tab") + "?"))
      return;
    const index = pages.indexOf(page);
    pages.splice(index, 1);
    if (!pages.length) pages = [{ text: "", name: "", saved: "", dialect: active.dialect }];
    if (page === active) activate(pages[Math.min(index, pages.length - 1)]);
    else {
      draw();
      persist();
    }
  }

  function otherDrafts() {
    return pages
      .filter((page) => page !== active && page.dirty)
      .map(({ name, text, dialect }) => ({ name, text, dialect }));
  }

  function recover(drafts) {
    if (!Array.isArray(drafts)) return;
    for (const entry of drafts.slice(0, 23)) {
      if (readableFile(entry) && typeof entry.dialect === "string") {
        pages.push({
          text: entry.text,
          name: entry.name,
          dialect: entry.dialect,
          saved: null,
          dirty: true,
        });
      }
    }
    update();
  }

  function update() {
    const { name, dirty } = active;
    stash();
    if (name !== active.name || dirty !== active.dirty || (bar.hidden && pages.length > 1)) draw();
  }

  function savedPage(page, text, name) {
    if (!pages.includes(page)) return;
    page.saved = text;
    page.name = name;
    page.dirty = page.text !== text;
    draw();
  }

  return {
    create,
    remove,
    update,
    otherDrafts,
    recover,
    savedPage,
    current: () => active,
    next(step) {
      select(pages[(pages.indexOf(active) + step + pages.length) % pages.length]);
    },
  };
}
