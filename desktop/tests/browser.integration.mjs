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
