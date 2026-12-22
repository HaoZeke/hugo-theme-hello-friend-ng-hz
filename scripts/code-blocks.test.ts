// Blocks of code: the button that copies one, and the button that folds a long one.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { click, find, openPage, resize, settle } from "./test-support/page.ts";

const HEADER = `<div class="code-block__header"><span class="code-block__lang">bash</span></div>`;
const line = (number: number, text: string): string =>
  `<span class="line"><span class="ln">${number}</span><span class="cl">${text}\n</span></span>`;
const highlight = (id: string, code = line(1, "pixi add numpy") + line(2, "pixi run python")): string =>
  `<div class="highlight" id="${id}"><pre tabindex="0" class="chroma"><code>${code}</code></pre></div>`;
const wrapper = (...parts: string[]): string =>
  `<div class="highlight-wrapper code-block">${parts.join("")}</div>`;

const childrenOf = (element: Element): string[] =>
  [...element.children].map((child) => child.className || child.localName);

const copyButton = (block: string): HTMLElement => find(`${block} .copy-code-button`);

async function press(button: HTMLElement): Promise<void> {
  click(button);
  await settle();
}

test("the copy button goes into the header bar, or into the block when there is none", async (t) => {
  const { run } = openPage(
    t,
    wrapper(HEADER, highlight("labelled")) + wrapper(highlight("plain")) + highlight("bare"),
  );
  await run("copyClipboard.ts");
  await run("copyClipboard.ts"); // Adds no second button.
  assert.deepEqual(childrenOf(find(".code-block__header")), ["code-block__lang", "copy-code-button"]);
  assert.deepEqual(childrenOf(find("#labelled")), ["chroma"]);
  assert.deepEqual(childrenOf(find("#plain")), ["copy-code-button", "chroma"]);
  assert.deepEqual(childrenOf(find("#bare")), ["copy-code-button", "chroma"]);
});

test("the copied text has no line numbers", async (t) => {
  // Hugo writes this style with noClasses = true.
  const style = "white-space:pre;-webkit-user-select:none;user-select:none;margin-right:0.4em";
  await openPage(
    t,
    `${highlight("inline")}
    <div class="highlight" id="table"><div class="chroma"><table class="lntable"><tbody><tr>
      <td class="lntd"><pre tabindex="0" class="chroma"><code><span class="lnt">1\n</span></code></pre></td>
      <td class="lntd"><pre tabindex="0" class="chroma"><code>pixi list\n</code></pre></td>
    </tr></tbody></table></div></div>
    ${highlight("unclassed", `<span style="${style}">1</span>pixi info\n`)}`,
  ).run("copyClipboard.ts");
  for (const [block, text] of [
    ["#inline", "pixi add numpy\npixi run python\n"],
    ["#table", "pixi list\n"],
    ["#unclassed", "pixi info\n"],
  ] as const) {
    await press(copyButton(block));
    assert.equal(await navigator.clipboard.readText(), text);
  }
});

test("the button and a live region say that it has worked", async (t) => {
  await openPage(t, highlight("block")).run("copyClipboard.ts");
  const status = find("[role=status]");
  assert.equal(status.textContent, "", "the region is there before its first message");
  await press(copyButton("#block"));
  assert.equal(copyButton("#block").textContent, "Copied");
  assert.equal(status.textContent, "Copied to clipboard");
});

const BOXES = `
  <aside class="post-code"><details>
    <pre tabindex="0"><code data-code-checkout>git clone https://example.com/code.git</code></pre>
    <button type="button" class="post-code__copy" hidden>Copy commands</button>
  </details></aside>
  <details class="cite-this-page">
    <button type="button" class="cite-this-page__copy" hidden>Copy BibTeX</button>
    <pre class="cite-this-page__bibtex" tabindex="0"><code>@online{author2026}</code></pre>
  </details>`;

test("a post's commands and its citation have buttons of their own", async (t) => {
  await openPage(t, BOXES).run("copyClipboard.ts");
  for (const [button, text] of [
    [".post-code__copy", "git clone https://example.com/code.git"],
    [".cite-this-page__copy", "@online{author2026}"],
  ] as const) {
    assert.equal(find(button).hidden, false);
    await press(find(button));
    assert.equal(await navigator.clipboard.readText(), text);
  }
  assert.equal(document.querySelectorAll("[role=status]").length, 1);
});

test("the text is selected when the browser refuses to copy it", async (t) => {
  await openPage(t, BOXES).run("copyClipboard.ts");
  t.mock.method(navigator.clipboard, "writeText", () => Promise.reject(new Error("Not allowed")));
  Object.assign(document, { execCommand: () => false });
  const button = find(".cite-this-page__copy");
  await press(button);
  assert.equal(getSelection()?.toString(), "@online{author2026}");
  assert.equal(button.textContent, "Copy manually");
  assert.equal(find("[role=status]").textContent, "Text selected; copy manually");
});

/** Opens a page and gives its blocks a height. Without one, they are in something that is closed. */
async function openFolding(t: TestContext, markup: string, heights: Record<string, number> = {}) {
  const page = openPage(t, markup);
  for (const [block, scrollHeight] of Object.entries(heights)) resize(find(block), { scrollHeight });
  await page.run("codefold.ts");
  return page;
}

const foldButtons = () => [...document.querySelectorAll<HTMLElement>("button.fold")];

test("a long block is folded, and the button after it opens and closes it", async (t) => {
  await openFolding(
    t,
    `<section>${wrapper(HEADER, highlight("wrapped"))}${highlight("bare")}${wrapper(highlight("short"))}</section>`,
    { "#wrapped": 900, "#bare": 900, "#short": 60 },
  );
  const wrapped = find("#wrapped");
  const outer = wrapped.parentElement as HTMLElement;
  assert.deepEqual(childrenOf(outer), ["code-block__header", "highlight", "button fold"]);
  assert.deepEqual(childrenOf(find("section")), [
    "highlight-wrapper code-block",
    "highlight",
    "button fold",
    "highlight-wrapper code-block",
  ]);

  const [button] = foldButtons() as [HTMLElement];
  const code = find("#wrapped pre");
  const state = () => [button.textContent, button.getAttribute("aria-expanded"), wrapped.dataset.folded, code.inert];
  assert.equal(button.getAttribute("aria-controls"), "wrapped");
  assert.equal(button.getAttribute("aria-label"), "Expand code, code example 1");
  assert.deepEqual(state(), ["Expand code", "false", "", true]);
  click(button);
  assert.deepEqual(state(), ["Collapse code", "true", undefined, false]);
  click(button);
  assert.deepEqual(state(), ["Expand code", "false", "", true]);
});

test("the block comes back into view when it is closed, together with its header bar", async (t) => {
  const page = await openFolding(t, wrapper(HEADER, highlight("block")), { "#block": 900 });
  const scroll = t.mock.method(find(".highlight-wrapper"), "scrollIntoView", () => {});
  const [button] = foldButtons() as [HTMLElement];
  click(button);
  assert.equal(scroll.mock.callCount(), 0);
  click(button);
  page.change({ prefersReducedMotion: "reduce" });
  click(button);
  click(button);
  assert.deepEqual(
    scroll.mock.calls.map((call) => call.arguments),
    [[{ behavior: "smooth", block: "nearest" }], [{ behavior: "auto", block: "nearest" }]],
  );
});

test("the Copy button of a folded block still works", async (t) => {
  const page = await openPage(t, highlight("block"));
  resize(find("#block"), { scrollHeight: 900 });
  await page.run("copyClipboard.ts");
  await page.run("codefold.ts");
  assert.deepEqual(
    [...find("#block").children].map((part) => (part as HTMLElement).inert),
    [false, true],
  );
});

test("a block in a closed tab is folded for its number of lines", async (t) => {
  const lines = (count: number): string => "pixi list\n".repeat(count);
  await openFolding(t, highlight("a", lines(17)) + highlight("b", lines(18)) + `<div class="highlight" id="c"></div>`);
  assert.deepEqual(
    foldButtons().map((button) => button.getAttribute("aria-controls")),
    ["b"],
  );
});

test("a block without an ID gets one that the page does not have yet", async (t) => {
  const block = `<div class="highlight"><pre>${"pixi list\n".repeat(20)}</pre></div>`;
  await openFolding(t, `<h2 id="code-example-2">Second</h2>${block}${block}`);
  assert.deepEqual(
    foldButtons().map((button) => [button.getAttribute("aria-controls"), button.getAttribute("aria-label")]),
    [
      ["code-example-1", "Expand code, code example 1"],
      ["code-example-3", "Expand code, code example 3"],
    ],
  );
});
