import test from "node:test";
import assert from "node:assert/strict";
import { createHighlighter, decodeRoles, format, sliceRuns } from "../ui/format.js";
import { largePreview } from "../ui/large.js";

test("incremental preview and complete exports agree after varied edits", () => {
  // a fixed seed keeps each failure reproducible
  let seed = 41;
  function pick(count) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % count;
  }

  const samples = [
    "OUTPUT α ← 2\n",
    "\t",
    "“",
    '"ok"',
    "👋",
    "x.55",
    "/*",
    "*/",
    "END",
    "/* B\nC */",
    " CALL Z",
    "function Paint\n",
    "a.b",
    "\n   (",
    "\n",
    "OUTPUT ",
  ];
  const highlight = createHighlighter();
  let text = 'Paint(x)\nIF n <> 1 THEN\n OUTPUT "Hello"\nENDIF\n'.repeat(160);
  for (let i = 0; i < 80; i++) {
    const dialect = ["cambridge", "ocr", "aqa", "structured"][i % 4];
    const rules = i % 7 === 0 ? { Paint: "plain", END: "member" } : null;
    const index = pick(text.length);
    text = text.slice(0, index) + samples[pick(samples.length)] + text.slice(index + pick(5));
    const expected = format(text, rules, dialect);
    const actual = highlight(text, rules, dialect);
    assert.deepEqual(decodeRoles(text, actual.codes), expected.runs);
    assert.equal(actual.warnings, expected.warnings);
    assert.equal(actual.firstWarning, expected.firstWarning);
  }
});

test("a local edit to a large file rescans only the changed block", () => {
  const highlight = createHighlighter();
  const lines = Array.from({ length: 10_000 }, (_, i) => "OUTPUT " + i);
  const text = lines.join("\n");
  const initial = highlight(text, null, "cambridge");
  assert.equal(initial.scanned, text.length);
  assert.equal(highlight(text, null, "cambridge").scanned, 0);
  lines[7000] = "OUTPUT 8888";
  const changed = highlight(lines.join("\n"), null, "cambridge");
  assert(changed.scanned > 0 && changed.scanned < 2100);
  const renamed = "FUNCTION Printer\n" + text + "\nPrinter";
  const result = highlight(renamed, null, "cambridge");
  assert.equal(decodeRoles(renamed, result.codes).at(-1).role, "callable");
});

test("editing a function body reuses declarations from unchanged blocks", () => {
  const highlight = createHighlighter();
  const lines = Array.from({ length: 4000 }, (_, i) => "OUTPUT " + i);
  lines[0] = "Paint";
  lines[3000] = "FUNCTION Paint";
  const initial = highlight(lines.join("\n"), null, "cambridge");
  assert.equal(decodeRoles("Paint", initial.codes)[0].role, "callable");

  lines[2400] = "OUTPUT 3999";
  const changed = highlight(lines.join("\n"), null, "cambridge");
  assert(changed.declarationScanned > 0 && changed.declarationScanned < 2100);
  assert(changed.scanned > 0 && changed.scanned < 2100);

  // renaming a function must also update references before its definition
  lines[3000] = "FUNCTION Draw";
  const text = lines.join("\n");
  const renamed = highlight(text, null, "cambridge");
  assert.deepEqual(decodeRoles(text, renamed.codes), format(text).runs);
  assert.equal(decodeRoles("Paint", renamed.codes)[0].role, "plain");
});

test("a declaration can span multiple blocks of whitespace", () => {
  const highlight = createHighlighter();
  const gap = "\n" + " ".repeat(2050) + "\n";
  for (const keyword of ["FUNCTION", "OUTPUT  ", "FUNCTION"]) {
    const text = "Paint\n" + " ".repeat(2048) + keyword + gap + gap + "Paint\n";
    const result = highlight(text, null, "cambridge");
    assert.deepEqual(decodeRoles(text, result.codes), format(text).runs);
  }
});

test("a selection decoded directly from the preview preserves its surrounding context", () => {
  const text = 'FUNCTION Paint\n' + 'OUTPUT "👋"\n'.repeat(200) + "Paint\n";
  const { codes } = createHighlighter()(text, null, "cambridge");
  const start = text.indexOf("👋", 2000);
  const end = text.length - 2;
  assert.deepEqual(
    decodeRoles(text, codes, start, end),
    sliceRuns(format(text).runs, start, end),
  );
});

test("clearing an unfinished preview releases its worker and discards pending edits", (t) => {
  const originalWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  t.after(() => {
    if (originalWorker) {
      Object.defineProperty(globalThis, "Worker", originalWorker);
    } else {
      delete globalThis.Worker;
    }
  });
  const workers = [];
  globalThis.Worker = class {
    constructor() {
      workers.push(this);
    }
    postMessage({ text }) {
      this.text = text;
    }
    terminate() {
      this.terminated = true;
    }
  };
  const attributes = new Map();
  const preview = largePreview({
    setAttribute: (key, value) => attributes.set(key, value),
    removeAttribute: (key) => attributes.delete(key),
    replaceChildren() {},
  });
  preview.show("first draft", null, "cambridge", assert.fail);
  preview.show("pending edit", null, "cambridge", assert.fail);
  assert.equal(attributes.get("aria-busy"), "true");
  preview.clear();
  assert.equal(workers[0].terminated, true);
  assert.equal(workers[0].onmessage, null);
  assert.equal(attributes.has("aria-busy"), false);

  preview.show("new draft", null, "cambridge", assert.fail);
  assert.equal(workers[1].text, "new draft");
  preview.close();
  assert.equal(workers[1].terminated, true);
});
