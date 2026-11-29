import assert from "node:assert/strict";
import test from "node:test";
import { example, format, toHtml, toRtf } from "../ui/format.js";

test("Cambridge highlighting preserves the sample and styles known names", () => {
  const { runs, warnings } = format(example);
  assert.equal(warnings, 0);
  assert.equal(runs.map(run => run.text).join(""), example);
  assert(runs.some(run => run.text === "SumUpTo" && run.role === "callable"));
  assert(runs.some(run => run.text === "FUNCTION" && run.role === "keyword"));
});

test("unfinished strings stay visible and report the line", () => {
  const result = format("x ← 4\nPRINT \"hello");
  assert.equal(result.runs.map(run => run.text).join(""), "x ← 4\nPRINT \"hello");
  assert.equal(result.firstWarning, "Unclosed string on line 2");
});

test("AI applies styles only to matched identifiers, with local strings and comments", () => {
  const source = "loopUntil ready\nsay '“hi”' # loopUntil\n_été";
  const classes = JSON.parse('{"loopUntil":"keyword","say":"callable","ready":"#abc","_été":"member"}');
  const { runs, warnings } = format(source, classes);
  const styles = Object.fromEntries(runs.map(run => [run.text, run.role]));
  assert.equal(runs.map(run => run.text).join(""), source);
  assert.equal(warnings, 0);
  assert.equal(styles.loopUntil, "keyword");
  assert.equal(styles.say, "callable");
  assert.equal(styles["'“hi”'"], "string");
  assert.equal(styles["# loopUntil"], "comment");
  assert.equal(styles["_été"], "member");
});

test("formatted copy is escaped and RTF preserves whitespace and Unicode", () => {
  const { runs } = format('PRINT "<b>& 😀"\n\tX ← {4}');
  const html = toHtml(runs);
  const rtf = toRtf(runs);
  assert(html.includes("&lt;b&gt;&amp;"));
  assert(!html.includes("<b>"));
  assert(rtf.startsWith("{\\rtf1"));
  assert(rtf.includes("\\u-10179?\\u-8704?"));
  assert(rtf.includes("\\tab "));
  assert(rtf.includes("\\u8592?"));
  assert(rtf.includes("\\{"));
});

test("handles leading decimals and indexed members without RegExp lookbehind", () => {
  const source = "OUTPUT .5, row.12, .23, 1.75";
  const { runs, warnings } = format(source);
  assert.equal(warnings, 0);
  assert.equal(runs.map(run => run.text).join(""), source);
  assert.deepEqual(runs.filter(run => run.role === "number").map(run => run.text),
    [".5", "12", ".23", "1.75"]);
});

test("handles a long unfinished block comment in AI mode without rescanning it", () => {
  const source = "set a = 1\n" + "/* keep typing\n".repeat(6000);
  const result = format(source, { set: "keyword" });
  assert.equal(result.runs.at(-1).role, "comment");
  assert.equal(result.runs.map(run => run.text).join(""), source);
});
