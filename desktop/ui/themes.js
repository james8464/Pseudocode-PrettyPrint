// keep this list small enough to fit in the system font menu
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
  return { choices, active };
}
