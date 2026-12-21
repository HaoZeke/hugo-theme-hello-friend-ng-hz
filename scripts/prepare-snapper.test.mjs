import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  annotate,
  parseCli,
  prepare,
  skipClasses,
  skipTags,
} from "./prepare-snapper.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sembrPath = join(here, "..", "assets", "js", "sembr.js");

function parseMockHtml(html) {
  const root = { nodeName: "#document", childNodes: [] };
  const stack = [root];
  const tokenRe = /<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  const attrRe = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  const voidTags = new Set(["br", "hr", "img", "input", "meta", "link"]);
  let match;
  while ((match = tokenRe.exec(html))) {
    const parent = stack[stack.length - 1];
    if (match[1]) {
      const closing = match[1].toLowerCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === closing) {
          stack.length = i;
          break;
        }
      }
    } else if (match[2]) {
      const tagName = match[2].toLowerCase();
      const rawAttrs = match[3] || "";
      const selfClosing = rawAttrs.trim().endsWith("/") || voidTags.has(tagName);
      const attrs = [];
      let attrMatch;
      attrRe.lastIndex = 0;
      while ((attrMatch = attrRe.exec(rawAttrs))) {
        if (attrMatch[1] === "/") continue;
        attrs.push({
          name: attrMatch[1].toLowerCase(),
          value: attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "",
        });
      }
      const node = {
        nodeName: tagName,
        tagName,
        attrs,
        childNodes: [],
        sourceCodeLocation: { startTag: { startOffset: match.index } },
      };
      parent.childNodes.push(node);
      if (!selfClosing) stack.push(node);
    } else if (match[4]) {
      parent.childNodes.push({ nodeName: "#text", value: match[4] });
    }
  }
  return root;
}

test("parseCli parses flags, splits extra-abbr lists, and rejects conflicts", () => {
  const parsed = parseCli([
    "site-out",
    "--wasm",
    "vendor/wasm",
    "--lang",
    "de",
    "--clause-breaks",
    "--no-lowercase-starts",
    "--max-width",
    "72",
    "--extra-abbr",
    "Fig., Eq.",
    "--extra-abbr",
    "Sec.",
  ]);
  assert.equal(parsed.directory, resolve("site-out"));
  assert.equal(parsed.wasmDir, resolve("vendor/wasm"));
  assert.deepEqual(parsed.options, {
    lang: "de",
    clauseBreaks: true,
    lowercaseStarts: false,
    maxWidth: 72,
    extraAbbr: ["Fig.", "Eq.", "Sec."],
  });

  const defaults = parseCli([]);
  assert.equal(defaults.directory, resolve("public"));
  assert.equal(defaults.wasmDir, resolve("public", "snapper-wasm"));
  assert.deepEqual(defaults.options, {
    lang: undefined,
    clauseBreaks: undefined,
    lowercaseStarts: undefined,
    maxWidth: undefined,
    extraAbbr: [],
  });

  assert.throws(() => parseCli(["--clause-breaks", "--no-clause-breaks"]), /Cannot combine/);
  assert.throws(() => parseCli(["--lowercase-starts", "--no-lowercase-starts"]), /Cannot combine/);
  assert.throws(() => parseCli(["a", "b"]), /at most one positional/);
  assert.throws(() => parseCli(["--max-width=-5"]), /Invalid --max-width/);
  assert.throws(() => parseCli(["--max-width", "abc"]), /Invalid --max-width/);
});

test("annotate injects data-snapper-cuts on prose paragraphs, skips UI chrome, and stays idempotent", async () => {
  const html = [
    "<html><body><article>",
    "<p>First sentence here. Second sentence follows.</p>",
    '<p data-snapper-cuts="12,5">Already done. Kept intact.</p>',
    "<dialog><p>Dialog copy. Should never split.</p></dialog>",
    '<div class="post-code"><p>Checkout note. Skipped chrome.</p></div>',
    '<div class="meerkat-contributions"><p>Contrib blurb. Skipped chrome.</p></div>',
    '<div class="ttech-comments"><p>Comment body. Skipped chrome.</p></div>',
    '<div class="cite-this-page"><p>Plain citation. Skipped chrome.</p></div>',
    '<div id="search-results"><p>Search excerpt. Skipped chrome.</p></div>',
    "<pre><p>Inside pre. Skipped tag.</p></pre>",
    "</article></body></html>",
  ].join("");

  const format = text => text.replace(". ", ".\n");
  const first = await annotate(html, format, parseMockHtml);
  assert.equal(first.count, 1);
  assert.match(first.html, /<p data-snapper-cuts="45,20">First sentence here\. Second sentence follows\.<\/p>/);
  assert.doesNotMatch(first.html, /<dialog><p data-snapper-cuts=/);
  assert.doesNotMatch(first.html, /ttech-comments"><p data-snapper-cuts=/);
  assert.doesNotMatch(first.html, /meerkat-contributions"><p data-snapper-cuts=/);
  assert.doesNotMatch(first.html, /search-results"><p data-snapper-cuts=/);

  const second = await annotate(first.html, format, parseMockHtml);
  assert.equal(second.count, 0);
  assert.equal(second.html, first.html);
});

test("annotate supports maxWidth wrapping on single-sentence paragraphs", async () => {
  const html = "<article><p>A single long prose sentence without an internal period that wraps by width</p></article>";
  const wrapAt40 = text => text.replace(" without ", "\nwithout ");

  const withoutWidth = await annotate(html, wrapAt40, parseMockHtml);
  assert.equal(withoutWidth.count, 0);

  const withWidth = await annotate(html, wrapAt40, parseMockHtml, { maxWidth: 40 });
  assert.equal(withWidth.count, 1);
  assert.match(withWidth.html, /<p data-snapper-cuts="75,28">A single long prose sentence/);
});

test("prepare-snapper skip sets stay in exact parity with sembr.js exclusions", () => {
  const sembrSrc = readFileSync(sembrPath, "utf8");
  const closestMatch = sembrSrc.match(/\.closest\("([^"]+)"\)/);
  assert.ok(closestMatch, "Expected paragraphs() closest() selector in sembr.js");
  const selectors = closestMatch[1].split(",").map(s => s.trim()).filter(Boolean);

  const sembrTags = new Set(selectors.filter(s => !s.startsWith(".") && !s.startsWith("#")));
  const sembrClasses = new Set(selectors.filter(s => s.startsWith(".")).map(s => s.slice(1)));

  for (const tag of skipTags) {
    if (tag === "script" || tag === "style") continue;
    assert.ok(sembrTags.has(tag), `Tag "${tag}" in prepare-snapper.mjs missing from sembr.js`);
  }
  for (const tag of sembrTags) {
    assert.ok(skipTags.has(tag), `Tag "${tag}" in sembr.js missing from prepare-snapper.mjs`);
  }
  for (const cls of skipClasses) {
    assert.ok(sembrClasses.has(cls), `Class ".${cls}" in prepare-snapper.mjs missing from sembr.js`);
  }
  for (const cls of sembrClasses) {
    assert.ok(skipClasses.has(cls), `Class ".${cls}" in sembr.js missing from prepare-snapper.mjs`);
  }
});

test("prepare rejects missing or symlinked WASM bundle files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "snapper-test-"));
  try {
    const emptyWasm = join(dir, "empty-wasm");
    await assert.rejects(
      () => prepare(dir, emptyWasm),
      /Snapper WASM bundle not found/,
    );

    const realJs = join(dir, "real.js");
    const realWasm = join(dir, "real.wasm");
    writeFileSync(realJs, "");
    writeFileSync(realWasm, "");
    symlinkSync(realJs, join(dir, "snapper_fmt.js"));
    symlinkSync(realWasm, join(dir, "snapper_fmt_bg.wasm"));
    await assert.rejects(
      () => prepare(dir, dir),
      /Snapper WASM bundle not found/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
