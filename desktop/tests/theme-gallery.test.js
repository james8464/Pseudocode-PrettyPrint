import test from "node:test";
import assert from "node:assert/strict";
import {
  presets,
  readAppearance,
  parseThemeFile,
  normalizeTheme,
  roleStyle,
} from "../ui/themes.js";
import { toRtf, toHtml } from "../ui/format.js";

test("saved emphasis overrides propagate to HTML and RTF", () => {
  const theme = {
    ...presets[1],
    styles: { number: { italic: true, bold: true, underline: true }, keyword: { bold: false } },
  };
  const restored = parseThemeFile(JSON.stringify({ version: 1, theme }));
  assert.equal(roleStyle(restored, "keyword").bold, false);
  assert.equal(roleStyle(restored, "callable").bold, true);
  const runs = [
    { role: "number", text: "100" },
    { role: "plain", text: " points" },
  ];
  assert.match(
    toHtml(runs, restored),
    /font-weight:bold;font-style:italic;text-decoration:underline/,
  );
  const rtf = toRtf(runs, restored);
  assert.ok(rtf.includes("\\ul\\cf6\\b\\i 100\\ulnone"));
});

test("theme files reject unsafe styles, colours and fonts", () => {
  const theme = presets[0];
  for (const invalid of [
    { font: "fake;font" },
    { size: 99 },
    { colours: {} },
    { styles: { plain: { bold: "true" } } },
    { styles: { alien: {} } },
  ]) {
    assert.throws(() =>
      parseThemeFile(JSON.stringify({ version: 1, theme: { ...theme, ...invalid } })),
    );
  }
  assert.throws(() => parseThemeFile(JSON.stringify({ version: 2, theme })));
  for (const preset of presets) {
    const imported = parseThemeFile(JSON.stringify({ version: 1, theme: preset }));
    assert.deepEqual(normalizeTheme(imported), normalizeTheme(preset));
  }
});

test("appearance preferences handle older settings and missing profiles", () => {
  const old = readAppearance({ active: "nord" });
  assert.equal(old.active.id, "nord");
  assert.equal(old.automatic, false);
  const prefs = readAppearance({ automatic: true, dark: "theme-missing", light: "github" });
  assert.equal(prefs.dark, "xcode-dark");
  assert.equal(prefs.light, "github");
});
