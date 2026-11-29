const keywords = new Set(`AND APPEND ARRAY ASC BOOLEAN BYREF BYVAL CALL CASE OF CHAR CHR
CLASS CLOSEFILE CONSTANT DATE DECLARE DIV ELSE ENDCASE ENDCLASS ENDFUNCTION ENDIF
ENDPROCEDURE ENDTYPE ENDWHILE EOF FALSE FOR TO STEP FUNCTION GETRECORD IF INHERITS IMPORT
INPUT INT INTEGER IS_NUM LCASE LEFT LENGTH MID MOD NEXT NEW NOT NUM_TO_STR OPENFILE OR
OTHERWISE OUTPUT PRINT PROCEDURE PRIVATE PUBLIC PUTRECORD RAND READ READFILE REAL REPEAT
RETURN RETURNS RIGHT SEEK STRING STR_TO_NUM SUPER THEN TRUE TYPE UCASE UNTIL WHILE WRITE
WRITEFILE`.split(/\s+/));
const declarations = new Set(["PROCEDURE", "FUNCTION", "TYPE", "CLASS", "NEW", "INHERITS"]);
const overrideRoles = new Set(["keyword", "callable", "member", "plain"]);
export const palette = {
  plain: "#262626", keyword: "#a83596", callable: "#7646ab", string: "#be2923",
  comment: "#646875", number: "#304dbc", member: "#007299",
};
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

function tokenize(source, assisted) {
  const expression = new RegExp(assisted ? flexible : cambridge);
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
      if (!assisted && number[0] === "." && /[\w.)\]]/.test(source[offset - 1] ?? "")) {
        tokens.push({ text: ".", kind: "other", offset, upper: "" });
        tokens.push({ text: number.slice(1), kind, offset: offset + 1, upper: "" });
        continue;
      }
    }
    tokens.push({ text, kind, offset, upper: kind === "word" ? text.toUpperCase() : "" });
  }
  return tokens;
}

export function format(source, classes = null) {
  const tokens = tokenize(source, classes !== null);
  const known = new Set();
  let preceding;
  for (const token of tokens) {
    if (token.kind === "space") continue;
    if (token.kind === "word" && declarations.has(preceding?.upper)) {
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
      else if (keywords.has(upper)) role = "keyword";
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
    } else if (!classes && kind === "other" && !/[<>+*=\/()[\]{},:.&←-]/u.test(text)) {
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

function htmlEscape(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function toHtml(runs) {
  const content = runs.map(({ text, role }) => {
    const weight = role === "keyword" || role === "callable" ? ";font-weight:bold" : "";
    return `<span style="color:${palette[role]}${weight}">${htmlEscape(text)}</span>`;
  }).join("");
  return `<pre style="font:12pt Menlo,Consolas,monospace;white-space:pre;tab-size:4">${content}</pre>`;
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

const rtfColours = Object.values(palette).map(hex => {
  return ["red", "green", "blue"].map((name, i) => {
    const start = 1 + i * 2;
    return `\\${name}${parseInt(hex.slice(start, start + 2), 16)}`;
  }).join("") + ";";
}).join("");
const rtfStyles = Object.fromEntries(Object.keys(palette).map((role, index) => [
  role, `\\cf${index + 1}\\b${role === "keyword" || role === "callable" ? "" : "0"} `,
]));

export function toRtf(runs) {
  const content = runs.map(({ text, role }) => rtfStyles[role] + rtfEscape(text)).join("");
  return `{\\rtf1\\ansi\\deff0\\uc1{\\fonttbl{\\f0\\fmodern Menlo;}}{\\colortbl;${rtfColours}}\\f0\\fs24 ${content}}\n`;
}
