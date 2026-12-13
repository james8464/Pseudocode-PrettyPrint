import assert from "node:assert/strict";
import test from "node:test";
import { renderPng } from "../ui/image.js";

const theme = {
  font: "Menlo",
  size: 12,
  spacing: 1.5,
  tab: 4,
  bold: true,
  italic: true,
  includeBackground: true,
  background: "#ffffff",
  colours: { keyword: "#aa3333", comment: "#555555", plain: "#111111" },
};

// record drawing commands independently of the fonts installed on CI
function recordDrawing(t) {
  const calls = [];
  const context = {
    measureText(text) {
      return { width: Array.from(text).length * 7 };
    },
    scale(factor) {
      this.factor = factor;
    },
    fillRect() {
      this.background = this.fillStyle;
    },
    fillText(text, x, y) {
      calls.push({ text, x, y, font: this.font, colour: this.fillStyle });
    },
  };
  const canvas = {
    getContext: () => context,
    toBlob(resolve, type) {
      resolve(new Blob([], { type }));
    },
  };
  globalThis.document = { createElement: () => canvas };
  t.after(() => {
    delete globalThis.document;
  });
  return { calls, context, canvas };
}

test("PNG preserves tab stops, Unicode and CRLF across style changes", async t => {
  const { calls, context, canvas } = recordDrawing(t);
  const image = await renderPng([
    { text: "IF", role: "keyword" },
    { text: "\tα ← 👩🏽‍💻\r", role: "plain" },
    { text: "\n// é", role: "comment" },
  ], theme);

  assert.equal(image.type, "image/png");
  assert.equal(context.factor, 2);
  assert.equal(context.background, theme.background);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].text, "α ← 👩🏽‍💻");
  assert.equal(calls[1].x - calls[0].x, 4 * 7);
  assert.equal(calls[2].x, calls[0].x);
  assert.equal(calls[2].y - calls[0].y, 18);
  assert.match(calls[0].font, /700/);
  assert.match(calls[2].font, /italic/);
  assert.equal(calls[2].colour, theme.colours.comment);
  assert.equal(canvas.width, 0);
});

test("larger PNGs use 1× and can leave the background transparent", async t => {
  const { context } = recordDrawing(t);
  await renderPng([{ text: "x".repeat(600), role: "plain" }], {
    ...theme,
    includeBackground: false,
  });
  assert.equal(context.factor, 1);
  assert.equal(context.background, undefined);
});

test("oversized PNGs fail before allocating the backing buffer", async t => {
  const { canvas } = recordDrawing(t);
  const examples = ["x".repeat(1200), "\n".repeat(500), "x".repeat(550) + "\n".repeat(200)];
  for (const text of examples) {
    await assert.rejects(renderPng([{ text, role: "plain" }], theme), /Copy Selection/);
  }
  assert.equal(canvas.width, undefined);
});
