import assert from "node:assert/strict";
import test from "node:test";
import { example, format, sliceRuns, toHtml, toRtf } from "../ui/format.js";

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

test("custom rules apply styles only to matched identifiers, with local strings and comments", () => {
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

test("handles a long unfinished block comment with custom rules without rescanning it", () => {
  const source = "set a = 1\n" + "/* keep typing\n".repeat(6000);
  const result = format(source, { set: "keyword" });
  assert.equal(result.runs.at(-1).role, "comment");
  assert.equal(result.runs.map(run => run.text).join(""), source);
});

test("OCR and AQA apply their own keywords, comments and declaration names", () => {
  const ocr = "elseif answer != 'no' then\n    print(answer)\nendif";
  const aqa = "# Class sample\nSUBROUTINE Draw()\n    OUTPUT '✓'\nENDSUBROUTINE";
  for (const [text, dialect] of [[ocr, "ocr"], [aqa, "aqa"]]) {
    const result = format(text, null, dialect);
    assert.equal(result.runs.map(run => run.text).join(""), text);
    assert.equal(result.warnings, 0);
    assert(result.runs.some(run => run.role === "string"));
  }
  assert(format(ocr, null, "ocr").runs.some(run => run.text === "elseif" && run.role === "keyword"));
  assert(format(aqa, null, "aqa").runs.some(run => run.text === "Draw" && run.role === "callable"));
  assert(format(aqa, null, "aqa").runs.some(run => run.text === "# Class sample" && run.role === "comment"));
  assert(!format("elseif", null, "cambridge").runs.some(run => run.role === "keyword"));
});

test("HTML survives whitespace collapsing in document editors", () => {
  const source = '  OUTPUT "<&😀 two words"\r\n\tOUTPUT "x"\n\n  RETURN';
  const { runs } = format(source);
  const html = toHtml(runs);
  assert.equal(runs.map(run => run.text).join(""), source);
  assert.match(html, /&nbsp;&nbsp;<\/span><span[^>]*>OUTPUT/);
  assert.match(html, /<br>&nbsp;&nbsp;&nbsp;&nbsp;<\/span>/);
  assert.match(html, /<br><br>&nbsp;&nbsp;/);
  assert.match(html, /&lt;&amp;😀/);
  assert.match(html, /😀 two words/);
  assert.match(html, /color:#a83596;font-weight:bold/);
  assert(!html.includes("<pre"));
});

test("selected output keeps its original classification and print uses grayscale", () => {
  const { runs } = format('OUTPUT "α ← 😀"');
  const selected = sliceRuns(runs, 2, 15);
  assert.equal(selected.map(run => run.text).join(""), 'TPUT "α ← 😀"');
  assert.equal(selected[0].role, "keyword");
  assert.match(toHtml(selected, "print"), /color:#000000;font-weight:bold/);
  assert.match(toRtf(selected, "print"), /\\red34\\green34\\blue34/);
});

test("course conventions classify identifiers without touching quoted text", () => {
  for (const [dialect, keyword] of [["ib", "loop"], ["apcsp", "DISPLAY"], ["structured", "SET"]]) {
    const source = `${keyword} "${keyword}" // ${keyword}`;
    const { runs } = format(source, null, dialect);
    assert.equal(runs[0].role, "keyword");
    assert.equal(runs.find(run => run.role === "string").text, `"${keyword}"`);
    assert.equal(runs.at(-1).role, "comment");
    assert.equal(runs.map(run => run.text).join(""), source);
    assert.equal(format(keyword, null, "general").runs[0].role, "plain");
  }
});

test("themed exports share colours, font, emphasis, spacing and tab width", () => {
  const { runs } = format('OUTPUT "hello"\n\t// note\nOUTPUT next');
  const theme = {
    colours: { keyword: "#123456" },
    background: "#020304",
    font: "Consolas",
    size: 20,
    tab: 2,
    bold: false,
    italic: true,
    spacing: 1.5,
    includeBackground: true,
  };

  const html = toHtml(runs, theme);
  assert(html.includes("font-family:'Consolas'"));
  assert(html.includes("font-size:15pt"));
  assert(html.includes("line-height:1.5"));
  assert(html.includes("background-color:#020304"));
  assert(html.includes("color:#123456"));
  assert(html.includes("<br>&nbsp;&nbsp;</span>"));
  assert(html.includes("font-style:italic"));
  assert(!html.includes("font-weight:bold"));

  const rtf = toRtf(runs, theme);
  assert(rtf.includes("\\fmodern Consolas;"));
  assert(rtf.includes("\\fs30\\sl-450"));
  assert(rtf.includes("\\deftab360"));
  assert(rtf.includes("\\red18\\green52\\blue86;"));
  assert(rtf.includes("\\red2\\green3\\blue4;"));
  assert(rtf.includes("\\highlight8"));
  assert(rtf.includes("\\b0\\i // note"));
  assert(rtf.includes("\\b0\\i0 OUTPUT"));

  theme.includeBackground = false;
  assert(!toHtml(runs, theme).includes("background-color"));
  assert(!toRtf(runs, theme).includes("\\highlight"));
});

test("saved appearance fields cannot insert markup into an export", () => {
  const { runs } = format("OUTPUT 23");
  const theme = {
    font: 'Menlo;}\\field{fake',
    background: '"><script>fake</script>',
    colours: { keyword: 'red;" onclick="fake()' },
    size: 1e99,
    spacing: '1px"><script>fake</script>',
  };
  const html = toHtml(runs, theme);
  const rtf = toRtf(runs, theme);
  assert(!html.includes("fake"));
  assert(!rtf.includes("fake"));
  assert(html.includes("font-size:10.5pt"));
  assert(rtf.includes("\\fmodern Menlo;"));
});

test("forward references respect declaration boundaries, comments and quoted names", () => {
  const text = 'Draw\nFUNCTION Draw(x)\n// FUNCTION Hide\rHide\n"FUNCTION Skip"\nSkip';
  const { runs } = format(text);
  assert.equal(runs.map(run => run.text).join(""), text);
  const names = runs.filter(run => run.role === "callable").map(run => run.text);
  assert.deepEqual(names, ["Draw", "Draw"]);
});

test("long lines of unfinished smart quotes preserve the next line", () => {
  const text = "“".repeat(30000) + "\nOUTPUT “done”";
  const { runs, warnings } = format(text);
  assert.equal(warnings, 30000);
  assert.equal(runs.at(-1).role, "string");
  assert.equal(runs.at(-1).text, "“done”");
  assert.equal(runs.map(run => run.text).join(""), text);
});
