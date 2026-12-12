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
const server = createServer((request, response) => {
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end(document);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();

test.after(async () => {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
  await rm(temporaryDirectory, { force: true, recursive: true });
});

test("the offline download works and the editor recovers or discards drafts", async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(pathToFileURL(documentPath).href);
  assert.equal(await page.locator("#ai").isHidden(), true);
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

test("users can create an offline rule set and reuse reviewed AI rules", async () => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    globalThis.__TAURI__ = { core: { invoke: async command => {
      if (command === "classify") {
        return { untilDone: "keyword", accidentalMarkup: "<b>" };
      }
      throw new Error(`Unexpected command ${command}`);
    } } };
  });
  const page = await context.newPage();
  await page.goto(url);

  await page.locator("#rules").click();
  await page.locator("#rules-name").fill("Class rules");
  await page.locator("#rules-text").fill("keyword: say");
  await page.getByRole("button", { name: "Save rules", exact: true }).click();
  await page.locator("#source").fill('say "hi"');
  assert.equal(await page.locator("#preview .code-keyword").textContent(), "say");

  await page.locator("#source").fill("untilDone");
  await page.locator("#ai").click();
  await page.locator("#model").fill("fixture");
  await page.locator("#key").fill("secret-test-key");
  await page.getByRole("button", { name: "Highlight", exact: true }).click();
  await page.locator("#save-ai-rules").click();
  assert.match(await page.locator("#rules-text").inputValue(), /keyword: say, untilDone/);
  assert(!(await page.locator("#rules-text").inputValue()).includes("accidentalMarkup"));
  await page.locator("#rules-name").fill("Reviewed rules");
  await page.getByRole("button", { name: "Save rules", exact: true }).click();
  await page.reload();
  await page.locator("#restore-draft").click();
  assert.equal(await page.locator("#dialect option:checked").textContent(), "Reviewed rules");
  assert.equal(await page.locator("#preview .code-keyword").textContent(), "untilDone");
  assert.equal(await page.evaluate(() =>
    Object.values(localStorage).some(value => value.includes("secret-test-key")),
  ), false);
  await context.close();
});

test("an older restore or discard prompt leaves a newer draft available", async () => {
  const context = await browser.newContext();
  const writer = await context.newPage();
  await writer.goto(url);
  await writer.locator("#source").fill("OUTPUT 1");
  const draftKey = "prettyprint.draft.v1";
  await writer.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.text === "OUTPUT 1",
    draftKey);

  const restore = await context.newPage();
  const discard = await context.newPage();
  await restore.goto(url);
  await discard.goto(url);
  await restore.locator("#draft-dialog").waitFor({ state: "visible" });
  await discard.locator("#draft-dialog").waitFor({ state: "visible" });

  await writer.locator("#source").fill("OUTPUT 2");
  await writer.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.text === "OUTPUT 2",
    draftKey);
  await restore.locator("#restore-draft").click();
  assert.equal(await restore.locator("#source").inputValue(), "OUTPUT 1");
  await discard.locator("#discard-draft").click();
  assert.equal(await discard.evaluate(key => JSON.parse(localStorage.getItem(key))?.text,
    draftKey), "OUTPUT 2");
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
  const profile = { version: 1, name: "Shared class", base: "general", rules: { RepeatUntil: "keyword" } };
  await page.locator("#rules").click();
  await page.locator("#rule-picker").setInputFiles({
    name: "class.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(profile)),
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
  await source.evaluate(element => element.setSelectionRange(0, 11));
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
  await page.evaluate(value => navigator.clipboard.writeText(value), text);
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
    await page.waitForFunction(expected => document.querySelector("#preview").textContent.startsWith(expected) &&
      document.querySelector("#preview").textContent.trimEnd().length === expected.trimEnd().length, value);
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
  await page.waitForFunction(value => document.querySelector("#source").value === value, original);
  assert.equal(await page.locator("#file-name").textContent(), "lesson.pseudo");

  const edited = original + "\nOUTPUT 42";
  await source.fill(edited);
  await page.waitForFunction(() => localStorage.getItem("prettyprint.draft.v1") !== null);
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
  assert.equal(await page.evaluate(() =>
    JSON.parse(localStorage.getItem("prettyprint.draft.v1")).text), edited);

  const [plain] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Meta+s"),
  ]);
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
      name: "invalid.txt", mimeType: "text/plain", buffer: bytes,
    });
    await page.locator("#status").filter({ hasText: message }).waitFor();
    assert.equal(await page.locator("#source").inputValue(), initial);
  }

  await page.locator("#source").fill("OUTPUT 23");
  page.once("dialog", dialog => dialog.dismiss());
  await page.locator("#clear").click();
  assert.equal(await page.locator("#source").inputValue(), "OUTPUT 23");
  page.once("dialog", dialog => dialog.accept());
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
      bubbles: true, cancelable: true, ctrlKey: true, key: "s",
    });
    document.activeElement.dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(shortcutHandled, false);
  await page.locator("#rules-base").selectOption("ocr");
  await page.locator("#rules-text").fill("keyword: show");
  await page.locator("#rule-picker").setInputFiles({
    name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{"),
  });
  await page.locator("#rules-error").waitFor();
  assert.equal(await page.locator("#rules-name").inputValue(), "Tutorial");
  assert.equal(await page.locator("#rules-text").inputValue(), "keyword: show");
  await page.getByRole("button", { name: "Save rules", exact: true }).click();
  await page.locator("#rules").click();
  page.once("dialog", dialog => dialog.accept());
  await page.locator("#delete-rules").click();
  await page.reload();
  assert.equal(await page.locator("#dialect").inputValue(), "ocr");
  assert.equal(await page.locator("#dialect option").filter({ hasText: "Tutorial" }).count(), 0);
  await context.close();
});

test("desktop errors and a cancelled save retain the draft and clear the API key", async () => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    globalThis.__TAURI__ = { core: { invoke: async command => {
      if (command === "save_file") return null;
      if (command === "copy_formatted") throw new Error("Clipboard unavailable");
      if (command === "classify") throw new Error("Provider unavailable");
      throw new Error("Unexpected desktop command");
    } } };
  });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator("#source").fill('OUTPUT "keep this"');
  await page.locator("#copy").click();
  await page.locator("#status").filter({ hasText: "Clipboard unavailable" }).waitFor();
  await page.locator("#ai").click();
  await page.locator("#model").fill("fixture");
  await page.locator("#key").fill("temporary-test-key");
  await page.getByRole("button", { name: "Highlight", exact: true }).click();
  await page.locator("#status").filter({ hasText: "Provider unavailable" }).waitFor();
  assert.equal(await page.locator("#key").inputValue(), "");
  assert.equal(await page.locator("#ai").isDisabled(), false);
  await page.keyboard.press("Control+s");
  await page.reload();
  await page.locator("#restore-draft").click();
  assert.equal(await page.locator("#source").inputValue(), 'OUTPUT "keep this"');
  assert.equal(await page.evaluate(() =>
    Object.values(localStorage).some(value => value.includes("temporary-test-key"))), false);
  await context.close();
});
