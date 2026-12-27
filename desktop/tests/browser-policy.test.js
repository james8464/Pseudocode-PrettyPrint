import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("hosted and downloaded editors allow only the bundled script and stylesheet", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "prettyprint-policy-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const build = async (name) => {
    const output = join(directory, name);
    execFileSync(process.execPath, ["scripts/build-browser.mjs", output], {
      cwd: new URL("../", import.meta.url),
    });
    return readFile(output, "utf8");
  };
  const html = await build("index.html");
  assert.equal(await build("PrettyPrint.html"), html);

  // resources appearing before the meta tag would escape its restrictions
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(policy);
  assert.ok(policy.index < html.search(/<(link|style|script)\b/));
  const directives = policy[1].split("; ");
  assert.ok(directives.includes("default-src 'none'"));
  assert.ok(directives.includes("base-uri 'none'"));
  assert.ok(directives.includes("form-action 'none'"));
  assert.ok(directives.includes("connect-src 'self'"));
  assert.ok(directives.includes("worker-src 'self' blob:"));
  assert.ok(directives.includes("manifest-src 'self'"));

  for (const tag of ["script", "style"]) {
    const contents = html.split("<" + tag + ">");
    assert.equal(contents.length, 2);
    const text = contents[1].split("</" + tag + ">")[0].replace(/\r\n?/g, "\n");
    const digest = createHash("sha256").update(text).digest("base64");
    assert.ok(directives.includes(`${tag}-src 'sha256-${digest}'`));
  }
});
