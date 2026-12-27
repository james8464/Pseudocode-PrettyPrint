import test from "node:test";
import assert from "node:assert/strict";
import { imageSettings, pngPages, previewImage, renderPng, renderSvg } from "../ui/image.js";
import { presets } from "../ui/themes.js";

function stubCanvas(t, measured = []) {
  const output = [];
  globalThis.document = {
    createElement() {
      const text = [];
      return {
        getContext() {
          return {
            measureText(part) {
              measured.push(part);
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
  for (const linesPerPage of [0, -1, 1.5, 1000, "10"]) {
    assert.equal(imageSettings({ linesPerPage }).linesPerPage, null);
  }
});

test("SVG checks the theme and falls back to plain text for unknown roles", (t) => {
  stubCanvas(t);
  const theme = {
    ...presets[0],
    size: '12" extra="',
    background: 'invalid" extra="',
    colours: { plain: 'invalid" extra="' },
  };
  const svg = renderSvg([{ role: "constructor", text: "hi" }], theme, { title: "A & B" });
  assert.doesNotMatch(svg, /extra=|undefined|NaN|function Object/);
  assert.ok(svg.includes('fill="' + presets[0].colours.plain + '"'));
  assert.match(svg, /<title>A &amp; B<\/title>/);
});

test("an impossible PNG archive fails before the first page is drawn", async (t) => {
  const output = stubCanvas(t);
  const runs = [{ role: "plain", text: "a\n".repeat(500) }];
  const pages = pngPages(runs, presets[0], { linesPerPage: 1 });
  await assert.rejects(pages.next(), /Too many images/);
  assert.equal(output.length, 0);
});

test("the preview stops measuring once it detects a second page", (t) => {
  const measured = [];
  stubCanvas(t, measured);
  const runs = [{ role: "plain", text: "a\nb\nc\nd\ne" }];
  const preview = previewImage(runs, presets[0], { linesPerPage: 2 });
  assert.equal(preview.multiple, true);
  assert.ok(measured.includes("b"));
  assert.ok(!measured.includes("d"));
});

test("a PNG line limit splits files but preserves the clipboard and SVG", async (t) => {
  const output = stubCanvas(t);
  const options = imageSettings({ linesPerPage: 2, numbers: true });
  const runs = [{ role: "plain", text: "a\nb\n\nd\ne" }];
  const theme = presets[0];
  const preview = previewImage(runs, theme, options);
  assert.equal(preview.multiple, true);
  const pages = await Array.fromAsync(pngPages(runs, theme, options));
  assert.equal(pages.length, 3);
  assert.equal(preview.canvas.height, output[0].height);
  assert.deepEqual(output.map((page) => page.text), [
    ["1", "a", "2", "b"],
    ["3", "4", "d"],
    ["5", "e"],
  ]);
  await renderPng(runs, theme, options);
  assert.deepEqual(output[3].text, output.slice(0, 3).flatMap((page) => page.text));
  assert.match(renderSvg(runs, theme, options), />e<\/text>/);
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
