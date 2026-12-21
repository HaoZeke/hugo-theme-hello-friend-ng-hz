import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { annotate, prepare, reader } from "./prepare-snapper.mjs";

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
