import assert from "node:assert/strict";
import test from "node:test";
import { documentOutput, zipFiles } from "../ui/documents.js";
import { presets } from "../ui/themes.js";

const runs = [
  { text: "OUTPUT", role: "keyword" },
  { text: '\t"<α & 😀>"\n', role: "string" },
  { text: "// comment", role: "comment" },
];
const theme = { ...presets[1], italic: true, styles: { keyword: { underline: true } } };

test("a Markdown sample cannot close its own code fence", () => {
  const text = "one\n" + "\x60".repeat(4) + "\n# two\n";
  const fence = "\x60".repeat(5);
  assert.equal(documentOutput("md", [{ text }]), fence + "text\n" + text + fence + "\n");
});

test("LaTeX keeps styles but escapes commands, comments and caret notation", () => {
  const unsafe = [{ role: "keyword", text: "\\end{document}% ^^5cinput\n\tα" }];
  const tex = documentOutput("tex", unsafe, theme);
  assert.equal(tex.match(/\\end\{document\}/g).length, 1);
  assert.doesNotMatch(tex, /\^\^/);
  assert.match(tex, /\\char92\\relax/);
  assert.match(tex, /\\bfseries/);
  assert.match(tex, /\\underline/);
  assert.ok(tex.includes(theme.colours.keyword.slice(1)));
  assert.ok(tex.includes("α"));
});

test("DOCX and LaTeX honour Unicode tab stops and CRLF across style changes", async () => {
  const mixed = [
    { role: "plain", text: "a\r" },
    { role: "string", text: "\n😀" },
    { role: "plain", text: "\tb" },
  ];
  const style = { ...theme, tab: 4 };
  const xml = await documentOutput("docx", mixed, style).text();
  assert.equal(xml.match(/<w:p>/g).length, 2);
  assert.match(xml, />   b<\/w:t>/);
  const tex = documentOutput("tex", mixed, style);
  assert.equal(tex.match(/\\par\\strut/g).length, 1);
  assert.ok(tex.includes("\\ ".repeat(3) + "b"));
});

test("DOCX packages editable styled text and escapes XML", async () => {
  const file = documentOutput("docx", runs, theme);
  assert.match(file.type, /wordprocessingml/);
  const bytes = Buffer.from(await file.arrayBuffer());
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  assert.equal(bytes.readUInt16LE(end + 10), 3);
  let index = bytes.readUInt32LE(end + 16);
  const files = new Map();
  for (let i = 0; i < 3; i++) {
    assert.equal(bytes.readUInt32LE(index), 0x02014b50);
    const length = bytes.readUInt16LE(index + 28);
    const name = bytes.toString("utf8", index + 46, index + 46 + length);
    const start = bytes.readUInt32LE(index + 42) + 30 + length;
    const size = bytes.readUInt32LE(index + 24);
    files.set(name, bytes.toString("utf8", start, start + size));
    index += 46 + length;
  }
  assert.equal(index, end);
  assert.match(files.get("_rels/.rels"), /word\/document.xml/);
  assert.match(files.get("[Content_Types].xml"), /document.main\+xml/);
  const xml = files.get("word/document.xml");
  assert.match(xml, /  &quot;&lt;α &amp; 😀&gt;&quot;/);
  assert.match(xml, /<w:b\/>/);
  assert.match(xml, /<w:i\/>/);
  assert.match(xml, /<w:u w:val="single"\/>/);
  assert.ok(xml.includes(theme.colours.keyword.slice(1)));
});

test("image archives validate names and encode the standard CRC-32 check value", async () => {
  const item = { name: "part1.png", data: "123456789" };
  const file = zipFiles([item]);
  assert.equal(file.type, "application/zip");
  assert.equal(Buffer.from(await file.arrayBuffer()).readUInt32LE(14), 0xcbf43926);
  assert.throws(() => zipFiles([item, item]), /duplicate/);
  assert.throws(() => zipFiles([{ ...item, name: "../unsafe.png" }]), /Invalid/);
});
