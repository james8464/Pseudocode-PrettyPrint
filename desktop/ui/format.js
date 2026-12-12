import { dialects, isDialect, roles } from "./dialects.js";

const overrideRoles = new Set(roles);
export const palette = {
  plain: "#262626", keyword: "#a83596", callable: "#7646ab", string: "#be2923",
  comment: "#646875", number: "#304dbc", member: "#007299",
};
const printPalette = {
  plain: "#000000", keyword: "#000000", callable: "#000000", string: "#222222",
  comment: "#444444", number: "#222222", member: "#222222",
};

export function sliceRuns(runs, start, end) {
  const selected = [];
  let offset = 0;
  for (const { text, role } of runs) {
    if (offset >= end) return selected;
    const next = offset + text.length;
    if (next > start) {
      selected.push({ text: text.slice(Math.max(0, start - offset), end - offset), role });
    }
    offset = next;
  }
  return selected;
}

const cambridge = /(?<comment>\/\/[^\n]*)|(?<string>“[^”\n]*”|"(?:[^"\\\n]|\\.)*")|(?<number>\d+\.\d*|\.\d+|\d+)|(?<word>[A-Za-z][\w]*\b)|(?<space>\s+)|(?<other>[\s\S])/gu;
const flexible = /(?<comment>\/\/[^\n]*|#[^\n]*)|(?<block>\/\*)|(?<string>“[^”\n]*”|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(?<number>\d+(?:\.\d+)?)|(?<word>[_\p{L}][_\p{L}\p{M}\p{N}]*)|(?<space>\s+)|(?<other>[\s\S])/gu;
export const example = `// Sum the values from 1 to 10
FUNCTION SumUpTo(limit : INTEGER) RETURNS INTEGER
    total ← 0

    FOR number ← 1 TO limit
        total ← total + number
    NEXT number

    RETURN total
ENDFUNCTION

OUTPUT "Total: ", SumUpTo(10)`;

function tokenize(source, useFlexibleSyntax) {
  const expression = new RegExp(useFlexibleSyntax ? flexible : cambridge);
  const tokens = [];
  for (let match; (match = expression.exec(source)) !== null;) {
    const { comment, block, string, number, word, space } = match.groups;
    const offset = match.index;
    let text = match[0];
    let kind = "other";
    if (block !== undefined) {
      const end = source.indexOf("*/", expression.lastIndex);
      expression.lastIndex = end === -1 ? source.length : end + 2;
      text = source.slice(offset, expression.lastIndex);
      kind = "comment";
    } else if (comment !== undefined) kind = "comment";
    else if (string !== undefined) kind = "string";
    else if (word !== undefined) kind = "word";
    else if (space !== undefined) kind = "space";
    else if (number !== undefined) {
      kind = "number";
      if (!useFlexibleSyntax && number[0] === "." && /[\w.)\]]/.test(source[offset - 1] ?? "")) {
        tokens.push({ text: ".", kind: "other", offset, upper: "" });
        tokens.push({ text: number.slice(1), kind, offset: offset + 1, upper: "" });
        continue;
      }
    }
    tokens.push({ text, kind, offset, upper: kind === "word" ? text.toUpperCase() : "" });
  }
  return tokens;
}

export function format(source, classes = null, dialect = "cambridge") {
  const preset = isDialect(dialect) ? dialects[dialect] : dialects.cambridge;
  const useFlexibleSyntax = classes !== null || dialect !== "cambridge";
  const tokens = tokenize(source, useFlexibleSyntax);
  const known = new Set();
  let preceding;
  for (const token of tokens) {
    if (token.kind === "space") continue;
    if (token.kind === "word" && preset.declarations.has(preceding?.upper)) {
      known.add(token.upper);
    }
    preceding = token;
  }
  let previous;
  let warnings = 0;
  let firstWarning;
  const runs = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const { text, kind, offset, upper } = token;
    let role = "plain";
    if (kind === "comment" || kind === "string") {
      role = kind;
    } else if (kind === "word") {
      const override = classes && Object.hasOwn(classes, text) && classes[text];
      if (overrideRoles.has(override)) role = override;
      else if (preset.keywords.has(upper)) role = "keyword";
      else if (previous?.text === ".") role = "member";
      else if (previous?.upper !== "IMPORT") {
        if (previous?.upper === "CALL" || known.has(upper)) role = "callable";
        else {
          let next = i + 1;
          while (tokens[next]?.kind === "space") next++;
          if (tokens[next]?.text === "(") role = "callable";
        }
      }
    } else if (kind === "number") {
      role = "number";
    } else if (!useFlexibleSyntax && kind === "other" && !/[<>+*=\/()[\]{},:.&←-]/u.test(text)) {
      warnings++;
      if (!firstWarning) {
        const line = source.slice(0, offset).split(/\r\n?|\n/).length;
        firstWarning = text === '"' || text === "“"
          ? `Unclosed string on line ${line}`
          : `Unrecognised character on line ${line}`;
      }
    }
    if (kind !== "space") previous = token;
    else if (/[\r\n]/u.test(text) || previous?.text === ".") previous = undefined;

    const last = runs.at(-1);
    if (last?.role === role) last.text += text;
    else runs.push({ text, role });
  }
  return { runs, warnings, firstWarning };
}

const htmlEntities = new Map([
  ["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"],
]);

export function toHtml(runs, outputPalette) {
  const colours = outputPalette === "print" ? printPalette : palette;
  const content = [];
  let column = 0;
  let atIndent = true;
  let pendingCarriageReturn = false;

  for (let index = 0; index < runs.length; index++) {
    const { text, role } = runs[index];
    const weight = role === "keyword" || role === "callable" ? ";font-weight:bold" : "";
    let fragment = "";
    let offset = 0;
    for (const character of text) {
      offset += character.length;
      // office editors can drop white-space styles, so keep spacing in the markup
      if (character === "\n" && pendingCarriageReturn) {
        pendingCarriageReturn = false;
        continue;
      }

      pendingCarriageReturn = character === "\r";
      if (pendingCarriageReturn || character === "\n") {
        fragment += "<br>";
        column = 0;
        atIndent = true;
      } else if (character === "\t") {
        const spaces = 4 - column % 4;
        fragment += "&nbsp;".repeat(spaces);
        column += spaces;
      } else if (character === " ") {
        // keep a wrap point between words and preserve indentation and trailing spaces
        const next = text[offset] ?? runs[index + 1]?.text[0];
        fragment += !atIndent && next && !/[ \t\r\n]/.test(next) ? " " : "&nbsp;";
        column++;
      } else {
        fragment += htmlEntities.get(character) ?? character;
        column++;
        atIndent = false;
      }
    }
    content.push(`<span style="color:${colours[role]}${weight}">${fragment}</span>`);
  }

  const font = "Menlo,Consolas,'Courier New',monospace";
  return `<div style="font-family:${font};font-size:12pt">${content.join("")}</div>`;
}

const rtfSpecial = /\r\n|[\\{}\x00-\x1f\x7f-\uffff]/g;

function rtfEscape(text) {
  return text.replace(rtfSpecial, character => {
    if (character === "\r\n" || character === "\n" || character === "\r") return "\\line\n";
    if (character === "\t") return "\\tab ";
    if ("\\{}".includes(character)) return "\\" + character;
    const code = character.charCodeAt(0);
    return code >= 127 ? `\\u${code >= 32768 ? code - 65536 : code}?` : "";
  });
}

function rtfColourTable(colours) {
  return Object.values(colours).map(hex => {
    return ["red", "green", "blue"].map((name, i) => {
      const start = 1 + i * 2;
      return `\\${name}${parseInt(hex.slice(start, start + 2), 16)}`;
    }).join("") + ";";
  }).join("");
}
const rtfColours = rtfColourTable(palette);
const printRtfColours = rtfColourTable(printPalette);
const rtfStyles = Object.fromEntries(Object.keys(palette).map((role, index) => [
  role, `\\cf${index + 1}\\b${role === "keyword" || role === "callable" ? "" : "0"} `,
]));

export function toRtf(runs, outputPalette) {
  const colours = outputPalette === "print" ? printRtfColours : rtfColours;
  const content = runs.map(({ text, role }) => rtfStyles[role] + rtfEscape(text)).join("");
  return `{\\rtf1\\ansi\\deff0\\uc1{\\fonttbl{\\f0\\fmodern Menlo;}}{\\colortbl;${colours}}\\f0\\fs24 ${content}}\n`;
}
