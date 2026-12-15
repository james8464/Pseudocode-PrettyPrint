import test from "node:test";
import assert from "node:assert/strict";
import { createHighlighter, decodeRoles, format } from "../ui/format.js";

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
