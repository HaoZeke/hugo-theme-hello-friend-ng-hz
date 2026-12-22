import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  annotate,
  parseCli,
  prepare,
  reader,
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

function createFakeDom(textOrChildren) {
  function makeText(data) {
    return {
      nodeName: "#text",
      nodeType: 3,
      data,
      parentNode: null,
    };
  }
  function makeElement(tagName, attrs = {}) {
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      nodeName: tagName.toUpperCase(),
      nodeType: 1,
      dataset: {},
      childNodes: [],
      parentNode: null,
      ownerDocument: null,
      get className() {
        return attrMap.get("class") || "";
      },
      set className(val) {
        attrMap.set("class", String(val));
      },
      getAttribute(name) {
        return attrMap.has(name) ? attrMap.get(name) : null;
      },
      setAttribute(name, val) {
        attrMap.set(name, String(val));
      },
      appendChild(child) {
        if (child.nodeType === 11) {
          for (const nested of child.childNodes.slice()) {
            el.appendChild(nested);
          }
          child.childNodes.length = 0;
          return child;
        }
        child.parentNode = el;
        el.childNodes.push(child);
        return child;
      },
      replaceChild(newChild, oldChild) {
        const idx = el.childNodes.indexOf(oldChild);
        if (idx === -1) throw new Error("oldChild not found");
        oldChild.parentNode = null;
        if (newChild.nodeType === 11) {
          const inserted = newChild.childNodes.slice();
          for (const n of inserted) n.parentNode = el;
          el.childNodes.splice(idx, 1, ...inserted);
          newChild.childNodes.length = 0;
        } else {
          newChild.parentNode = el;
          el.childNodes.splice(idx, 1, newChild);
        }
        return oldChild;
      },
    };
    return el;
  }
  const doc = {
    createDocumentFragment() {
      const frag = {
        nodeType: 11,
        childNodes: [],
        appendChild(child) {
          frag.childNodes.push(child);
          return child;
        },
      };
      return frag;
    },
    createTextNode(data) {
      return makeText(String(data));
    },
    createElement(tag) {
      const el = makeElement(tag);
      el.ownerDocument = doc;
      return el;
    },
  };
  const p = doc.createElement("p");
  if (typeof textOrChildren === "string") {
    p.appendChild(doc.createTextNode(textOrChildren));
  } else {
    for (const child of textOrChildren(doc)) {
      p.appendChild(child);
    }
  }
  return { doc, p };
}

// The reader runs in its own vm context, so its arrays have a different
// Array.prototype and never deepEqual one built here. Copy them first.
function offsets(breaks) {
  return Array.from(breaks);
}

function accessibleText(node) {
  if (node.nodeName === "#text") return node.data;
  if (node.getAttribute && node.getAttribute("aria-hidden") === "true") return "";
  return (node.childNodes || []).map(accessibleText).join("");
}

function collectElements(node, out = []) {
  if (node.nodeType === 1) out.push(node);
  for (const child of node.childNodes || []) collectElements(child, out);
  return out;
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

test("ideographic sentence stops split cleanly without following whitespace", async () => {
  const sample = "句子结束。下一句";
  assert.equal(reader.maySplit(sample, false), true);
  assert.equal(reader.maySplit("句子结束。", false), false);
  assert.deepEqual(offsets(reader.simpleBreaks(sample)), [5]);

  const format = text => text.replace(/([。！？؟])(?=\S)/g, "$1\n");
  assert.deepEqual(offsets(reader.sentenceBreaks(sample, format)), [5]);
  assert.deepEqual(offsets(reader.preparedBreaks(sample, "8,5")), [5]);
  assert.equal(reader.preparedBreaks(sample, "8,2"), null);

  const html = `<article><p>${sample}</p></article>`;
  const result = await annotate(html, format);
  assert.equal(result.count, 1);
  assert.match(result.html, /<p data-snapper-cuts="8,5">句子结束。下一句<\/p>/);
});

test("splitParagraph preserves inter-sentence spaces outside aria-hidden break spans", () => {
  const text = "First sentence. Second sentence.";
  const { p } = createFakeDom(text);
  const parts = reader.collect(p);
  const breaks = reader.simpleBreaks(parts.text);
  assert.deepEqual(offsets(breaks), [15]);

  reader.splitParagraph(p, parts, breaks);

  assert.equal(accessibleText(p), text);
  const brs = collectElements(p).filter(el => el.className === "snapper-br");
  assert.equal(brs.length, 1);
  assert.equal(brs[0].getAttribute("aria-hidden"), "true");
  assert.equal(brs[0].childNodes.length, 0);

  // Ideographic stop directly followed by next sentence without whitespace.
  const cjk = createFakeDom("句子结束。下一句");
  const cjkParts = reader.collect(cjk.p);
  reader.splitParagraph(cjk.p, cjkParts, [5]);
  assert.equal(accessibleText(cjk.p), "句子结束。下一句");
  assert.equal(
    collectElements(cjk.p).filter(el => el.className === "snapper-br").length,
    1,
  );

  // Ideographic stop at the end of an inline element directly before the next text node.
  const inlineCjk = createFakeDom(doc => {
    const em = doc.createElement("em");
    em.appendChild(doc.createTextNode("句子结束。"));
    return [em, doc.createTextNode("下一句")];
  });
  const inlineParts = reader.collect(inlineCjk.p);
  reader.splitParagraph(inlineCjk.p, inlineParts, [5]);
  assert.equal(accessibleText(inlineCjk.p), "句子结束。下一句");
  assert.equal(
    collectElements(inlineCjk.p).filter(el => el.className === "snapper-br").length,
    1,
  );
});

test("annotate with --max-width wraps paragraphs that have no sentence stops", async () => {
  const text = "alpha beta gamma delta epsilon zeta";
  const html = `<article><p>${text}</p></article>`;
  const wrapAt16 = input => {
    const words = input.split(" ");
    const lines = [];
    let line = "";
    for (const word of words) {
      if (line && line.length + 1 + word.length > 16) {
        lines.push(line);
        line = word;
      } else {
        line = line ? `${line} ${word}` : word;
      }
    }
    if (line) lines.push(line);
    return lines.join("\n");
  };

  const withoutMaxWidth = await annotate(html, wrapAt16);
  assert.equal(withoutMaxWidth.count, 0);

  const withMaxWidth = await annotate(html, wrapAt16, undefined, { maxWidth: 16 });
  assert.equal(withMaxWidth.count, 1);
  assert.match(withMaxWidth.html, /<p data-snapper-cuts="35,16,30">/);
});

test("prepare processes ..-prefixed filenames atomically and rejects missing capability setters", async () => {
  const root = await mkdtemp(join(tmpdir(), "snapper-test-"));
  const pubDir = join(root, "public");
  const wasmDir = join(root, "wasm");
  const outsideFile = join(root, "outside.html");
  try {
    await Promise.all([
      writeFile(outsideFile, "<article><p>Outside one. Outside two.</p></article>", "utf8"),
      mkdir(pubDir, { recursive: true }),
      mkdir(wasmDir, { recursive: true }),
    ]);

    const dotDotPage = join(pubDir, "..prefixed.html");
    await writeFile(dotDotPage, "<article><p>First sentence. Second sentence.</p></article>", "utf8");
    await symlink(outsideFile, join(pubDir, "escape.html"));

    const mockWasmJs = `
export const WasmFormat = { Plaintext: 0 };
export class WasmConfig {
  set_format() {}
  free() {}
}
export function formatText(text) {
  return text.replace(/([.!?])\\s+(?=\\S)/g, "$1\\n");
}
export default async function init() {}
`;
    await writeFile(join(wasmDir, "snapper_fmt.js"), mockWasmJs, "utf8");
    await writeFile(join(wasmDir, "snapper_fmt_bg.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d]));

    const res = await prepare(pubDir, wasmDir);
    assert.equal(res.files, 1);
    assert.equal(res.total, 1);

    const updated = await readFile(dotDotPage, "utf8");
    assert.match(updated, /data-snapper-cuts="32,15"/);

    // Ensure symlink outside pubDir was untouched and no temp files remain.
    const untouched = await readFile(outsideFile, "utf8");
    assert.doesNotMatch(untouched, /data-snapper-cuts/);
    const pubEntries = await readdir(pubDir);
    assert.equal(pubEntries.some(name => name.endsWith(".tmp")), false);

    // Missing set_clause_breaks / set_lowercase_starts must fail loudly instead of silently ignoring flags.
    await assert.rejects(
      () => prepare(pubDir, wasmDir, { clauseBreaks: true }),
      /set_clause_breaks/,
    );
    await assert.rejects(
      () => prepare(pubDir, wasmDir, { lowercaseStarts: true }),
      /set_lowercase_starts/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
