import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const temporaryDirectory = await mkdtemp(join(tmpdir(), "prettyprint-browser-"));
const documentPath = join(temporaryDirectory, "index.html");
execFileSync(process.execPath, ["scripts/build-browser.mjs", documentPath]);
const document = await readFile(documentPath);
const resources = new Map();
for (const name of ["service-worker.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"]) {
  const type = name.endsWith(".js")
    ? "text/javascript"
    : name.endsWith(".png")
      ? "image/png"
      : "application/manifest+json";
  resources.set("/" + name, { type, data: await readFile(join(temporaryDirectory, name)) });
}
const server = createServer((request, response) => {
  const resource = resources.get(request.url);
  if (resource) {
    response.writeHead(200, { "Content-Type": resource.type });
    response.end(resource.data);
    return;
  }
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end(document);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();

test.after(async () => {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(temporaryDirectory, { force: true, recursive: true });
});

test("the offline download works and the editor recovers or discards drafts", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(pathToFileURL(documentPath).href);
  assert.equal(await page.locator("input[type=password]").count(), 0);
  await page.locator("#dialect").selectOption("ocr");
  await page.locator("#source").fill('elseif answer != "no" then');
  await page.reload();
  await page.locator("#draft-dialog").waitFor({ state: "visible" });
  await page.locator("#restore-draft").click();
  assert.equal(await page.locator("#source").inputValue(), 'elseif answer != "no" then');
  assert.equal(await page.locator("#dialect").inputValue(), "ocr");
  assert.equal(await page.locator("#preview .code-keyword").first().textContent(), "elseif");

  await page.reload();
  await page.locator("#discard-draft").click();
  await page.reload();
  assert.equal(await page.locator("#draft-dialog").isHidden(), true);
  await context.close();
});

test("local presets and saved rules survive offline reloads", async () => {
  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  await page.goto(pathToFileURL(documentPath).href);
  for (const id of ["cambridge", "ocr", "aqa", "apcsp", "ib", "structured"]) {
    await page.locator("#dialect").selectOption(id);
    assert.equal(
      await page.locator("#source").inputValue(),
      await page.locator("#preview").textContent(),
    );
    assert((await page.locator("#preview .code-keyword").count()) > 0);
  }
  await page.locator("#rules").click();
  assert.equal(await page.locator("#rules-base").inputValue(), "structured");
  await page.locator("#rules-name").fill("Class rules");
  await page.locator("#rules-text").fill("keyword: say");
  await page.getByRole("button", { name: "Save rules", exact: true }).click();
  await page.locator("#source").fill('say "hi"');
  await page.reload();
  await page.locator("#restore-draft").click();
  assert.equal(await page.locator("#dialect option:checked").textContent(), "Class rules");
  assert.equal(await page.locator("#preview .code-keyword").textContent(), "say");
  await context.close();
});

test("large documents preview, copy and export through the last line", async () => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.goto(url);
  const text = "SET count TO count + 1\n".repeat(6000) + 'DISPLAY "last row"';
  await page.locator("#file-picker").setInputFiles({
    name: "large.pseudo",
    mimeType: "text/plain",
    buffer: Buffer.from(text),
  });
  await page.getByText("large.pseudo", { exact: true }).waitFor();
  await page.locator("#dialect").selectOption("structured");
  await page.waitForFunction(() => {
    const preview = document.querySelector("#preview");
    return !preview.hasAttribute("aria-busy") && preview.textContent.endsWith('DISPLAY "last row"');
  });
  await page.locator("#source").evaluate((editor) => {
    editor.scrollTop = editor.scrollHeight;
  });
  await page.locator("#preview .code-string").filter({ hasText: "last row" }).waitFor();
  await page.locator("#preview").evaluate((editor) => {
    editor.scrollTop = 0;
  });
  await page.waitForFunction(() => document.querySelector("#source").scrollTop === 0);
  await page.locator("#copy").click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#export").click(),
  ]);
  assert.match(await readFile(await file.path(), "utf8"), /last row/);
  await context.close();
});

test("an older restore or discard prompt leaves a newer draft available", async () => {
  const context = await browser.newContext();
  const writer = await context.newPage();
  await writer.goto(url);
  await writer.locator("#source").fill("OUTPUT 1");
  await writer.waitForFunction(() =>
    Object.keys(localStorage).some((key) => key.startsWith("prettyprint.draft.v2.")),
  );
  const draftKey = await writer.evaluate(() =>
    Object.keys(localStorage).find((key) => key.startsWith("prettyprint.draft.v2.")),
  );
  await writer.waitForFunction(
    (key) => JSON.parse(localStorage.getItem(key))?.text === "OUTPUT 1",
    draftKey,
  );

  const restore = await context.newPage();
  const discard = await context.newPage();
  await restore.goto(url);
  await discard.goto(url);
  await restore.locator("#draft-dialog").waitFor({ state: "visible" });
  await discard.locator("#draft-dialog").waitFor({ state: "visible" });

  await writer.locator("#source").fill("OUTPUT 2");
  await writer.waitForFunction(
    (key) => JSON.parse(localStorage.getItem(key))?.text === "OUTPUT 2",
    draftKey,
  );
  await restore.locator("#restore-draft").click();
  assert.equal(await restore.locator("#source").inputValue(), "OUTPUT 1");
  await discard.locator("#discard-draft").click();
  assert.equal(
    await discard.evaluate((key) => JSON.parse(localStorage.getItem(key))?.text, draftKey),
    "OUTPUT 2",
  );
  await context.close();
});

test("formatted clipboard HTML pastes with color, indentation and Unicode", async () => {
  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  await page.goto(url);
  const source = 'IF ready THEN\n\tOUTPUT "α ← 😀 & <"\nENDIF';
  await page.locator("#source").fill(source);
  await page.locator("#copy").click();
  await page.getByText("Copied formatted text", { exact: true }).waitFor();

  // check the actual clipboard and a rich-text paste target
  const plain = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(plain, source);
  await page.evaluate(() => {
    const target = document.createElement("div");
    target.id = "paste-target";
    target.contentEditable = "true";
    document.body.append(target);
    target.focus();
  });
  await page.keyboard.press("Control+V");
  const target = page.locator("#paste-target");
  const text = await target.innerText();
  assert.match(text.replaceAll("\u00a0", " "), /α ← 😀/u);
  const pasted = await target.innerHTML();
  assert.match(pasted, /&nbsp;(&nbsp;){2,}/);
  assert.match(pasted, /168,\s*53,\s*150|#a83596/i);
  assert.match(pasted, /<br/i);
  await context.close();
});

test("imports and exports rules and copies a grayscale excerpt", async () => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.goto(url);
  const profile = {
    version: 1,
    name: "Shared class",
    base: "general",
    rules: { RepeatUntil: "keyword" },
  };
  await page.locator("#rules").click();
  await page.locator("#rule-picker").setInputFiles({
    name: "class.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(profile)),
  });
  await page.getByRole("heading", { name: "Review imported rules" }).waitFor();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#export-rules").click(),
  ]);
  assert.deepEqual(JSON.parse(await readFile(await download.path(), "utf8")), profile);
  await page.getByRole("button", { name: "Save rules", exact: true }).click();
  const source = page.locator("#source");
  await source.fill("RepeatUntil ready");
  await source.evaluate((element) => element.setSelectionRange(0, 11));
  await page.locator("#output-palette").selectOption("print");
  await page.locator("#copy-selection").click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "RepeatUntil");
  const html = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    return (await item.getType("text/html")).text();
  });
  assert.match(html, /#000000|rgb\(0, 0, 0\)/);
  assert.match(html, /font-weight:\s*bold/);
  await context.close();
});

test("measures large paste and edit preview latency", async () => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.goto(url);
  const source = page.locator("#source");
  const text = 'IF ready THEN\n    OUTPUT "α ← 😀"\nENDIF\n'.repeat(2800);
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await source.focus();
  await source.press("Control+A");
  const measurements = [
    { value: text, input: () => source.press("Control+V") },
    { value: text + "OUTPUT 8", input: () => page.keyboard.insertText("OUTPUT 8") },
  ];
  const timings = [];
  for (const { value, input } of measurements) {
    const start = performance.now();
    await input();
    const inputMs = Math.round(performance.now() - start);
    await page.waitForFunction((expected) => {
      const preview = document.querySelector("#preview");
      return (
        !preview.hasAttribute("aria-busy") &&
        preview.textContent.startsWith(expected) &&
        preview.textContent.trimEnd().length === expected.trimEnd().length
      );
    }, value);
    // bound the number of styled nodes instead of relying on runner clock speed
    assert((await page.locator("#preview [class^=code-]").count()) < 4000);
    timings.push(`${Math.round(performance.now() - start)} ms (${inputMs} ms input dispatch)`);
  }
  console.info(`Preview at ${text.length} characters: paste ${timings[0]}, edit ${timings[1]}`);
  await context.close();
});

test("keyboard shortcuts open UTF-8 files, export RTF and save the original source", async () => {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.goto(url);
  const source = page.locator("#source");
  const original = 'IF ready THEN\n\tOUTPUT "α ← 😀"\nENDIF';
  const [picker] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.keyboard.press("Control+o"),
  ]);
  await picker.setFiles({
    name: "lesson.pseudo",
    mimeType: "text/plain",
    buffer: Buffer.from("\ufeff" + original.replaceAll("\n", "\r\n")),
  });
  await page.waitForFunction(
    (value) => document.querySelector("#source").value === value,
    original,
  );
  assert.equal(await page.locator("#file-name").textContent(), "lesson.pseudo");

  const edited = original + "\nOUTPUT 42";
  await source.fill(edited);
  await page.waitForFunction(() =>
    Object.keys(localStorage).some((key) => key.startsWith("prettyprint.draft.v2.")),
  );
  await page.keyboard.press("Control+Shift+c");
  await page.getByText("Copied formatted text", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), edited);

  await page.locator("#output-palette").selectOption("print");
  const [rich] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Control+e"),
  ]);
  assert.equal(rich.suggestedFilename(), "lesson.rtf");
  const rtf = await readFile(await rich.path(), "utf8");
  assert(rtf.startsWith("{\\rtf1"));
  assert(rtf.includes("\\red34\\green34\\blue34"));
  assert(rtf.includes("\\tab "));
  assert(rtf.includes("\\u8592?"));
  assert(rtf.includes("\\u-10179?\\u-8704?"));
  assert.equal(
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((key) => key.startsWith("prettyprint.draft.v2."));
      return JSON.parse(localStorage.getItem(key)).text;
    }),
    edited,
  );

  const [plain] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Meta+s")]);
  assert.equal(plain.suggestedFilename(), "lesson.pseudo");
  assert.equal(await readFile(await plain.path(), "utf8"), edited);
  await page.reload();
  assert.equal(await page.locator("#draft-dialog").isHidden(), true);
  await context.close();
});

test("bad input preserves the document and a cancelled clear preserves unsaved edits", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  const initial = await page.locator("#source").inputValue();
  const invalidFiles = [
    { bytes: Buffer.from([0xc3, 0x28]), message: /UTF-8/i },
    { bytes: Buffer.alloc(2_000_001), message: /2 MB/i },
  ];
  for (const { bytes, message } of invalidFiles) {
    await page.locator("#file-picker").setInputFiles({
      name: "invalid.txt",
      mimeType: "text/plain",
      buffer: bytes,
    });
    await page.locator("#status").filter({ hasText: message }).waitFor();
    assert.equal(await page.locator("#source").inputValue(), initial);
  }

  await page.locator("#source").fill("OUTPUT 23");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.locator("#clear").click();
  assert.equal(await page.locator("#source").inputValue(), "OUTPUT 23");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#clear").click();
  assert.equal(await page.locator("#source").inputValue(), "");
  for (const control of ["#copy", "#copy-selection", "#export"]) {
    assert(await page.locator(control).isDisabled());
  }
  await page.locator("#example").click();
  assert.equal(await page.locator("#source").inputValue(), initial);
  assert.equal(await page.locator("#copy").isDisabled(), false);
  await context.close();
});

test("an invalid imported rule file leaves edits intact and deletion returns to the base dialect", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.locator("#rules").click();
  await page.locator("#rules-name").fill("Tutorial");
  // document shortcuts must leave the underlying editor alone while a dialog is open
  const shortcutHandled = await page.evaluate(() => {
    const event = new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      key: "s",
    });
    document.activeElement.dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(shortcutHandled, false);
  await page.locator("#rules-base").selectOption("ocr");
  await page.locator("#rules-text").fill("keyword: show");
  await page.locator("#rule-picker").setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{"),
  });
  await page.locator("#rules-error").waitFor();
  assert.equal(await page.locator("#rules-name").inputValue(), "Tutorial");
  assert.equal(await page.locator("#rules-text").inputValue(), "keyword: show");
  await page.getByRole("button", { name: "Save rules", exact: true }).click();
  await page.locator("#rules").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#delete-rules").click();
  await page.reload();
  assert.equal(await page.locator("#dialect").inputValue(), "ocr");
  assert.equal(await page.locator("#dialect option").filter({ hasText: "Tutorial" }).count(), 0);
  await context.close();
});

test("desktop errors and a cancelled save retain the draft", async () => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    globalThis.__TAURI__ = {
      core: {
        invoke: async (command) => {
          if (command === "save_file") return null;
          if (command === "copy_formatted") throw new Error("Clipboard unavailable");
          throw new Error("Unexpected desktop command");
        },
      },
    };
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator("#source").fill('OUTPUT "keep this"');
  await page.locator("#copy").click();
  await page.locator("#status").filter({ hasText: "Clipboard unavailable" }).waitFor();
  await page.keyboard.press("Control+s");
  await page.reload();
  await page.locator("#restore-draft").click();
  assert.equal(await page.locator("#source").inputValue(), 'OUTPUT "keep this"');
  await context.close();
});

test("the split editor resizes and keeps controls available at compact widths", async () => {
  const page = await browser.newPage({ viewport: { width: 1080, height: 660 } });
  await page.goto(url);
  const divider = page.getByRole("separator", { name: "Source pane width" });
  const sourcePane = page.locator("#editor-pane");
  const width = async () => (await sourcePane.boundingBox()).width;
  assert.equal(await width(), 540);
  await divider.press("ArrowRight");
  assert((await width()) > 540);
  await divider.press("Enter");
  assert.equal(await width(), 540);
  await divider.hover();
  await page.mouse.down();
  await page.mouse.move(400, 240);
  await page.mouse.up();
  assert(Math.abs((await width()) - 400) < 6);
  await divider.dblclick();
  assert.equal(await width(), 540);
  for (const layout of ["edit", "view", "split"]) {
    await page.locator('[data-layout="' + layout + '"]').click();
    assert.equal(await page.locator("#source").isVisible(), layout !== "view");
    assert.equal(await page.locator("#preview").isVisible(), layout !== "edit");
    assert.equal(await divider.isVisible(), layout === "split");
  }
  await page.locator("#dialect").selectOption("structured");
  await page.locator("#output-palette").selectOption("print");
  await page.locator("#source").selectText();
  for (const size of [900, 700, 616, 390, 320]) {
    await page.setViewportSize({ width: size, height: 640 });
    assert.equal(await divider.isVisible(), size > 615);
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    for (const id of ["open", "save", "export", "copy", "rules", "dialect", "copy-selection"]) {
      await page.locator("#" + id).click({ trial: true, timeout: 5000 });
    }
  }
  await page.close();
});

test("dialog actions keep their accent colour in both appearances", async () => {
  const page = await browser.newPage();
  await page.goto(url);
  await page.locator("#rules").click();
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const button of await page.locator("dialog .primary").all()) {
      const colours = await button.evaluate((element) => {
        const style = getComputedStyle(element);
        return [
          style.backgroundColor,
          style.color,
          getComputedStyle(document.getElementById("copy")).backgroundColor,
        ];
      });
      assert.notEqual(colours[0], colours[1]);
      assert.equal(colours[0], colours[2]);
    }
  }
  await page.close();
});

test("saved themes survive offline reloads and copies can be edited independently", async () => {
  const page = await browser.newPage({ offline: true });
  await page.goto(pathToFileURL(documentPath).href);
  const menu = page.locator("#output-palette");
  const customise = page.locator("#customise");
  const save = page.getByRole("button", { name: "Save theme", exact: true });
  const keyword = page.locator("#preview .code-keyword").first();
  const colour = () => keyword.evaluate((element) => getComputedStyle(element).color);

  await menu.selectOption("xcode-dark");
  await customise.click();
  assert.equal(await page.locator("#theme-base").inputValue(), "xcode-dark");
  await page.locator("#theme-name").fill("Lecture notes");
  await page.locator("#theme-size").fill("19");
  await page.locator("#colour-keyword").fill("#33bb77");
  await save.click();
  await page.reload();
  const original = await menu.inputValue();
  assert.equal(await page.locator("#output-palette option:checked").textContent(), "Lecture notes");
  assert.equal(await colour(), "rgb(51, 187, 119)");
  assert.equal(await keyword.evaluate((element) => getComputedStyle(element).fontSize), "19px");

  await customise.click();
  await page.locator("#theme-duplicate").click();
  await page.locator("#theme-name").fill("Revision");
  await page.locator("#colour-keyword").fill("#aabbcc");
  await save.click();
  assert.equal(await colour(), "rgb(170, 187, 204)");
  await customise.click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#theme-delete").click();
  await page.reload();
  assert.equal(await menu.locator("option").filter({ hasText: "Revision" }).count(), 0);
  await menu.selectOption(original);
  assert.equal(await colour(), "rgb(51, 187, 119)");
  await page.close();
});

async function exportDocument(page, format) {
  await page.locator("#export-format").selectOption(format);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#export").click(),
  ]);
  assert(file.suggestedFilename().endsWith("." + format));
  return readFile(await file.path());
}

test("HTML exports escape source markup and clipboard code stays plain text", async () => {
  const page = await browser.newPage({ permissions: ["clipboard-read", "clipboard-write"] });
  await page.goto(url);
  const text = 'OUTPUT "<script>alert(1)</script> & α"';
  await page.locator("#source").fill(text);
  await page.locator("#output-palette").selectOption("xcode-dark");
  const html = (await exportDocument(page, "html")).toString();
  const result = await page.evaluate((markup) => {
    const doc = new DOMParser().parseFromString(markup, "text/html");
    return { scripts: doc.scripts.length, body: doc.body.textContent.trim() };
  }, html);
  assert.match(html, /Content-Security-Policy.*default-src 'none'/);
  assert.equal(result.scripts, 0);
  assert.equal(result.body, text);
  assert.match(html, /#ff7ab2/i);
  assert.equal((await exportDocument(page, "txt")).toString(), text);

  for (const format of ["markup", "rtfcode", "txt"]) {
    await page.locator("#copy-format").selectOption(format);
    await page.evaluate(() => navigator.clipboard.writeText("waiting"));
    await page.locator("#copy").click();
    await page.waitForFunction(async () => (await navigator.clipboard.readText()) !== "waiting");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    if (format === "markup") {
      assert.match(copied, /&lt;script&gt;/);
      assert.match(copied, /#ff7ab2/i);
    } else if (format === "rtfcode") {
      assert(copied.startsWith("{\\rtf1"));
      assert(copied.includes("\\red255\\green122\\blue178"));
    } else {
      assert.equal(copied, text);
    }
  }
  await page.close();
});

test("PNG export renders the document while Copy Selection renders just the excerpt", async () => {
  const page = await browser.newPage({ permissions: ["clipboard-read", "clipboard-write"] });
  await page.goto(url);
  await page.locator("#source").fill('OUTPUT "α ← 😀"\nOUTPUT 42');
  await page.locator("#output-palette").selectOption("xcode-dark");
  const file = await exportDocument(page, "png");
  assert.equal(file.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  // the PNG header stores the width and height in big-endian order
  const fullHeight = file.readUInt32BE(20);
  await page.evaluate(() => navigator.clipboard.writeText("waiting"));
  await page.locator("#copy-format").selectOption("png");
  await page.locator("#source").evaluate((element) => element.setSelectionRange(0, 6));
  await page.locator("#copy-selection").click();
  await page.waitForFunction(async () => {
    const [item] = await navigator.clipboard.read();
    return item?.types.includes("image/png");
  });
  const excerpt = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const image = await createImageBitmap(await item.getType("image/png"));
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const corner = context.getImageData(0, 0, 1, 1);
    return { height: image.height, background: Array.from(corner.data) };
  });
  assert(excerpt.height > 0 && excerpt.height < fullHeight);
  assert.deepEqual(excerpt.background, [41, 42, 48, 255]);
  await page.close();
});

test("desktop clipboard commands receive real RTF and PNG payloads", async () => {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.calls = {};
    window.__TAURI__ = {
      core: {
        async invoke(command, args) {
          window.calls[command] = args;
        },
      },
    };
  });
  await page.goto(url);
  await page.locator("#source").fill("OUTPUT 42");
  await page.locator("#copy-format").selectOption("rtf");
  await page.locator("#copy").click();
  await page.waitForFunction(() => window.calls.copy_rtf);
  const rich = await page.evaluate(() => window.calls.copy_rtf);
  assert.equal(rich.text, "OUTPUT 42");
  assert(rich.rtf.startsWith("{\\rtf1"));
  await page.locator("#copy-format").selectOption("png");
  await page.locator("#copy").click();
  await page.waitForFunction(() => window.calls.copy_image);
  const png = await page.evaluate(() => window.calls.copy_image.png);
  assert.equal(Buffer.from(png, "base64").subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  await page.close();
});

async function command(page, id) {
  await page.locator("#commands").click();
  await page
    .locator('[data-command="' + id + '"]')
    .first()
    .click();
}

test("tab recovery preserves independent edits and switching keeps the selected dialect", async () => {
  const page = await browser.newPage();
  await page.goto(url);
  const source = page.locator("#source");
  await source.fill("OUTPUT 23");
  await command(page, "tabs");
  await source.fill("print(45)");
  await page.locator("#dialect").selectOption("ocr");
  await page.locator("#tabs button[aria-pressed]").first().click();
  assert.equal(await source.inputValue(), "OUTPUT 23");
  assert.equal(await page.locator("#dialect").inputValue(), "cambridge");
  await page.reload();
  await page.locator("#restore-draft").click();
  assert.equal(await source.inputValue(), "OUTPUT 23");
  await page.locator("#tabs button[aria-pressed]").last().click();
  assert.equal(await source.inputValue(), "print(45)");
  assert.equal(await page.locator("#dialect").inputValue(), "ocr");
  await page.close();
});

test("dropped files keep unsaved work and recent copies can be cleared", async () => {
  const page = await browser.newPage();
  await page.goto(url);
  await page.locator("#source").fill("draft");
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["OUTPUT 3"], "drop.txt"));
    window.dispatchEvent(new DragEvent("drop", { dataTransfer, cancelable: true }));
  });
  await page.getByText("drop.txt", { exact: true }).first().waitFor();
  assert.equal(await page.locator("#source").inputValue(), "OUTPUT 3");
  await command(page, "recent");
  assert.equal(await page.locator("#tabs button[aria-pressed]").count(), 3);
  await command(page, "clear-recent");
  assert.equal(await page.evaluate(() => localStorage.getItem("prettyprint.recent.v1")), null);
  await page.close();
});

test("commands, settings, search and smart editing work in the offline editor", async () => {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(documentPath).href);
  await page.keyboard.press("Control+k");
  await page.locator("#query").fill("settings…");
  await page.keyboard.press("Enter");
  await page.locator('[data-pref="lines"]').uncheck();
  await page.locator("#sync-scroll").uncheck();
  await page.locator("#done").click();
  assert(await page.locator("#source-lines").isHidden());
  await command(page, "focus");
  assert(await page.locator("#commands").isHidden());
  await page.keyboard.press("Escape");
  await command(page, "tools");
  await page.locator("#smart-complete").check();
  await page.locator("#smart-done").click();
  await page.locator("#source").fill("IF count THEN");
  await page.locator("#source").press("Enter");
  assert.match(await page.locator("#source").inputValue(), /ENDIF/);
  await page.keyboard.press("Control+f");
  await page.locator("#smart-query").fill("count");
  await page.locator("#smart-replacement").fill("total");
  await page.locator("#smart-all").click();
  assert.match(await page.locator("#source").inputValue(), /total/);
  await page.close();
});

test("gallery, image options, all new document formats and print use the active editor", async () => {
  const page = await browser.newPage();
  await page.goto(url);
  await command(page, "gallery");
  assert((await page.locator("#theme-cards button").count()) >= 11);
  await page.keyboard.press("Escape");
  await command(page, "images");
  await page.locator('#image-settings [name="frame"]').check();
  await page.locator('#image-settings [name="title"]').fill("Report");
  await page.locator('#image-settings button[type="submit"]').click();
  await page.locator("#source").fill("OUTPUT 1234");
  assert.match((await exportDocument(page, "svg")).toString(), /Report/);
  assert.match((await exportDocument(page, "md")).toString(), /OUTPUT 1234/);
  assert.match((await exportDocument(page, "tex")).toString(), /1234/);
  assert.equal((await exportDocument(page, "docx")).readUInt32LE(0), 0x04034b50);
  await page.evaluate(() => {
    window.print = () => {
      window.printed = document.querySelector("#print-document").textContent;
    };
  });
  await command(page, "print");
  assert.equal(await page.evaluate(() => window.printed), "OUTPUT 1234");
  await page.close();
});

test("installed web editor reopens offline with a worker and complete highlighting", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  const text = "OUTPUT 42\n".repeat(15000) + "OUTPUT 888";
  const worker = page.waitForEvent("worker");
  await page
    .locator("#file-picker")
    .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from(text) });
  await worker;
  await page.waitForFunction(() =>
    document.querySelector("#preview").textContent.endsWith("OUTPUT 888"),
  );
  await page.locator("#source").evaluate((field) => (field.scrollTop = field.scrollHeight));
  await page.waitForFunction(() =>
    document.querySelector("#preview [data-start]:last-child .code-keyword"),
  );
  assert((await page.locator("#preview .code-keyword").count()) < 2000);
  await context.close();
});

test("the native menu opens preferences and checks the public release only on request", async () => {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.calls = [];
    window.__TAURI__ = {
      core: {
        invoke: async (name) => {
          window.calls.push(name);
          return name === "installed_version" ? "3.0.0" : "3.1.0";
        },
      },
    };
  });
  await page.goto(url);
  assert.deepEqual(await page.evaluate(() => window.calls), []);
  for (const detail of ["preferences", "updates", "fullscreen"]) {
    await page.evaluate(
      (detail) => window.dispatchEvent(new CustomEvent("prettyprint-command", { detail })),
      detail,
    );
  }
  await page.getByText("PrettyPrint 3.1.0 is available on GitHub Releases.").waitFor();
  assert.deepEqual(await page.evaluate(() => window.calls), [
    "open_preferences",
    "check_updates",
    "installed_version",
    "toggle_fullscreen",
  ]);
  await page.close();
});

test("trace table follows the selected line and keeps its own snapshot per tab", async () => {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (text) => {
          window.copiedTrace = text;
        },
      },
    });
  });
  await page.goto(pathToFileURL(documentPath).href);
  await page.locator("#source").fill("total ← 0\nINPUT x\ntotal ← total + x\nOUTPUT total");
  await command(page, "trace");
  assert.equal(await page.locator("#trace-columns").inputValue(), "total, x");
  const values = page.locator("#trace-values input");
  await values.first().fill("0");
  await page.locator("#trace-add").click();
  await values.last().fill("4");
  await page.locator("#trace-add").click();
  await page.locator("#trace-undo").click();
  assert.equal(await values.last().inputValue(), "4");
  await page.locator("#trace-add").click();
  await page.locator("#trace-lines button").last().click();
  await page.locator("#trace-output").fill("4");
  await page.locator("#trace-add").click();
  await page.locator("#trace-copy").click();
  assert.match(await page.evaluate(() => window.copiedTrace), /3\t4\t0\t4\t4/);
  const pending = page.waitForEvent("download");
  await page.locator("#trace-save").click();
  const downloaded = await pending;
  assert.equal(downloaded.suggestedFilename(), "Trace.md");
  assert.match(await readFile(await downloaded.path(), "utf8"), /\| 3 \| 4 \| 0 \| 4 \| 4 \|/);
  await page.locator("#trace-done").click();
  await page.locator("#source").fill("OUTPUT 9");
  await command(page, "tools");
  await page.locator("#smart-trace").click();
  assert(await page.locator("#trace-stale").isVisible());
  assert.equal(await page.locator("#trace-body tr").count(), 3);
  await page.keyboard.press("Escape");
  await command(page, "tabs");
  await page.locator("#source").fill("INPUT other");
  await command(page, "trace");
  assert.equal(await page.locator("#trace-columns").inputValue(), "other");
  assert.equal(await page.locator("#trace-body tr").count(), 0);
  await page.close();
});

test("separate windows recover, skip and discard only the chosen draft", async () => {
  const context = await browser.newContext();
  const first = await context.newPage();
  const second = await context.newPage();
  await Promise.all([first.goto(url), second.goto(url)]);
  await first.locator("#source").fill("OUTPUT 11");
  await second.locator("#source").fill("OUTPUT 222");
  await second.waitForFunction(
    () =>
      Object.keys(localStorage).filter((key) => key.startsWith("prettyprint.draft.v2.")).length ===
      2,
  );
  await second.reload();
  await second.locator("#skip-draft").click();
  assert.equal(await second.locator("#source").inputValue(), "");
  await second.reload();
  const picker = second.locator("#draft-picker");
  assert.equal(await picker.locator("option").count(), 2);
  const label = await picker.locator("option").filter({ hasText: "10 characters" }).textContent();
  await picker.selectOption({ label });
  await second.locator("#discard-draft").click();
  await second.locator("#restore-draft").click();
  assert.equal(await second.locator("#source").inputValue(), "OUTPUT 11");
  await context.close();
});

test("copy for report overrides raw RTF for a range without changing preferences", async () => {
  const page = await browser.newPage({ permissions: ["clipboard-read", "clipboard-write"] });
  await page.goto(url);
  const source = page.locator("#source");
  const text = "INPUT n\nIF n > 0 THEN\n  OUTPUT n\nENDIF";
  await source.fill(text);
  await page.locator("#copy-format").selectOption("rtfcode");
  await page.locator("#position").click();
  const range = page.locator("#jump-range");
  await range.fill("3-9");
  await range.press("Enter");
  assert.equal(await range.evaluate((field) => field.validity.valid), false);
  await range.fill("2–3");
  await range.press("Enter");
  await command(page, "copy");
  await page.getByText("Copied formatted text", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "IF n > 0 THEN\n  OUTPUT n",
  );
  assert(
    await page.evaluate(async () =>
      (await navigator.clipboard.read())[0].types.includes("text/html"),
    ),
  );
  assert.equal(await page.locator("#copy-format").inputValue(), "rtfcode");
  assert.equal(await source.inputValue(), text);
  await page.close();
});

test("line navigation and selection export use only the chosen lines of a large source", async () => {
  const page = await browser.newPage();
  await page.goto(url);
  const source = page.locator("#source");
  const text = "OUTPUT 12345\n".repeat(4000) + 'OUTPUT "α"\nOUTPUT "😀"\nOUTPUT 0';
  await page.locator("#file-picker").setInputFiles({
    name: "lesson.pseudo",
    mimeType: "text/plain",
    buffer: Buffer.from(text),
  });
  await page.waitForFunction(() => document.querySelector("#preview").textContent.includes("α"));
  await page.locator('[data-layout="view"]').click();
  await page.keyboard.press("Control+g");
  await page.locator("#jump-range").fill("4001");
  await page.locator("#jump-range").press("Enter");
  assert.equal(await source.evaluate((el) => el.selectionStart), text.indexOf('OUTPUT "α"'));
  assert(await source.evaluate((el) => el.scrollTop > 0));
  await command(page, "go-to-line");
  await page.locator("#jump-range").fill("4001-4002");
  await page.locator("#jump-range").press("Enter");
  for (const kind of ["txt", "html", "svg", "rtf", "docx", "md", "tex", "png"]) {
    await page.locator("#export-format").selectOption(kind);
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      kind === "txt" ? page.keyboard.press("Control+Shift+e") : command(page, "export-selection"),
    ]);
    assert.equal(file.suggestedFilename(), "lesson-lines-4001-4002." + kind);
    const data = await readFile(await file.path());
    if (kind === "txt") assert.equal(data.toString(), 'OUTPUT "α"\nOUTPUT "😀"');
    if (kind === "png") assert.equal(data.readUInt32BE(), 0x89504e47);
    else if (kind === "docx") assert.equal(data.readUInt32LE(), 0x04034b50);
    else {
      assert(!data.toString().includes("12345"));
      assert(data.toString().includes("OUTPUT"));
    }
  }
  assert.equal(await source.inputValue(), text);
  await page.close();
});

test("custom PNG page length exports numbered pages and leaves SVG continuous", async () => {
  const page = await browser.newPage();
  await page.goto(url);
  await page.locator("#source").fill("OUTPUT 1\nOUTPUT 2\nOUTPUT 3");
  await command(page, "images");
  await page.locator('[name="linesPerPage"]').fill("2");
  await page.locator('#image-settings button[type="submit"]').click();
  await page.locator("#export-format").selectOption("png");
  const [archive] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#export").click(),
  ]);
  assert.match(archive.suggestedFilename(), /\.zip$/);
  const data = await readFile(await archive.path());
  assert(data.includes("Page-001.png") && data.includes("Page-002.png"));
  assert(!data.includes("Page-003.png"));
  assert.equal((await exportDocument(page, "svg")).toString().match(/OUTPUT/g).length, 3);
  await page.close();
});

test("the desktop trace uses the native plain-text clipboard and preserves negative values", async () => {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.__TAURI__ = {
      core: {
        invoke: async (command, payload) => {
          if (command === "copy_text") window.traceClipboard = payload.text;
        },
      },
    };
  });
  await page.goto(url);
  await page.locator("#source").fill("INPUT x");
  await command(page, "trace");
  await page.locator("#trace-values input").fill("-42");
  await page.locator("#trace-output").fill("=SUM(A1:A4)");
  await page.locator("#trace-add").click();
  await page.locator("#trace-copy").click();
  assert.equal(
    await page.evaluate(() => window.traceClipboard),
    "Step\tLine\tx\tOutput\n1\t1\t-42\t'=SUM(A1:A4)\n",
  );
  await page.close();
});
