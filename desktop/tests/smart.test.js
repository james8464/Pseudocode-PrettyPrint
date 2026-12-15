import test from "node:test";
import assert from "node:assert/strict";
import { dialects } from "../ui/dialects.js";
import {
  detectSmartDialect,
  smartIndent,
  smartCapitalise,
  smartConvert,
  smartDiagnostics,
} from "../ui/smart.js";
const checks = { syntax: true, variables: true };
test("local recognition ignores comments, strings and ambiguous clues", () => {
  for (const [id, preset] of Object.entries(dialects)) {
    if (id === "general") continue;
    assert.equal(detectSmartDialect(preset.example), id);
    assert.deepEqual(smartDiagnostics(preset.example, id, checks), []);
  }
  assert.equal(detectSmartDialect('// DECLARE\nOUTPUT "end loop"\n/* ENDFOR */'), null);
  assert.equal(detectSmartDialect("x ← 0\nOUTPUT x"), null);
});
test("applying case and indentation preserves comments and quoted text", () => {
  const text = 'if x then\noutput "else" // then\nelse\n/* if\nwhile */\noutput y\nendif';
  const result = smartIndent(smartCapitalise(text, "cambridge"), "cambridge", "  ");
  assert.equal(
    result,
    'IF x THEN\n  OUTPUT "else" // then\nELSE\n/* if\nwhile */\n  OUTPUT y\nENDIF',
  );
  assert.equal(smartIndent(result, "cambridge", "  "), result);
});
test("diagnostics identify unclosed syntax and optional variable hints", () => {
  const text = 'DECLARE temp : INTEGER\nIF flag THEN\nx ← 1\nOUTPUT "oops';
  const issues = smartDiagnostics(text, "cambridge", checks);
  assert.deepEqual(
    issues.map((issue) => issue.line),
    [1, 2, 3, 3, 4],
  );
  assert.equal(text.slice(issues[1].start, issues[1].end), "IF flag THEN");
  assert.equal(smartDiagnostics(text, "cambridge", { syntax: true }).length, 2);
  assert.equal(smartDiagnostics(text, "cambridge", {}).length, 0);
  assert.equal(smartDiagnostics("ENDIF\n".repeat(150), "cambridge", checks).length, 100);
});
test("conversion changes only simple assignments and single output statements", () => {
  const text = '  x ← 1 // comment\nOUTPUT "x ← 3"\nOUTPUT x, y\n// OUTPUT x';
  const result = smartConvert(text, "cambridge", "ocr");
  assert.deepEqual(result, {
    changes: 2,
    text: '  x = 1 // comment\nprint("x ← 3")\nOUTPUT x, y\n// OUTPUT x',
  });
  assert.equal(smartConvert(result.text, "ocr", "cambridge").text, text);
  assert.equal(smartConvert("SET x TO 0", "structured", "ib").text, "x = 0");
});
