import assert from "node:assert/strict";
import test from "node:test";
import { traceSource, traceColumns, recordStep, undoStep, traceText } from "../ui/trace.js";

const source = [
  "// mock = 42",
  "DECLARE total, i : INTEGER",
  "total ← 0",
  "FOR i ← 1 TO 2",
  "    INPUT value",
  "    total ← total + value",
  "NEXT i",
  'OUTPUT "mock ← 4", total',
].join("\n");
function fresh() {
  return { ...traceSource(source), rows: [], index: 1, edits: ["0"], output: "" };
}

test("suggests columns from real assignments, with original line numbers", () => {
  const info = traceSource(source);
  assert.deepEqual(info.names, ["total", "i", "value"]);
  assert.equal(info.lines[0].line, 2);
  assert.equal(info.lines[3].raw, "    INPUT value");
  assert.deepEqual(
    traceSource("/* outer\nINPUT fake\n*/\nSET x TO 3\ny := 2\nREAD z\nFOR EACH k IN keys").names,
    ["x", "y", "z", "k"],
  );
});
test("column names are editable and constrained, including output-only traces", () => {
  assert.deepEqual(traceColumns(" a[0], cost "), ["a[0]", "cost"]);
  assert.deepEqual(traceColumns(""), []);
  assert.throws(() => traceColumns("a,,b"), /name/);
  assert.throws(() => traceColumns("a,a"), /different/);
  assert.throws(() => traceColumns(Array(11).fill("i").join(",")), /ten/);
  assert.throws(() => traceSource("// hi"), /Enter/);
  assert.throws(() => traceSource("x\n".repeat(401)), /400/);
});
test("blank means carry forward, output is local to a step and loops can revisit lines", () => {
  const sheet = fresh();
  recordStep(sheet);
  sheet.edits = ["", "1", "-4"];
  sheet.output = "first";
  recordStep(sheet);
  sheet.index = 1;
  sheet.edits = ["-4"];
  recordStep(sheet);
  assert.deepEqual(sheet.rows[2], { index: 1, values: ["-4", "1", "-4"], output: "" });
  assert.deepEqual(sheet.rows[0].values, ["0", "", ""]);
  undoStep(sheet);
  undoStep(sheet);
  assert.deepEqual(sheet.edits, ["", "1", "-4"]);
  assert.equal(sheet.output, "first");
  assert.equal(sheet.index, 2);
  recordStep(sheet);
  assert.equal(sheet.rows.length, 2);
});
test("a step on the last line keeps it selected, and tables have a size limit", () => {
  const sheet = fresh();
  sheet.index = sheet.lines.length - 1;
  for (let i = 0; i < 250; i++) recordStep(sheet);
  assert.equal(sheet.index, sheet.lines.length - 1);
  assert.throws(() => recordStep(sheet), /250/);
});
test("table exports preserve original line numbers, escape Markdown and neutralise formulas", () => {
  const sheet = fresh();
  sheet.edits = ["-7", "=X(2)", "x|y"];
  sheet.output = "<b>\nhello";
  recordStep(sheet);
  assert.equal(
    traceText(sheet, false),
    "Step\tLine\ttotal\ti\tvalue\tOutput\n1\t3\t-7\t'=X(2)\tx|y\t<b> hello\n",
  );
  const md = traceText(sheet, true);
  assert.match(md, /x&#124;y/);
  assert.match(md, /&#60;b&#62; hello/);
  assert.ok(md.includes("| 1 | 3 | -7 | =X(2) |"));
});
