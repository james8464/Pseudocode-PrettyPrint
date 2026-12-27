import { normalizeTheme, roleStyle } from "./themes.js";

// keep these limits in step with the desktop clipboard decoder
const pngMaxPixels = 8_000_000;
const pngMaxSide = 8192;
// even at 1× the smallest supported line height is 10 px
export const maxLinesPerPng = Math.floor(pngMaxSide / 10);
const maxPngPages = 500;
const pngTooLarge =
  "Too much code for one image. Use Export PNG for multiple images or Copy Selection.";
let activeImageSettings = imageSettings();
export function setImageSettings(options) {
  activeImageSettings = imageSettings(options);
}

export function imageSettings(value = {}) {
  function number(input, max, fallback) {
    if (!Number.isInteger(input) || input < 0 || input > max) return fallback;
    return input;
  }

  function colour(input, fallback) {
    return typeof input === "string" && /^#[0-9a-f]{6}$/i.test(input) ? input : fallback;
  }

  return {
    padding: number(value?.padding, 96, null),
    radius: number(value?.radius, 64, 0),
    scale: number(value?.scale, 3, 0),
    linesPerPage: number(value?.linesPerPage, maxLinesPerPng, null) || null,
    background: ["solid", "transparent", "gradient"].includes(value?.background)
      ? value.background
      : "theme",
    start: colour(value?.start, "#e5e9ff"),
    end: colour(value?.end, "#f5e1f3"),
    frame: value?.frame === true,
    numbers: value?.numbers === true,
    title: typeof value?.title === "string" ? value.title.trim().slice(0, 60) : "",
  };
}

function imageContext() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image export is unavailable. Try HTML or RTF.");
  return { canvas, context };
}

function imageFont(theme, role) {
  if (!Object.hasOwn(theme.colours, role)) {
    role = "plain";
  }
  const { bold, italic, underline } = roleStyle(theme, role);
  const family = '"' + theme.font + '", Menlo, Consolas, monospace';
  const font =
    (italic ? "italic " : "normal ") + (bold ? "700 " : "400 ") + theme.size + "px " + family;
  return { font, family, bold, italic, underline, colour: theme.colours[role] };
}

function countImageLines(runs, limit) {
  let count = 1;
  let afterReturn = false;
  for (const { text } of runs) {
    if (!text) {
      continue;
    }
    if (afterReturn && text.startsWith("\n")) {
      count--;
    }
    for (const _ of text.matchAll(/\r\n|[\r\n]/g)) {
      count++;
      if (count > limit) {
        throw new Error("Too many images. Use more lines per PNG or export a smaller selection.");
      }
    }
    afterReturn = text.endsWith("\r");
  }
  return count;
}

// measure one line at a time so long exports don't need a document-sized canvas
function* imageLines(context, runs, theme, numberedLines, vector) {
  const plain = imageFont(theme, "plain");
  context.font = plain.font;
  const tabWidth = context.measureText(" ").width * theme.tab;
  let gutter = 0;
  if (numberedLines) {
    gutter = context.measureText(String(numberedLines)).width + theme.size;
  }
  let x = gutter;
  let fragments = [];
  let afterReturn = false;
  const fonts = new Map();
  let vectorItems = 0;

  for (const { role, text } of runs) {
    if (!fonts.has(role)) fonts.set(role, imageFont(theme, role));
    const style = fonts.get(role);
    context.font = style.font;
    for (const [part] of text.matchAll(/[^\t\r\n]+|[\t\r\n]/g)) {
      // limit retained layout objects before constructing a large vector document
      if (vector && ++vectorItems > 180_000) {
        throw new Error("Too many SVG fragments. Export a smaller document or use HTML.");
      }
      if (!vector && x > pngMaxSide) {
        throw new Error("One line is too wide. Export SVG or use Copy Selection.");
      }
      if (part === "\n" && afterReturn) {
        afterReturn = false;
        continue;
      }
      afterReturn = part === "\r";
      if (afterReturn || part === "\n") {
        yield { fragments, width: x };
        x = gutter;
        fragments = [];
      } else if (part === "\t") {
        x = gutter + (Math.floor((x - gutter) / tabWidth) + 1) * tabWidth;
      } else {
        const width = context.measureText(part).width;
        fragments.push({ text: part, x, width, style });
        x += width;
      }
    }
  }
  yield { fragments, width: x };
}

function imageFits(width, height, scale) {
  return (
    Math.max(width, height) * scale <= pngMaxSide && width * height * scale * scale <= pngMaxPixels
  );
}

function* imagePages(runs, theme, options, format = "preview") {
  const vector = format === "svg";
  const { context } = imageContext();
  const padding = options.padding ?? Math.ceil(theme.size * 1.5);
  const lineHeight = theme.size * theme.spacing;
  const header = options.frame || options.title ? Math.max(34, theme.size * 2) : 0;
  const plain = imageFont(theme, "plain");
  context.font = plain.font;
  const titleWidth = context.measureText(options.title).width;
  const minWidth = Math.max(1, Math.ceil(titleWidth + (options.frame ? 144 : 0)));
  const top = padding + header;
  const scale = options.scale || 1;
  // catch impossible archives before encoding hundreds of pages
  const capacity = Math.floor((pngMaxSide / scale - top - padding) / lineHeight);
  const pageLimit = Math.min(capacity, options.linesPerPage ?? capacity);
  const limit = format === "png" ? pageLimit * maxPngPages : Infinity;
  const count = options.numbers || format === "png" ? countImageLines(runs, limit) : 0;
  const numberedLines = options.numbers ? count : 0;
  let lines = [];
  let first = 1;
  let width = minWidth;
  let height = 0;

  function page(multiple) {
    const autoScale = imageFits(width, height, 2) ? 2 : 1;
    return {
      lines,
      multiple,
      width,
      height,
      first,
      padding,
      top,
      header,
      lineHeight,
      plain,
      scale: options.scale || autoScale,
    };
  }

  for (const line of imageLines(context, runs, theme, numberedLines, vector)) {
    const lineWidth = Math.ceil(line.width + padding * 2);
    const nextHeight = Math.ceil(top + padding + (lines.length + 1) * lineHeight);
    const atLimit = lines.length === options.linesPerPage;
    if (!vector && (atLimit || !imageFits(Math.max(width, lineWidth), nextHeight, scale))) {
      const singleHeight = Math.ceil(top + padding + lineHeight);
      if (!imageFits(Math.max(minWidth, lineWidth), singleHeight, scale)) {
        throw new Error(
          "One line is too wide. Reduce the scale, export SVG or use Copy Selection.",
        );
      }
      yield page(true);
      first += lines.length;
      lines = [];
      width = minWidth;
    }
    width = Math.max(width, lineWidth);
    lines.push(line);
    height = Math.ceil(top + padding + lines.length * lineHeight);
  }
  yield page(false);
}

// the vector and raster renderers share coordinates, including tab stops
function* imageText(page, options) {
  if (options.title) {
    yield {
      text: options.title,
      style: page.plain,
      x: page.width / 2,
      y: page.header / 2,
      centered: true,
    };
  }
  for (const [index, line] of page.lines.entries()) {
    const y = page.top + (index + 0.5) * page.lineHeight;
    if (options.numbers) {
      yield {
        text: String(page.first + index),
        style: page.plain,
        x: page.padding,
        y,
        number: true,
      };
    }
    for (const fragment of line.fragments) {
      yield { ...fragment, x: page.padding + fragment.x, y };
    }
  }
}

function imageBackground(theme, options) {
  if (options.background === "transparent") return null;
  if (options.background === "theme") return theme.includeBackground ? theme.background : null;
  return options.start;
}

const imageLights = ["#ff5f57", "#febc2e", "#28c840"];

export function drawImagePage(page, theme, options) {
  const { canvas, context } = imageContext();
  const { width, height, scale } = page;
  canvas.width = width * scale;
  canvas.height = height * scale;
  context.scale(scale, scale);

  if (options.radius) {
    context.beginPath();
    context.roundRect(0, 0, width, height, Math.min(options.radius, width / 2, height / 2));
    context.clip();
  }
  const background = imageBackground(theme, options);
  if (background) {
    context.fillStyle = background;
    if (options.background === "gradient") {
      const gradient = context.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, options.start);
      gradient.addColorStop(1, options.end);
      context.fillStyle = gradient;
    }
    context.fillRect(0, 0, width, height);
  }
  if (options.frame) {
    for (const [index, colour] of imageLights.entries()) {
      context.beginPath();
      context.arc(17 + index * 17, page.header / 2, 5, 0, Math.PI * 2);
      context.fillStyle = colour;
      context.fill();
    }
  }

  context.textBaseline = "middle";
  context.direction = "ltr";
  for (const { text, x, y, style, centered, number, width: spanWidth } of imageText(
    page,
    options,
  )) {
    context.textAlign = centered ? "center" : "left";
    context.globalAlpha = number ? 0.6 : 1;
    context.font = style.font;
    context.fillStyle = style.colour;
    context.fillText(text, x, y);
    if (style.underline && spanWidth) {
      context.fillRect(x, y + theme.size * 0.42, spanWidth, Math.max(1, theme.size / 16));
    }
  }
  return canvas;
}

async function encodeImagePage(page, theme, options) {
  const canvas = drawImagePage(page, theme, options);
  try {
    const image = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!image) throw new Error("Couldn’t create the image. Try copying a smaller selection.");
    return image;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function previewImage(runs, theme, options = activeImageSettings) {
  theme = normalizeTheme(theme);
  options = imageSettings(options);
  // the page boundary already tells us if more text follows
  const first = imagePages(runs, theme, options).next().value;
  return { canvas: drawImagePage(first, theme, options), multiple: first.multiple };
}

export async function renderPng(runs, theme, options = activeImageSettings) {
  theme = normalizeTheme(theme);
  options = imageSettings(options);
  // the clipboard takes one image regardless of the file export setting
  options.linesPerPage = null;
  const first = imagePages(runs, theme, options).next().value;
  if (first.multiple) {
    throw new Error(pngTooLarge);
  }
  return encodeImagePage(first, theme, options);
}

export async function* pngPages(runs, theme, options = activeImageSettings) {
  theme = normalizeTheme(theme);
  options = imageSettings(options);
  let count = 0;
  for (const page of imagePages(runs, theme, options, "png")) {
    count++;
    if (count > maxPngPages || (count === maxPngPages && page.multiple)) {
      throw new Error("Too many images. Reduce the PNG scale or export a smaller selection.");
    }
    yield await encodeImagePage(page, theme, options);
  }
}

function imageXml(text) {
  return text
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/gu, "�")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderSvg(runs, theme, options = activeImageSettings) {
  theme = normalizeTheme(theme);
  options = imageSettings(options);
  const page = imagePages(runs, theme, options, "svg").next().value;
  const { width, height } = page;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
  ];
  if (options.title) {
    svg.push("<title>" + imageXml(options.title) + "</title>");
  }
  if (options.background === "gradient") {
    svg.push(
      `<linearGradient id="wash" x2="100%" y2="100%"><stop stop-color="${options.start}"/><stop offset="1" stop-color="${options.end}"/></linearGradient>`,
    );
  }
  if (options.radius) {
    svg.push(
      `<clipPath id="corners"><rect width="${width}" height="${height}" rx="${Math.min(options.radius, width / 2, height / 2)}"/></clipPath><g clip-path="url(#corners)">`,
    );
  }
  const background = imageBackground(theme, options);
  if (background) {
    const fill = options.background === "gradient" ? "url(#wash)" : background;
    svg.push(`<rect width="${width}" height="${height}" fill="${fill}"/>`);
  }
  if (options.frame) {
    for (const [index, colour] of imageLights.entries()) {
      svg.push(`<circle cx="${17 + index * 17}" cy="${page.header / 2}" r="5" fill="${colour}"/>`);
    }
  }
  let length = 0;
  for (const { text, x, y, style, centered, number } of imageText(page, options)) {
    const label = `<text x="${x}" y="${y}" dominant-baseline="central" xml:space="preserve" text-anchor="${centered ? "middle" : "start"}" fill="${style.colour}" opacity="${number ? 0.6 : 1}" font-family="${imageXml(style.family)}" font-size="${theme.size}" font-weight="${style.bold ? 700 : 400}" font-style="${style.italic ? "italic" : "normal"}" text-decoration="${style.underline ? "underline" : "none"}">${imageXml(text)}</text>`;
    length += label.length;
    if (length > 48_000_000)
      throw new Error("SVG is too large. Export a smaller document or use HTML.");
    svg.push(label);
  }
  if (options.radius) svg.push("</g>");
  svg.push("</svg>");
  return svg.join("");
}
