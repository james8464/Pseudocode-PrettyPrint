import { dialects, isDialect, roles } from "./dialects.js";
import { normalizeTheme, presets } from "./themes.js";

const overrideRoles = new Set(roles);
export const palette = presets[0].colours;

function exportTheme(choice) {
  if (choice && typeof choice === "object") {
    return normalizeTheme(choice);
  }

  // older callers requested a 12pt document by palette name
  const preset = presets.find((item) => item.id === choice) ?? presets[0];
  return { ...preset, size: 16 };
}

export function sliceRuns(runs, start, end) {
  const selected = [];
  let offset = 0;
  for (const { text, role } of runs) {
    if (offset >= end) {
      return selected;
    }
    const next = offset + text.length;
    if (next > start) {
      const from = Math.max(0, start - offset);
      selected.push({ text: text.slice(from, end - offset), role });
    }
    offset = next;
  }
  return selected;
}

// both patterns use the same capture order so the scanner can stream either dialect
const cambridge =
  /(\/\/[^\r\n]*)|("(?:[^"\\\r\n]|\\.)*")|(\d+\.\d*|\.\d+|\d+)|([A-Za-z]\w*\b)|(\s+)|[\s\S]/gu;
const flexible =
  /(\/\/[^\r\n]*|#[^\r\n]*)|("(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*')|(\d+(?:\.\d+)?)|([_\p{L}][_\p{L}\p{M}\p{N}]*)|(\s+)|\/\*|[\s\S]/gu;

export const example = `// Sum the values from 1 to 10
FUNCTION SumUpTo(limit : INTEGER) RETURNS INTEGER
    total ← 0

    FOR number ← 1 TO limit
        total ← total + number
    NEXT number

    RETURN total
ENDFUNCTION

OUTPUT "Total: ", SumUpTo(10)`;

function* tokenize(source, useFlexibleSyntax) {
  const expression = new RegExp(useFlexibleSyntax ? flexible : cambridge);
  const quoteBoundary = /[”\r\n]/g;
  let unmatchedUntil = 0;
  let match;

  while ((match = expression.exec(source)) !== null) {
    const [, comment, string, number, word, space] = match;
    const offset = match.index;
    let kind = "other";
    let text = match[0];

    if (comment) {
      kind = "comment";
    } else if (string) {
      kind = "string";
    } else if (word) {
      kind = "word";
    } else if (space) {
      kind = "space";
    } else if (number) {
      kind = "number";
      // a dot after an identifier or bracket is a member separator, not a decimal
      if (
        !useFlexibleSyntax &&
        number.startsWith(".") &&
        /[\w.)\]]/.test(source[offset - 1] ?? "")
      ) {
        yield { text: ".", kind: "other", offset };
        text = number.slice(1);
      }
    } else if (text === "/*") {
      const end = source.indexOf("*/", expression.lastIndex);
      expression.lastIndex = end === -1 ? source.length : end + 2;
      text = source.slice(offset, expression.lastIndex);
      kind = "comment";
    } else if (text === "“" && offset >= unmatchedUntil) {
      // a row of opening quotes only needs one search to the end of the line
      quoteBoundary.lastIndex = expression.lastIndex;
      const boundary = quoteBoundary.exec(source);
      if (boundary?.[0] === "”") {
        kind = "string";
        expression.lastIndex = quoteBoundary.lastIndex;
        text = source.slice(offset, expression.lastIndex);
      } else {
        unmatchedUntil = boundary?.index ?? source.length;
      }
    }

    const upper = word ? word.toUpperCase() : "";
    yield { text, kind, offset, upper };
  }
}

function declaredNames(source, declarations, useFlexibleSyntax) {
  const known = new Set();
  if (declarations.size === 0) {
    return known;
  }

  // skip the extra pass for snippets with no forward declarations
  const upperSource = source.toUpperCase();
  if (!Array.from(declarations).some((word) => upperSource.includes(word))) {
    return known;
  }

  let expectingName = false;
  for (const token of tokenize(source, useFlexibleSyntax)) {
    if (token.kind === "space") {
      continue;
    }
    if (expectingName && token.kind === "word") {
      known.add(token.upper);
    }
    expectingName = declarations.has(token.upper);
  }
  return known;
}

export function format(source, classes = null, dialect = "cambridge") {
  const preset = isDialect(dialect) ? dialects[dialect] : dialects.cambridge;
  const useFlexibleSyntax = classes !== null || dialect !== "cambridge";
  const known = declaredNames(source, preset.declarations, useFlexibleSyntax);
  const openingParen = /\s*\(/y;
  const runs = [];
  let previous;
  let warnings = 0;
  let firstWarning;

  // only the styled runs survive this pass, even for a full document export
  for (const token of tokenize(source, useFlexibleSyntax)) {
    const { text, kind, offset, upper } = token;
    let role = "plain";
    if (kind === "comment" || kind === "string" || kind === "number") {
      role = kind;
    } else if (kind === "word") {
      const override = classes && Object.hasOwn(classes, text) && classes[text];
      if (overrideRoles.has(override)) {
        role = override;
      } else if (preset.keywords.has(upper)) {
        role = "keyword";
      } else if (previous?.text === ".") {
        role = "member";
      } else if (previous?.upper !== "IMPORT") {
        openingParen.lastIndex = offset + text.length;
        if (previous?.upper === "CALL" || known.has(upper) || openingParen.test(source)) {
          role = "callable";
        }
      }
    } else if (!useFlexibleSyntax && kind === "other" && !/[<>+*=\/()[\]{},:.&←-]/u.test(text)) {
      warnings++;
      if (!firstWarning) {
        const line = source.slice(0, offset).split(/\r\n?|\n/).length;
        firstWarning =
          text === '"' || text === "“"
            ? `Unclosed string on line ${line}`
            : `Unrecognised character on line ${line}`;
      }
    }

    if (kind !== "space") {
      previous = token;
    } else if (/[\r\n]/u.test(text) || previous?.text === ".") {
      previous = undefined;
    }

    const last = runs.at(-1);
    if (last?.role === role) {
      last.text += text;
    } else {
      runs.push({ text, role });
    }
  }
  return { runs, warnings, firstWarning };
}

const htmlEntities = new Map([
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
]);

function boldRole(theme, role) {
  return theme.bold && (role === "keyword" || role === "callable");
}

function htmlSpan(theme, role) {
  const styles = ["color:" + theme.colours[role]];
  if (boldRole(theme, role)) {
    styles.push("font-weight:bold");
  }
  if (theme.italic && role === "comment") {
    styles.push("font-style:italic");
  }
  return `<span style="${styles.join(";")}">`;
}

export function toHtml(runs, choice) {
  const theme = exportTheme(choice);
  const spans = new Map();
  for (const role of Object.keys(theme.colours)) {
    spans.set(role, htmlSpan(theme, role));
  }

  const content = [];
  let column = 0;
  let atIndent = true;
  let pendingCarriageReturn = false;

  for (let index = 0; index < runs.length; index++) {
    const { text, role } = runs[index];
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
        const spaces = theme.tab - (column % theme.tab);
        fragment += "&nbsp;".repeat(spaces);
        column += spaces;
      } else if (character === " ") {
        // keep a wrap point between words and preserve indentation and trailing spaces
        const next = text[offset] ?? runs[index + 1]?.text[0];
        const betweenWords = !atIndent && next && !/[ \t\r\n]/.test(next);
        fragment += betweenWords ? " " : "&nbsp;";
        column++;
      } else {
        fragment += htmlEntities.get(character) ?? character;
        column++;
        atIndent = false;
      }
    }
    const span = spans.get(role) ?? spans.get("plain");
    content.push(span + fragment + "</span>");
  }

  // the font is allowlisted by normalizeTheme before it reaches the markup
  const styles = [
    `font-family:'${theme.font}',Menlo,Consolas,monospace`,
    `font-size:${theme.size * 0.75}pt`,
    `line-height:${theme.spacing}`,
  ];
  if (theme.includeBackground) {
    styles.push("background-color:" + theme.background);
  }
  return `<div style="${styles.join(";")}">${content.join("")}</div>`;
}

const rtfSpecial = /\r\n|[\\{}\x00-\x1f\x7f-\uffff]/g;

function rtfEscape(text) {
  return text.replace(rtfSpecial, (character) => {
    if (character === "\r\n" || character === "\n" || character === "\r") {
      return "\\line\n";
    }
    if (character === "\t") {
      return "\\tab ";
    }
    if ("\\{}".includes(character)) {
      return "\\" + character;
    }

    // rtf expects signed utf-16 units, including both halves of an emoji
    const code = character.charCodeAt(0);
    if (code < 127) {
      return "";
    }
    const signed = code >= 32768 ? code - 65536 : code;
    return `\\u${signed}?`;
  });
}

function rtfColour(hex) {
  const red = parseInt(hex.slice(1, 3), 16);
  const green = parseInt(hex.slice(3, 5), 16);
  const blue = parseInt(hex.slice(5, 7), 16);
  return `\\red${red}\\green${green}\\blue${blue};`;
}

export function toRtf(runs, choice) {
  const theme = exportTheme(choice);
  const colours = [];
  const styles = new Map();
  for (const [role, hex] of Object.entries(theme.colours)) {
    colours.push(rtfColour(hex));
    const weight = boldRole(theme, role) ? "\\b" : "\\b0";
    const italic = theme.italic && role === "comment" ? "\\i" : "\\i0";
    styles.set(role, `\\cf${colours.length}${weight}${italic} `);
  }

  let background = "";
  if (theme.includeBackground) {
    colours.push(rtfColour(theme.background));
    background = `\\cbpat${colours.length}\\highlight${colours.length}`;
  }

  // rtf font sizes use half points, spacing and tab stops use twips
  const halfPoints = Math.round(theme.size * 1.5);
  const lineHeight = Math.round(theme.size * theme.spacing * 15);
  const tabWidth = Math.round(theme.size * 0.6 * theme.tab * 15);
  const content = runs.map(({ text, role }) => {
    const style = styles.get(role) ?? styles.get("plain");
    return style + rtfEscape(text);
  });

  return [
    `{\\rtf1\\ansi\\deff0\\uc1\\deftab${tabWidth}`,
    `{\\fonttbl{\\f0\\fmodern ${theme.font};}}`,
    `{\\colortbl;${colours.join("")}}`,
    `\\f0\\fs${halfPoints}\\sl-${lineHeight}\\slmult0${background} `,
    content.join(""),
    "}\n",
  ].join("");
}
