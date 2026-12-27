import { cleanRules, isDialect } from "./dialects.js";

export const sourceLimit = 2_000_000;
const settingsKey = "prettyprint.settings.v1";
const legacyDraftKey = "prettyprint.draft.v1";
const draftPrefix = "prettyprint.draft.v2.";

export function readLocal(key) {
  try {
    return JSON.parse(globalThis.localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function writeLocal(key, value) {
  try {
    if (value === null) {
      globalThis.localStorage.removeItem(key);
    } else {
      globalThis.localStorage.setItem(key, JSON.stringify(value));
    }
    return true;
  } catch {
    return false;
  }
}

export function loadSettings() {
  const saved = readLocal(settingsKey) ?? {};
  const profiles = [];
  const ids = new Set();
  for (const item of Array.isArray(saved.profiles) ? saved.profiles : []) {
    if (profiles.length >= 24) {
      continue;
    }
    if (typeof item?.id !== "string" || !/^saved:[a-z0-9-]+$/.test(item.id)) {
      continue;
    }
    if (ids.has(item.id) || typeof item.name !== "string" || !item.name.trim()) {
      continue;
    }
    if (!isDialect(item.base)) {
      continue;
    }
    ids.add(item.id);
    profiles.push({
      id: item.id,
      name: item.name.trim().slice(0, 60),
      base: item.base,
      rules: cleanRules(item.rules),
    });
  }

  const dialect = isDialect(saved.dialect) || ids.has(saved.dialect) ? saved.dialect : "cambridge";
  return { dialect, profiles };
}

export function saveSettings(settings) {
  return writeLocal(settingsKey, settings);
}

function validPage(page) {
  return (
    typeof page?.text === "string" &&
    page.text.length <= sourceLimit &&
    typeof page.name === "string" &&
    page.name.length <= 255 &&
    !/[\\/\x00-\x1f]/u.test(page.name) &&
    typeof page.dialect === "string" &&
    page.dialect.length <= 128
  );
}

function validDraft(draft) {
  if (!validPage(draft)) return false;
  if (draft.updated !== undefined && !Number.isFinite(draft.updated)) return false;
  const others = draft.others ?? [];
  if (!Array.isArray(others) || others.length > 23) return false;

  // avoid serialising dozens of large tabs when they won't fit into local storage
  let characters = draft.text.length;
  for (const page of others) {
    if (!validPage(page)) return false;
    characters += page.text.length;
    if (characters > 5_000_000) return false;
  }
  return true;
}

export function loadDrafts() {
  const drafts = [];
  function add(key) {
    const draft = readLocal(key);
    if (validDraft(draft)) drafts.push({ key, draft });
  }
  add(legacyDraftKey);
  try {
    const storage = globalThis.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(draftPrefix)) add(key);
    }
  } catch {
    // some browsers disable local storage for downloaded files
  }
  return drafts.sort((a, b) => (b.draft.updated ?? 0) - (a.draft.updated ?? 0));
}

export function saveDraft(owner, draft) {
  if (!validDraft(draft)) return false;
  return writeLocal(draftPrefix + owner, { ...draft, updated: Date.now() });
}

export function removeOwnDraft(owner) {
  return writeLocal(draftPrefix + owner, null);
}

export function discardDraft({ key, draft }) {
  if (key !== legacyDraftKey && !key.startsWith(draftPrefix)) return false;
  // another window may have saved changes while the prompt was open
  const latest = readLocal(key);
  if (JSON.stringify(latest) !== JSON.stringify(draft)) return true;
  return writeLocal(key, null);
}

export function newLocalId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
}
