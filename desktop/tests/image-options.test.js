import test from "node:test";
import assert from "node:assert/strict";
import { imageSettings, pngPages, renderPng, renderSvg } from "../ui/image.js";
import { presets } from "../ui/themes.js";

function stubCanvas(t) {
  const output = [];
  globalThis.document = {
    createElement() {
      const text = [];
      return {
        getContext() {
          return {
            measureText(part) {
              return { width: part.length * 7 };
            },
            fillText(part) {
              text.push(part);
            },
            scale() {},
            fillRect() {},
          };
        },
        toBlob(resolve) {
          output.push({ text, width: this.width, height: this.height });
          resolve(new Blob(["sample"]));
        },
      };
    },
  };
  t.after(() => delete globalThis.document);
  return output;
}

test("image settings discard malformed colours and constrain sizes", () => {
  assert.deepEqual(
    imageSettings({ radius: -1, padding: 300, scale: 6, start: "url(x)", end: 123, title: {} }),
    imageSettings(),
  );
  assert.equal(imageSettings({ padding: 0 }).padding, 0);
});

test("SVG shares typography and escapes user titles and content", (t) => {
  stubCanvas(t);
  const theme = { ...presets[0], styles: { keyword: { italic: true, underline: true } } };
  const svg = renderSvg(
    [{ role: "keyword", text: '<script> & "hello" 😀' }],
    theme,
    imageSettings({
      title: "</text><script>",
      frame: true,
      radius: 14,
      background: "gradient",
      numbers: true,
    }),
  );
  assert(!svg.includes("<script>"));
  assert.match(svg, /&lt;script&gt; &amp; &quot;hello&quot; 😀/);
  assert.match(svg, /font-style="italic" text-decoration="underline"/);
  assert.match(svg, /linearGradient/);
  assert.equal(svg.match(/<circle /g).length, 3);
  assert.match(svg, /rx="14"/);
});

test("split pages preserve every line, continuous numbering and selected scale", async (t) => {
  const output = stubCanvas(t);
  const options = imageSettings({ scale: 3, numbers: true, padding: 0 });
  const rows = Array.from({ length: 260 }, (_, i) => "example-" + i);
  const runs = [{ role: "plain", text: rows.join("\r\n") }];
  await assert.rejects(renderPng(runs, presets[0], options), /Export PNG/);
  const pages = await Array.fromAsync(pngPages(runs, presets[0], options));
  assert(pages.length >= 3);
  assert.deepEqual(
    output.flatMap((page) => page.text),
    rows.flatMap((row, i) => [String(i + 1), row]),
  );
  for (const page of output) {
    assert.equal(page.width % 3, 0);
    assert(page.height <= 8192);
    assert(page.width * page.height <= 8_000_000);
  }
});
