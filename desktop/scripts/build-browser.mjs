import { readFile, writeFile } from "node:fs/promises";

const output = process.argv[2];
if (!output) throw new Error("Usage: node scripts/build-browser.mjs OUTPUT.html");

const ui = new URL("../ui/", import.meta.url);
const [page, style, formatter, app] = await Promise.all(
  ["index.html", "style.css", "format.js", "app.js"].map(
    name => readFile(new URL(name, ui), "utf8"),
  ),
);

// Keep the browser download self-contained so it can open offline from Finder.
const script = formatter.replace(/^export /gm, "") + "\n" +
  app.replace(/^import [^\n]+from "\.\/format\.js";\n/, "");
if (/^\s*(import|export)\s/m.test(script)) {
  throw new Error("The browser bundle has unresolved JavaScript modules.");
}
const html = page
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${style}</style>`)
  .replace('  <script type="module" src="app.js"></script>\n', "")
  .replace("</body>", () => `<script>\n${script.replace(/<\/script/gi, "<\\/script")}\n</script>\n</body>`);
await writeFile(output, html);
