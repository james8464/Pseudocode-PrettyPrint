import { readFile, writeFile } from "node:fs/promises";

const output = process.argv[2];
if (!output) throw new Error("Usage: node scripts/build-browser.mjs OUTPUT.html");

const ui = new URL("../ui/", import.meta.url);
const moduleNames = [
  "dialects.js",
  "workspace.js",
  "themes.js",
  "format.js",
  "image.js",
  "appearance.js",
  "app.js",
];
const [page, style, ...modules] = await Promise.all(
  ["index.html", "style.css", ...moduleNames].map((name) => readFile(new URL(name, ui), "utf8")),
);

// preserve module order when building the single offline file
const script = modules
  .map((module) =>
    module.replace(/^import \{[^}]+\} from "\.\/[a-z-]+\.js";\n/gm, "").replace(/^export /gm, ""),
  )
  .join("\n");
if (/^\s*(import|export)\s/m.test(script)) {
  throw new Error("The browser bundle has unresolved JavaScript modules.");
}
const mark = await readFile(new URL("mark.png", ui));
const html = page
  .replaceAll("mark.png", `data:image/png;base64,${mark.toString("base64")}`)
  .replace(/<link rel="stylesheet" href="style\.css"\s*\/?>/, () => `<style>${style}</style>`)
  .replace(/<script type="module" src="app\.js"><\/script>/, "")
  .replace(
    "</body>",
    () => `<script>\n${script.replace(/<\/script/gi, "<\\/script")}\n</script>\n</body>`,
  );
if (!html.includes("<style>") || html.includes('src="app.js"')) {
  throw new Error("The offline file still depends on external resources.");
}
await writeFile(output, html);
