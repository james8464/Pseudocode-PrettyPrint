import { readFile, writeFile, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { Script } from "node:vm";

const output = process.argv[2];
if (!output) throw new Error("Usage: node scripts/build-browser.mjs OUTPUT.html");
const ui = new URL("../ui/", import.meta.url);
const assets = new URL("../pwa/", import.meta.url);
const read = (name) => readFile(new URL(name, ui), "utf8");

// bundle the local named imports once for each execution context
// separate scopes let the worker and editor share the same formatter
async function bundle(entry) {
  const seen = new Set();
  const parts = ["const modules = Object.create(null);"];
  async function add(name) {
    if (seen.has(name)) return;
    seen.add(name);
    const exports = [];
    const dependencies = [];
    const source = (await read(name))
      .replace(
        /^import\s*\{([^}]+)\}\s*from\s*["']\.\/([\w-]+\.js)["'];?/gm,
        (_, bindings, file) => {
          dependencies.push(file);
          return "const {" + bindings + "}=modules[" + JSON.stringify(file) + "];";
        },
      )
      .replace(
        /^export\s+((?:async\s+)?(?:function\*?|const|class))\s+(\w+)/gm,
        (_, keyword, symbol) => {
          exports.push(symbol);
          return keyword + " " + symbol;
        },
      );
    for (const dependency of dependencies) await add(dependency);
    parts.push(
      "modules[" +
        JSON.stringify(name) +
        "]=(()=>{\n" +
        source +
        "\nreturn {" +
        exports.join(",") +
        "};})();",
    );
  }
  await add(entry);
  const script = '"use strict";\n' + parts.join("\n");
  new Script(script);
  return script;
}

const worker = await bundle("formatter-worker.js");
const code = "const workerScript=" + JSON.stringify(worker) + ";\n" + (await bundle("app.js"));
const script = code.replace(/<\/script/gi, "<\\/script");
const page = await read("index.html");
const mark = await readFile(new URL("mark.png", ui));
const styles = [];
for (const [, file] of page.matchAll(/<link rel="stylesheet" href="([\w-]+\.css)"\s*\/?>/g)) {
  styles.push(await read(file));
}
const stylesheet = styles.join("\n");

// hash the exact text the html parser sees, including normalised windows line endings
function contentHash(text) {
  const digest = createHash("sha256").update(text.replace(/\r\n?/g, "\n")).digest("base64");
  return `'sha256-${digest}'`;
}

const policy = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "script-src " + contentHash(script),
  "style-src " + contentHash(stylesheet),
  // custom themes and the preview set individual style properties at runtime
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "connect-src 'self'",
].join("; ");

const html = page
  .replace(
    '<meta charset="utf-8" />',
    (charset) => charset + `\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
  )
  .replaceAll("mark.png", "data:image/png;base64," + mark.toString("base64"))
  .replace(/<link rel="stylesheet" href="[\w-]+\.css"\s*\/?>/g, "")
  .replace("</head>", () => "<style>" + stylesheet + "</style></head>")
  .replace(/<script type="module" src="app\.js"><\/script>/, "")
  .replace("</body>", () => "<script>" + script + "</script>\n</body>");
if (!styles.length || html.includes('src="app.js"') || !html.includes(policy)) {
  throw new Error("Missing inline editor assets or content security policy");
}
await writeFile(output, html);

// the downloaded HTML remains self-contained, only a hosted site needs a worker
if (basename(output) === "index.html") {
  const site = dirname(output);
  const hash = createHash("sha256").update(html);
  for (const file of ["manifest.webmanifest", "icon-192.png", "icon-512.png"]) {
    const source = new URL(file, assets);
    hash.update(await readFile(source));
    await copyFile(source, join(site, file));
  }
  const serviceWorker = await readFile(new URL("service-worker.js", assets), "utf8");
  await writeFile(
    join(site, "service-worker.js"),
    serviceWorker.replace("__BUILD__", hash.digest("hex").slice(0, 16)),
  );
}
