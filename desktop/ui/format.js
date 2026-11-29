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
const cambridge = /(?<comment>\/\/[^\n]*)|(?<string>“[^”\n]*”|"(?:[^"\\\n]|\\.)*")|(?<number>\d+\.\d*|(?<![\w.)\]])\.\d+|\d+)|(?<word>[A-Za-z][\w]*\b)|(?<space>\s+)|(?<other>[\s\S])/gu;
const flexible = /(?<comment>\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|(?<string>“[^”\n]*”|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(?<number>\d+(?:\.\d+)?)|(?<word>[_\p{L}][_\p{L}\p{M}\p{N}]*)|(?<space>\s+)|(?<other>[\s\S])/gu;
export const example = `// Sum the values from 1 to 10
FUNCTION SumUpTo(limit : INTEGER) RETURNS INTEGER
    total ← 0

    FOR number ← 1 TO limit
        total ← total + number
    NEXT number

    RETURN total
ENDFUNCTION

OUTPUT "Total: ", SumUpTo(10)`;

export function format(source, classes = null) {
  const tokens = Array.from(source.matchAll(classes ? flexible : cambridge), match => ({
    text: match[0],
    kind: Object.keys(match.groups).find(key => match.groups[key] !== undefined),
    offset: match.index,
  }));
  const next = new Array(tokens.length);
  let following;
  for (let i = tokens.length - 1; i >= 0; i--) {
    next[i] = following;
    if (tokens[i].kind !== "space") following = tokens[i];
  }
  const known = new Set();
  tokens.forEach((token, i) => {
    if (declarations.has(token.text.toUpperCase()) && next[i]?.kind === "word") {
      known.add(next[i].text.toLowerCase());
    }
  });
  let previous;
  let warnings = 0;
  let firstWarning;
  const runs = [];
  tokens.forEach((token, i) => {
    const { text, kind, offset } = token;
    let role = "plain";
    const upper = text.toUpperCase();
    if (kind === "comment" || kind === "string") {
      role = kind;
    } else if (kind === "word") {
      const override = classes && Object.hasOwn(classes, text) && classes[text];
      if (overrideRoles.has(override)) role = override;
      else if (keywords.has(upper)) role = "keyword";
      else if (previous?.text === ".") role = "member";
      else if (previous?.text.toUpperCase() !== "IMPORT" &&
        (previous?.text.toUpperCase() === "CALL" || known.has(text.toLowerCase()) ||
          next[i]?.text === "(")) role = "callable";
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
  });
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

function rtfEscape(text) {
  let output = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const character = text[i];
    if (character === "\r" && text[i + 1] === "\n") continue;
    if (character === "\n" || character === "\r") output += "\\line\n";
    else if (character === "\t") output += "\\tab ";
    else if ("\\{}".includes(character)) output += "\\" + character;
    else if (code >= 127) output += `\\u${code >= 32768 ? code - 65536 : code}?`;
    else if (code >= 32) output += character;
  }
  return output;
}

export function toRtf(runs) {
  const colours = Object.values(palette).map(hex => {
    const rgb = [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)];
    return ["red", "green", "blue"].map((name, i) => `\\${name}${parseInt(rgb[i], 16)}`).join("") + ";";
  }).join("");
  const roles = Object.keys(palette);
  const content = runs.map(({ text, role }) => {
    const bold = role === "keyword" || role === "callable";
    return `\\cf${roles.indexOf(role) + 1}\\b${bold ? "" : "0"} ${rtfEscape(text)}`;
  }).join("");
  return `{\\rtf1\\ansi\\deff0\\uc1{\\fonttbl{\\f0\\fmodern Menlo;}}{\\colortbl;${colours}}\\f0\\fs24 ${content}}\n`;
}
