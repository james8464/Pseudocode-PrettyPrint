import { cleanRules, isDialect } from "./dialects.js";

export const sourceLimit = 2_000_000;
const settingsKey = "prettyprint.settings.v1";
const draftKey = "prettyprint.draft.v1";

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

export function loadDraft() {
  const draft = readLocal(draftKey);
  if (typeof draft?.text !== "string" || draft.text.length > sourceLimit) {
    return null;
  }
  if (typeof draft.name !== "string" || typeof draft.dialect !== "string") {
    return null;
  }
  if (draft.name.length > 255 || /[\\/\x00-\x1f]/u.test(draft.name)) {
    return null;
  }
  return draft;
}

export function saveDraft(draft) {
  if (draft && draft.text.length > sourceLimit) {
    return false;
  }
  if (draft?.others?.some((page) => page.text.length > sourceLimit)) return false;
  return writeLocal(draftKey, draft);
}

export function isCurrentDraft(snapshot) {
  const current = loadDraft();
  return (
    current !== null &&
    current.owner === snapshot.owner &&
    current.text === snapshot.text &&
    current.name === snapshot.name &&
    current.dialect === snapshot.dialect &&
    JSON.stringify(current.others) === JSON.stringify(snapshot.others)
  );
}

export function newLocalId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
}

export function discardDraft(owner) {
  const draft = loadDraft();
  return draft?.owner === owner ? saveDraft(null) : true;
}
