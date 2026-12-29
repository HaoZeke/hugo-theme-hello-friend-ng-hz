// Clickable line-number permalinks and Shift-click line-range highlights on code blocks.

import assert from "node:assert/strict";
import { test } from "node:test";
import { mountCodeLines, parseLineHash } from "../assets/js/lib/code-lines.ts";
import { click, find, openPage, settle } from "./test-support/page.ts";

const inlineLine = (number: number, text: string): string =>
  `<span class="line"><span class="ln">${number}</span><span class="cl">${text}\n</span></span>`;

const inlineBlock = (id: string, from: number, to: number): string => {
  const body = Array.from({ length: to - from + 1 }, (_, i) => inlineLine(from + i, `x = ${from + i}`)).join("");
  return `<div class="highlight-wrapper code-block" id="${id}">
    <div class="highlight"><pre tabindex="0" class="chroma"><code>${body}</code></pre></div>
  </div>`;
};

const tableBlock = (id: string, count: number): string => {
  const nums = Array.from({ length: count }, (_, i) => `<span class="lnt">${i + 1}\n</span>`).join("");
  const code = Array.from({ length: count }, (_, i) => `<span class="line"><span class="cl">row ${i + 1}\n</span></span>`).join("");
  return `<div class="highlight-wrapper code-block" id="${id}">
    <div class="highlight"><div class="chroma"><table class="lntable"><tbody><tr>
      <td class="lntd"><pre tabindex="0" class="chroma"><code>${nums}</code></pre></td>
      <td class="lntd"><pre tabindex="0" class="chroma"><code>${code}</code></pre></td>
    </tr></tbody></table></div></div>
  </div>`;
};

const linkedLines = (selector: string): string[] =>
  [...document.querySelectorAll(`${selector} .line--linked [data-line], ${selector} .lnt.line--linked`)].map(
    (el) => el.getAttribute("data-line") ?? "",
  );

test("parseLineHash parses single lines, ranges, reversed ranges, and rejects invalid hashes", () => {
  assert.deepEqual(parseLineHash("#demo-L12"), { blockId: "demo", start: 12, end: 12 });
  assert.deepEqual(parseLineHash("#my-block-1-L12-L18"), { blockId: "my-block-1", start: 12, end: 18 });
  assert.deepEqual(parseLineHash("#demo-L18-L12"), { blockId: "demo", start: 12, end: 18 });
  assert.equal(parseLineHash("#demo-L0"), undefined);
  assert.equal(parseLineHash("#heading"), undefined);
  assert.equal(parseLineHash(""), undefined);
});

test("clicking and Shift-clicking line numbers updates hash, highlights range, and copies permalink", async (t) => {
  openPage(t, inlineBlock("solver", 10, 15), "https://example.com/posts/demo/");
  mountCodeLines(document, document.body);

  const l11 = find('[data-line="11"]');
  const l14 = find('[data-line="14"]');
  assert.equal(l11.getAttribute("role"), "button");
  assert.equal(l11.getAttribute("aria-label"), "Link to line 11");

  click(l11);
  await settle();
  assert.equal(location.hash, "#solver-L11");
  assert.equal(await navigator.clipboard.readText(), "https://example.com/posts/demo/#solver-L11");
  assert.deepEqual(linkedLines("#solver"), ["11"]);
  assert.equal(find("[role=status]").textContent, "Link to line 11 copied");

  click(l14, { shiftKey: true });
  await settle();
  assert.equal(location.hash, "#solver-L11-L14");
  assert.equal(await navigator.clipboard.readText(), "https://example.com/posts/demo/#solver-L11-L14");
  assert.deepEqual(linkedLines("#solver"), ["11", "12", "13", "14"]);
  assert.equal(find("[role=status]").textContent, "Link to lines 11-14 copied");

  // Keyboard Enter and Shift+Space also select single lines and ranges.
  l14.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await settle();
  assert.deepEqual(linkedLines("#solver"), ["14"]);
  l11.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: " ", shiftKey: true, bubbles: true, cancelable: true }),
  );
  await settle();
  assert.deepEqual(linkedLines("#solver"), ["11", "12", "13", "14"]);
});

test("table line numbers highlight both gutter and code rows, and hash restore unfolds folded blocks", async (t) => {
  const page = openPage(
    t,
    `${tableBlock("tbl", 5)}${inlineBlock("long", 1, 20)}`,
    "https://example.com/posts/demo/#long-L17-L19",
  );
  await page.run("codefold.ts");
  assert.equal(find("#long .highlight").dataset.folded, "");

  mountCodeLines(document, document.body);
  assert.equal(find("#long .highlight").dataset.folded, undefined, "folded block unfolds for deep-linked lines");
  assert.deepEqual(linkedLines("#long"), ["17", "18", "19"]);

  // Clicking a table gutter line moves highlight from #long to #tbl.
  click(find('#tbl [data-line="2"]'));
  await settle();
  assert.deepEqual(linkedLines("#long"), []);
  assert.deepEqual(linkedLines("#tbl"), ["2"]);
  assert.equal(document.querySelectorAll("#tbl .lntd:last-child .line.line--linked").length, 1);
});

test("blocks without explicit IDs receive deterministic code-N IDs and skip single-line blocks", (t) => {
  const oneLine = `<div class="highlight-wrapper code-block code-block--oneline"><div class="highlight"><pre><code>${inlineLine(1, "echo hi")}</code></pre></div></div>`;
  const anonymous = `<div class="highlight-wrapper code-block"><div class="highlight"><pre><code>${inlineLine(1, "a")}${inlineLine(2, "b")}</code></pre></div></div>`;
  openPage(t, `<h2 id="code-1">Existing</h2>${oneLine}${anonymous}`);
  mountCodeLines(document, document.body);

  assert.equal(document.querySelector(".code-block--oneline .code-line-anchor"), null);
  assert.equal(find(".code-block:not(.code-block--oneline)").id, "code-2");
});
