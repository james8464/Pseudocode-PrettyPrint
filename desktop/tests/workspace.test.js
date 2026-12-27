import assert from "node:assert/strict";
import test from "node:test";
import { cleanRules, decodeRuleFile, parseRules, readableRules } from "../ui/dialects.js";
import {
  loadDrafts,
  discardDraft,
  loadSettings,
  saveDraft,
  saveSettings,
  sourceLimit,
} from "../ui/workspace.js";
import { format } from "../ui/format.js";

test("round trips editable rules and accepts only supported roles", () => {
  const original = { loopUntil: "keyword", Résumé: "callable", value: "plain" };
  assert.deepEqual(parseRules(readableRules(original)), original);
  assert.deepEqual(cleanRules({ ...original, "<script>": "keyword", bad: "#00ff00" }), original);
  assert.throws(() => parseRules("keyword: x\nplain: x"), /more than one role/);
  assert.throws(() => parseRules("green: x"), /role/);
  assert.throws(() => parseRules("keyword: x<>"), /invalid identifier/);
  const result = format("loopUntil loopuntil Résumé value", original, "general");
  assert(result.runs.some((run) => run.text === "loopUntil" && run.role === "keyword"));
  assert(!result.runs.some((run) => run.text === "loopuntil" && run.role === "keyword"));
});

test("keeps drafts and reusable rules local and tolerates damaged preferences", () => {
  const values = new Map();
  globalThis.localStorage = {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index],
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const settings = {
    dialect: "saved:class",
    profiles: [{ id: "saved:class", name: "Class", base: "aqa", rules: { custom: "keyword" } }],
  };
  const draft = { name: "sample.txt", text: "WRITE something", dialect: settings.dialect };
  assert(saveSettings(settings));
  values.set("prettyprint.draft.v1", JSON.stringify(draft));
  assert.deepEqual(loadSettings(), settings);
  assert.deepEqual(loadDrafts()[0].draft, draft);
  assert(!saveDraft("other", { ...draft, text: "a".repeat(sourceLimit + 1) }));
  assert.deepEqual(loadDrafts()[0].draft, draft);
  values.set("prettyprint.settings.v1", "{");
  assert.equal(loadSettings().dialect, "cambridge");
  values.set("prettyprint.settings.v1", '{"dialect":{"toString":null,"valueOf":null}}');
  assert.equal(loadSettings().dialect, "cambridge");
  assert(discardDraft(loadDrafts()[0]));
  assert.deepEqual(loadDrafts(), []);

  assert(saveDraft("writer", draft));
  const original = loadDrafts()[0];
  assert(saveDraft("writer", { ...draft, text: "OUTPUT 20" }));
  assert(saveDraft("second", { ...draft, text: "OUTPUT 30" }));
  assert(discardDraft(original));
  assert.deepEqual(
    loadDrafts()
      .map((item) => item.draft.text)
      .sort(),
    ["OUTPUT 20", "OUTPUT 30"],
  );
  assert(!saveDraft("second", { ...draft, others: [{ ...draft, name: "../hello" }] }));
  assert(!saveDraft("second", { ...draft, others: Array(24).fill(draft) }));
  const full = { ...draft, text: "a".repeat(sourceLimit) };
  assert(!saveDraft("second", { ...full, others: [full, full] }));
  assert.equal(loadDrafts().length, 2);
  values.set("prettyprint.draft.v2.bad", '{"text":"bad","dialect":"aqa","name":"","updated":{}}');
  assert.equal(loadDrafts().length, 2);
});

test("rule files reject malformed payloads and keep validated classifications", () => {
  const profile = { version: 1, name: "Class", base: "aqa", rules: { Répéter: "keyword" } };
  const { version, ...expected } = profile;
  assert.deepEqual(decodeRuleFile(JSON.stringify(profile)), expected);
  assert.throws(() => decodeRuleFile(JSON.stringify({ ...profile, version: 2 })));
  assert.throws(() => decodeRuleFile(JSON.stringify({ ...profile, rules: { bad: "blue" } })));
});

test("preference migration preserves user choices and bounds numeric inputs", async () => {
  const { readPreferences, preferencesKey } = await import("../ui/preferences.js");
  const original = globalThis.localStorage;
  const store = new Map([
    ["prettyprint.preferences.v1", JSON.stringify({ lines: false, zoom: 500, margin: -2 })],
  ]);
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  };
  try {
    const prefs = readPreferences();
    assert.equal(prefs.lines, false);
    assert.equal(prefs.zoom, 220);
    assert.equal(prefs.margin, 0);
    assert(store.has(preferencesKey));
    assert(!store.has("prettyprint.preferences.v1"));
  } finally {
    globalThis.localStorage = original;
  }
});
