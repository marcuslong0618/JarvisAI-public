import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "../../..");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-viz-test-"));

execFileSync(
  path.join(webRoot, "node_modules/.bin/tsc"),
  [
    "--target",
    "ES2022",
    "--module",
    "ES2022",
    "--moduleResolution",
    "bundler",
    "--outDir",
    outDir,
    path.join(here, "htmlSanitizer.ts"),
    path.join(here, "parser.ts"),
  ],
  { stdio: "inherit" },
);

const { sanitizeJarvisHtml, JARVIS_UI_CSP } = await import(
  pathToFileURL(path.join(outDir, "htmlSanitizer.js")).href
);
const { parseMessageContent } = await import(
  pathToFileURL(path.join(outDir, "parser.js")).href
);

test("sanitizeJarvisHtml strips scripts, event handlers, external links, and preserves data:image", () => {
  const dirty = `
    <div onclick="alert(1)" onload=evil()>
      <script>fetch('https://evil.test')</script>
      <iframe src="https://evil.test"></iframe>
      <a href="https://example.com" style="background:url('https://evil.test/a.png')">外链</a>
      <img src="data:image/png;base64,iVBORw0KGgo=" alt="ok" />
      <a href="javascript:alert(2)">bad</a>
    </div>
  `;
  const clean = sanitizeJarvisHtml(dirty);
  assert.equal(clean.toLowerCase().includes("<script"), false);
  assert.equal(clean.toLowerCase().includes("<iframe"), false);
  assert.equal(clean.toLowerCase().includes("onclick"), false);
  assert.equal(clean.toLowerCase().includes("onload"), false);
  assert.equal(clean.includes("https://evil.test"), false);
  assert.equal(clean.includes("https://example.com"), false);
  assert.equal(clean.toLowerCase().includes("javascript:"), false);
  assert.equal(clean.includes("data:image/png;base64,iVBORw0KGgo="), true);
  assert.equal(JARVIS_UI_CSP.includes("script-src 'none'"), true);
});

test("parseMessageContent parses jarvis-viz, jarvis-ui, code, and unclosed streaming fences", () => {
  const md = [
    "前言说明",
    "",
    "```jarvis-viz",
    '{"type":"metric_grid","items":[{"label":"花费","value":"$1.20"}]}',
    "```",
    "",
    "```jarvis-ui",
    "<div>hello</div>",
  ].join("\n");

  const segs = parseMessageContent(md);
  assert.equal(segs.length, 3);
  assert.equal(segs[0].kind, "markdown");
  assert.equal(segs[1].kind, "viz");
  assert.equal(segs[1].streaming, false);
  assert.equal(segs[1].data?.type, "metric_grid");
  assert.equal(segs[2].kind, "ui");
  assert.equal(segs[2].streaming, true);
});
