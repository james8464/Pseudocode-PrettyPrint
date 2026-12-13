import assert from "node:assert/strict";
import test from "node:test";
import { presets, readAppearance, normalizeTheme } from "../ui/themes.js";

test("every preset has all seven colours and a safe export background", () => {
  assert.equal(new Set(presets.map((item) => item.id)).size, presets.length);
  for (const theme of presets) {
    const checked = normalizeTheme(theme);
    assert.deepEqual(checked.colours, theme.colours);
    assert.equal(checked.background, theme.background);
  }
});

test("damaged settings cannot supply css or override a preset", () => {
  const damaged = {
    id: "theme-one",
    name: "Notes",
    font: "Menlo; background: url(x)",
    spacing: "10px",
    colours: { keyword: "#ffaabb", plain: "red;display:none" },
  };
  const { choices, active } = readAppearance({
    custom: [null, damaged, damaged, { ...damaged, id: "github" }],
    active: "theme-one",
  });
  assert.equal(choices.length, presets.length + 1);
  assert.equal(active.font, "Menlo");
  assert.equal(active.spacing, 1.75);
  assert.equal(active.colours.plain, presets[0].colours.plain);
  assert.equal(active.colours.keyword, "#ffaabb");
  assert.equal(readAppearance({ active: "constructor" }).active.id, "colour");
});
