// only pass known font names to the css and rtf writers
export const themeFonts = [
  "Menlo",
  "Consolas",
  "Courier New",
  "SF Mono",
  "Monaco",
  "JetBrains Mono",
  "Fira Code",
  "Cascadia Code",
  "Arial",
  "Georgia",
  "Andale Mono",
  "Aptos",
  "Aptos Mono",
  "Calibri",
  "Cambria",
  "Cascadia Mono",
  "Comic Sans MS",
  "Courier",
  "DejaVu Sans Mono",
  "Droid Sans Mono",
  "Geneva",
  "Helvetica",
  "Helvetica Neue",
  "IBM Plex Mono",
  "Inconsolata",
  "Iosevka",
  "Liberation Mono",
  "Lucida Console",
  "Lucida Grande",
  "Monaspace Neon",
  "Roboto Mono",
  "Segoe UI",
  "Source Code Pro",
  "Tahoma",
  "Times New Roman",
  "Ubuntu Mono",
  "Verdana",
];
export const colourLabels = {
  plain: "Text",
  keyword: "Keywords",
  callable: "Functions",
  string: "Strings",
  comment: "Comments",
  number: "Numbers",
  member: "Members",
};

// the background comes first, followed by the seven token colours above
const themeRows = [
  ["colour", "PrettyPrint", "ffffff 262626 a83596 7646ab be2923 646875 304dbc 007299"],
  ["codex", "Codex", "171717 f1f1f1 c5a3ff 76caff 99dfb8 a8a8a8 f4b787 81ddd9"],
  ["cursor", "Cursor", "181818 e4e4e4 8fc8ff f0d79a d7a892 9aaba1 b7dfa0 b6a2ee"],
  ["github", "GitHub Light", "ffffff 1f2328 cf222e 6639ba 0a3069 59636e 0550ae 953800"],
  ["github-dark", "GitHub Dark", "0d1117 e6edf3 ff7b72 d2a8ff a5d6ff 9198a1 79c0ff ffa657"],
  ["vercel", "Vercel", "090909 ededed ff80ad 58bfff 76e4aa a1a1a1 ffba74 bfa8ff"],
  ["xcode", "Xcode Light", "ffffff 1c1c1e 9b2393 3900a0 c41a16 536579 1c00cf 005b70"],
  ["xcode-dark", "Xcode Dark", "292a30 f5f5f7 ff7ab2 b281eb ff8170 a0a7b5 d9c97c 78c2b3"],
  ["nord", "Nord", "2e3440 eceff4 81a1c1 88c0d0 a3be8c a9b4c9 b48ead 8fbcbb"],
  ["solar", "Solar Light", "fdf6e3 405762 697800 116ca2 08766e 627579 a34e00 98508c"],
  ["print", "High-contrast print", "ffffff 000000 000000 000000 222222 444444 222222 222222"],
];

export const presets = themeRows.map(([id, name, row]) => {
  const [background, ...values] = row.split(" ").map((hex) => "#" + hex);
  const colours = {};
  Object.keys(colourLabels).forEach((role, index) => {
    colours[role] = values[index];
  });
  return {
    id,
    name,
    background,
    colours,
    font: "Menlo",
    size: 14,
    spacing: 1.75,
    tab: 4,
    bold: true,
    italic: false,
    includeBackground: background !== "#ffffff",
  };
});

function safeColour(value, fallback) {
  if (typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value)) {
    return value;
  }
  return fallback;
}

function safeNumber(value, min, max, fallback) {
  if (!Number.isFinite(value) || value < min || value > max) {
    return fallback;
  }
  return value;
}

const emphasisKeys = ["bold", "italic", "underline"];

export function roleStyle(theme, role) {
  const override = theme.styles?.[role];
  return {
    bold: override?.bold ?? (theme.bold === true && (role === "keyword" || role === "callable")),
    italic: override?.italic ?? (theme.italic === true && role === "comment"),
    underline: override?.underline === true,
  };
}

function cleanRoleStyles(styles) {
  const clean = {};
  for (const role of Object.keys(colourLabels)) {
    const entry = styles?.[role];
    for (const key of emphasisKeys) {
      if (typeof entry?.[key] === "boolean") {
        clean[role] ??= {};
        clean[role][key] = entry[key];
      }
    }
  }
  return clean;
}

// saved settings may have been edited outside the app
// never interpolate arbitrary font names or css into a document
export function normalizeTheme(input) {
  const base = presets[0];
  const colours = {};
  for (const key of Object.keys(colourLabels)) {
    colours[key] = safeColour(input?.colours?.[key], base.colours[key]);
  }
  return {
    colours,
    styles: cleanRoleStyles(input?.styles),
    background: safeColour(input?.background, base.background),
    font: themeFonts.includes(input?.font) ? input.font : base.font,
    size: Math.round(safeNumber(input?.size, 10, 32, 14)),
    spacing: safeNumber(input?.spacing, 1, 2.5, 1.75),
    tab: Math.round(safeNumber(input?.tab, 1, 8, 4)),
    bold: input?.bold !== false,
    italic: input?.italic === true,
    includeBackground: input?.includeBackground !== false,
  };
}

export function readAppearance(data) {
  const choices = [...presets];
  if (Array.isArray(data?.custom)) {
    for (const entry of data.custom.slice(0, 40)) {
      if (typeof entry?.id !== "string" || !/^theme-[a-z0-9-]{1,60}$/.test(entry.id)) {
        continue;
      }
      if (typeof entry.name !== "string" || !entry.name.trim()) {
        continue;
      }
      if (choices.some((item) => item.id === entry.id)) {
        continue;
      }
      choices.push({
        ...normalizeTheme(entry),
        id: entry.id,
        name: entry.name.trim().slice(0, 36),
      });
    }
  }
  const active = choices.find((item) => item.id === data?.active) ?? choices[0];
  const known = (id) => choices.some((theme) => theme.id === id);
  const automatic = data?.automatic === true;
  const light = known(data?.light) ? data.light : "colour";
  const dark = known(data?.dark) ? data.dark : "xcode-dark";
  return { choices, active, automatic, light, dark };
}

export function parseThemeFile(text) {
  const { version, theme } = JSON.parse(text) ?? {};
  const invalid = new Error("Choose a valid PrettyPrint theme file.");
  if (
    version !== 1 ||
    typeof theme?.name !== "string" ||
    !theme.name.trim() ||
    theme.name.length > 36
  )
    throw invalid;
  const clean = normalizeTheme(theme);
  for (const [key, value] of Object.entries(clean)) {
    if (key === "styles" || key === "colours") continue;
    if (theme[key] !== value) throw invalid;
  }
  if (Math.round(clean.spacing * 20) / 20 !== clean.spacing) throw invalid;
  for (const role of Object.keys(colourLabels)) {
    if (theme.colours?.[role] !== clean.colours[role]) throw invalid;
  }
  if (theme.styles !== undefined) {
    if (!theme.styles || typeof theme.styles !== "object" || Array.isArray(theme.styles))
      throw invalid;
    for (const [role, styles] of Object.entries(theme.styles)) {
      if (
        !Object.hasOwn(colourLabels, role) ||
        !styles ||
        typeof styles !== "object" ||
        Array.isArray(styles)
      )
        throw invalid;
      for (const [key, value] of Object.entries(styles)) {
        if (!emphasisKeys.includes(key) || typeof value !== "boolean") throw invalid;
      }
    }
  }
  return { ...clean, name: theme.name.trim() };
}
