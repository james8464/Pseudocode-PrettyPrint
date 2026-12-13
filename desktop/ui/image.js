// keep these limits in step with the desktop clipboard decoder
const pngMaxPixels = 8_000_000;
const pngMaxSide = 8192;
const pngTooLarge = "Too much code for one image. Select fewer lines and use Copy Selection.";

function pngFont(theme, role) {
  const bold = theme.bold && (role === "keyword" || role === "callable");
  const italic = theme.italic && role === "comment";
  const style = italic ? "italic" : "normal";
  const weight = bold ? 700 : 400;
  return `${style} ${weight} ${theme.size}px "${theme.font}", Menlo, Consolas, monospace`;
}

function layoutPng(context, runs, theme) {
  const padding = Math.ceil(theme.size * 1.5);
  const lineHeight = theme.size * theme.spacing;
  context.font = pngFont(theme, "plain");
  const tabWidth = context.measureText(" ").width * theme.tab;
  const fragments = [];
  let x = 0;
  let y = 0;
  let widest = 0;
  let afterReturn = false;

  // measure whole fragments so the font handles combining marks and emoji
  for (const { role, text } of runs) {
    const font = pngFont(theme, role);
    context.font = font;
    for (const [part] of text.matchAll(/[^\t\r\n]+|[\t\r\n]/g)) {
      if (part === "\n" && afterReturn) {
        afterReturn = false;
        continue;
      }

      afterReturn = part === "\r";
      if (afterReturn || part === "\n") {
        x = 0;
        y += lineHeight;
      } else if (part === "\t") {
        x = (Math.floor(x / tabWidth) + 1) * tabWidth;
      } else {
        fragments.push({
          text: part,
          font,
          colour: theme.colours[role],
          x: padding + x,
          y: padding + y + lineHeight / 2,
        });
        x += context.measureText(part).width;
      }

      widest = Math.max(widest, x);
      const width = widest + padding * 2;
      const height = y + lineHeight + padding * 2;
      if (width > pngMaxSide || height > pngMaxSide || width * height > pngMaxPixels) {
        throw new Error(pngTooLarge);
      }
    }
  }

  return {
    width: Math.ceil(widest + padding * 2),
    height: Math.ceil(y + lineHeight + padding * 2),
    fragments,
  };
}

export async function renderPng(runs, theme) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Image export is unavailable. Try HTML or RTF.");
  }

  const { width, height, fragments } = layoutPng(context, runs, theme);
  // prefer retina resolution but keep larger selections at their original size
  const pixels = width * height;
  if (pixels > pngMaxPixels) {
    throw new Error(pngTooLarge);
  }
  const fitsDouble = Math.max(width, height) * 2 <= pngMaxSide && pixels * 4 <= pngMaxPixels;
  const scale = fitsDouble ? 2 : 1;
  canvas.width = width * scale;
  canvas.height = height * scale;
  context.scale(scale, scale);

  if (theme.includeBackground) {
    context.fillStyle = theme.background;
    context.fillRect(0, 0, width, height);
  }

  context.textBaseline = "middle";
  context.textAlign = "left";
  context.direction = "ltr";
  for (const fragment of fragments) {
    context.font = fragment.font;
    context.fillStyle = fragment.colour;
    context.fillText(fragment.text, fragment.x, fragment.y);
  }

  try {
    const image = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!image) {
      throw new Error("Couldn’t create the image. Try copying a smaller selection.");
    }
    return image;
  } finally {
    // release the pixel buffer before another copy, especially on webkit
    canvas.width = 0;
    canvas.height = 0;
  }
}
