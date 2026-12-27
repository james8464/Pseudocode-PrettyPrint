import { normalizeTheme, roleStyle } from "./themes.js";

// png files are already compressed, so both archive writers can use ZIP's store method
const archiveCrcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

function archiveCrc(bytes) {
  let sum = 0xffffffff;
  for (const byte of bytes) {
    sum = archiveCrcTable[(sum ^ byte) & 255] ^ (sum >>> 8);
  }
  return ~sum;
}

export function zipFiles(entries, mime = "application/zip") {
  const encoder = new TextEncoder();
  const files = [];
  const directory = [];
  const names = new Set();
  let offset = 0;
  let directorySize = 0;

  for (const entry of entries) {
    const { name, data } = entry;
    if (
      typeof name !== "string" ||
      /[\\:\x00-\x1f]/.test(name) ||
      name.split("/").some((part) => !part || part === "." || part === "..") ||
      names.has(name)
    ) {
      throw new Error("Invalid or duplicate archive filename.");
    }
    names.add(name);
    const path = encoder.encode(name);
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    if (!(bytes instanceof Uint8Array)) {
      throw new Error("Expected text or bytes for the archive.");
    }

    // keep the offsets within classic zip limits, with room for the directory
    directorySize += 46 + path.length;
    const next = offset + 30 + path.length + bytes.length;
    if (path.length >= 65535 || names.size >= 65535 || next + directorySize >= 0xffffffff) {
      throw new Error("Archive too large. Export fewer lines.");
    }

    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(6, 0x800, true); // utf-8 filenames
    header.setUint16(12, 33, true); // first valid DOS date
    header.setUint32(14, archiveCrc(bytes), true);
    header.setUint32(18, bytes.length, true);
    header.setUint32(22, bytes.length, true);
    header.setUint16(26, path.length, true);
    files.push(header, path, bytes);

    const record = new DataView(new ArrayBuffer(46));
    record.setUint32(0, 0x02014b50, true);
    record.setUint16(4, 20, true);
    new Uint8Array(record.buffer, 6, 26).set(new Uint8Array(header.buffer, 4));
    record.setUint32(42, offset, true);
    directory.push(record, path);
    offset = next;
  }

  const footer = new DataView(new ArrayBuffer(22));
  footer.setUint32(0, 0x06054b50, true);
  footer.setUint16(8, names.size, true);
  footer.setUint16(10, names.size, true);
  footer.setUint32(12, directorySize, true);
  footer.setUint32(16, offset, true);
  return new Blob([...files, ...directory, footer], { type: mime });
}

function markdownDocument(runs) {
  const code = runs.map((run) => run.text).join("");
  // a fence must outlast even a line of backticks in a string literal
  let width = 3;
  for (const match of code.matchAll(/`+/g)) {
    width = Math.max(width, match[0].length + 1);
  }
  const fence = "`".repeat(width);
  const newline = code.endsWith("\n") ? "" : "\n";
  return fence + "text\n" + code + newline + fence + "\n";
}

function* documentFragments(runs, theme) {
  let column = 0;
  let afterReturn = false;

  function advance(text) {
    column += text.length;
    // a surrogate pair counts as one column, just as in the html writer
    if (/[\ud800-\udbff]/.test(text)) {
      for (const _ of text.matchAll(/[\ud800-\udbff][\udc00-\udfff]/g)) {
        column--;
      }
    }
    return text;
  }

  for (const run of runs) {
    if (!run.text) {
      continue;
    }
    const role = Object.hasOwn(theme.colours, run.role) ? run.role : "plain";
    // a style change can fall between the two halves of a windows newline
    let text = afterReturn && run.text.startsWith("\n") ? run.text.slice(1) : run.text;
    afterReturn = run.text.endsWith("\r");
    if (!/[\r\n\t]/.test(text)) {
      yield { role, text: advance(text) };
      continue;
    }
    text = text.replace(/\r\n?|\n|\t|[^\r\n\t]+/g, (part) => {
      if (part === "\t") {
        const spaces = theme.tab - (column % theme.tab);
        column += spaces;
        return " ".repeat(spaces);
      }
      if (part.startsWith("\n") || part.startsWith("\r")) {
        column = 0;
        return "\n";
      }
      return advance(part);
    });
    yield { role, text };
  }
}

function wordEscape(text) {
  return text
    .replace(/[^\x09\x0a\x0d\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "\ufffd")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function wordDocument(runs, theme) {
  const relationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const types =
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
  const links =
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    `<Relationship Id="rId1" Type="${relationships}/officeDocument" Target="word/document.xml"/></Relationships>`;
  const size = Math.round(theme.size * 1.5);
  const height = Math.round(theme.size * theme.spacing * 15);
  const shade = theme.includeBackground
    ? `<w:shd w:val="clear" w:fill="${theme.background.slice(1)}"/>`
    : "";
  const paragraph = `<w:p><w:pPr>${shade}<w:spacing w:before="0" w:after="0" w:line="${height}" w:lineRule="exact"/></w:pPr>`;
  const font = wordEscape(theme.font);
  const styles = new Map();
  for (const [role, colour] of Object.entries(theme.colours)) {
    const { bold, italic, underline } = roleStyle(theme, role);
    const properties = [
      `<w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>`,
      bold ? "<w:b/>" : "",
      italic ? "<w:i/>" : "",
      `<w:color w:val="${colour.slice(1)}"/><w:sz w:val="${size}"/>`,
      underline ? '<w:u w:val="single"/>' : "",
    ];
    styles.set(role, "<w:r><w:rPr>" + properties.join("") + '</w:rPr><w:t xml:space="preserve">');
  }

  const parts = [
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
    paragraph,
  ];
  let length = 0;
  for (const { role, text } of documentFragments(runs, theme)) {
    const lines = text.split("\n");
    for (let index = 0; index < lines.length; index++) {
      if (index) {
        parts.push("</w:p>", paragraph);
        length += paragraph.length + 6;
      }
      if (lines[index]) {
        const run = styles.get(role) + wordEscape(lines[index]) + "</w:t></w:r>";
        parts.push(run);
        length += run.length;
      }
      if (length > 64_000_000) {
        throw new Error("Too much formatting for Word. Try a smaller document or plain text.");
      }
    }
  }
  parts.push("</w:p></w:body></w:document>");
  return zipFiles(
    [
      { name: "[Content_Types].xml", data: types },
      { name: "_rels/.rels", data: links },
      { name: "word/document.xml", data: parts.join("") },
    ],
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
}

function texDocument(runs, theme) {
  const size = theme.size * 0.75;
  const height = size * theme.spacing;
  const parts = [
    "% Compile with LuaLaTeX or XeLaTeX",
    "\\documentclass{article}",
    "\\usepackage{fontspec,xcolor}",
    "\\usepackage[margin=20mm]{geometry}",
    "\\pagestyle{empty}",
    "\\setlength{\\parindent}{0pt}",
    "\\begin{document}",
    "\\ttfamily\\raggedright",
    "\\fontsize{" + size + "pt}{" + height + "pt}\\selectfont",
    theme.includeBackground ? "\\pagecolor[HTML]{" + theme.background.slice(1) + "}" : "",
    "\\strut{}",
  ];
  const commands = new Map();
  for (const [role, colour] of Object.entries(theme.colours)) {
    const { bold, italic, underline } = roleStyle(theme, role);
    const prefix =
      "{\\color[HTML]{" +
      colour.slice(1) +
      "}" +
      (bold ? "\\bfseries " : "") +
      (italic ? "\\itshape " : "");
    commands.set(role, { prefix, underline });
  }
  for (const { role, text } of documentFragments(runs, theme)) {
    const { prefix, underline } = commands.get(role);
    const lines = text.split("\n");
    for (let index = 0; index < lines.length; index++) {
      if (index) {
        parts.push("\\par\\strut{}");
      }
      if (!lines[index]) {
        continue;
      }
      // encode tex control characters individually, including the ^^ escape
      const safe = lines[index].replace(/[\\{}$&#%_^~ \x00-\x1f\x7f]/g, (character) => {
        if (character === " ") {
          return "\\ ";
        }
        return "\\char" + character.charCodeAt(0) + "\\relax{}";
      });
      const body = underline ? "\\underline{" + safe + "}" : safe;
      parts.push(prefix + body + "}");
    }
  }
  parts.push("\\end{document}");
  return parts.join("%\n") + "\n";
}

export function documentOutput(kind, runs, theme) {
  if (kind === "md") {
    return markdownDocument(runs);
  }
  if (kind === "tex") {
    return texDocument(runs, normalizeTheme(theme));
  }
  if (kind === "docx") {
    return wordDocument(runs, normalizeTheme(theme));
  }
  throw new Error("Unsupported document format.");
}

export function printDocument(runs, theme, marginMm = 15) {
  if (typeof window.print !== "function") {
    throw new Error("Open PrettyPrint in a browser to print or save a PDF.");
  }
  const margin = Number(marginMm);
  if (!Number.isFinite(margin) || margin < 0 || margin > 50) {
    throw new Error("Choose a margin between 0 and 50 mm.");
  }
  const style = normalizeTheme(theme);
  const page = document.createElement("article");
  page.id = "print-document";
  page.style.fontFamily = '"' + style.font + '", Menlo, Consolas, monospace';
  page.style.fontSize = style.size + "px";
  page.style.lineHeight = String(style.spacing);
  page.style.tabSize = String(style.tab);
  page.style.backgroundColor = style.includeBackground ? style.background : "white";

  // print all the original runs, not just what's visible in the editor
  for (const { role, text } of runs) {
    const span = document.createElement("span");
    const { bold, italic, underline } = roleStyle(style, role);
    span.style.color = style.colours[role];
    if (bold) span.style.fontWeight = "bold";
    if (italic) span.style.fontStyle = "italic";
    if (underline) span.style.textDecoration = "underline";
    span.textContent = text;
    page.append(span);
  }

  // webkit can return from print before the user dismisses the sheet
  const sheet = document.querySelector('link[rel="stylesheet"],style')?.sheet;
  if (!sheet) {
    throw new Error("The print stylesheet is unavailable.");
  }
  document.getElementById(page.id)?.remove();
  document.body.append(page);
  const ruleIndex = sheet.insertRule("@page { margin: " + margin + "mm; }", sheet.cssRules.length);
  const rule = sheet.cssRules[ruleIndex];
  function cleanup() {
    page.remove();
    const index = Array.from(sheet.cssRules).indexOf(rule);
    if (index >= 0) sheet.deleteRule(index);
    window.removeEventListener("afterprint", cleanup);
  }
  window.addEventListener("afterprint", cleanup);
  try {
    window.print();
  } catch (error) {
    cleanup();
    throw error;
  }
}
