// Blocks of code: the button that copies one, and the button that folds a long one.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { downloadNameOf, mountCopyButtons } from "../assets/js/lib/copy-buttons.ts";
import { type TestPage, click, find, openPage, settle } from "./test-support/page.ts";

const HEADER = `<div class="code-block__header"><span class="code-block__lang">bash</span></div>`;
const line = (number: number, text: string): string =>
  `<span class="line"><span class="ln">${number}</span><span class="cl">${text}\n</span></span>`;
const highlight = (id: string, code = line(1, "pixi add numpy") + line(2, "pixi run python")): string =>
  `<div class="highlight" id="${id}"><pre tabindex="0" class="chroma"><code>${code}</code></pre></div>`;
const wrapper = (...parts: string[]): string =>
  `<div class="highlight-wrapper code-block">${parts.join("")}</div>`;

/** The lines of a long listing from one number to another, each written by the function. */
const lines = (from: number, to: number, write: (number: number) => string): string =>
  Array.from({ length: to - from + 1 }, (_, index) => write(from + index)).join("");
const command = (number: number): string => `pixi add package-${number}\n`;
const numbered = (number: number): string => line(number, `pixi add package-${number}`);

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

test("an overflowing multi-line code block gets a Wrap toggle before Copy", async (t) => {
  const { run } = openPage(
    t,
    `${wrapper(HEADER, highlight("wide"))}
    <div class="highlight-wrapper code-block code-block--oneline">${HEADER}${highlight("oneline")}</div>`,
  );
  for (const selector of ["#wide pre", "#oneline pre"]) {
    Object.defineProperties(find(selector), {
      scrollWidth: { value: 640, configurable: true },
      clientWidth: { value: 320, configurable: true },
    });
  }
  await run("copyClipboard.ts");
  const wideWrapper = find("#wide").parentElement as HTMLElement;
  const wideHeader = wideWrapper.querySelector(".code-block__header") as HTMLElement;
  assert.deepEqual(childrenOf(wideHeader), [
    "code-block__lang",
    "code-block__button wrap-code-button",
    "copy-code-button",
  ]);
  const onelineHeader = find("#oneline").parentElement?.querySelector(".code-block__header") as HTMLElement;
  assert.deepEqual(childrenOf(onelineHeader), ["code-block__lang", "copy-code-button"]);

  const wrap = find<HTMLButtonElement>(".wrap-code-button", wideHeader);
  assert.equal(wrap.getAttribute("aria-pressed"), "false");
  assert.equal(wrap.textContent, "Wrap");
  assert.equal(wrap.getAttribute("aria-label"), "Wrap long lines");
  await press(wrap);
  assert.equal(wideWrapper.dataset.wrapped, "true");
  assert.equal(wrap.getAttribute("aria-pressed"), "true");
  assert.equal(wrap.textContent, "Unwrap");
  assert.equal(wrap.getAttribute("aria-label"), "Unwrap long lines");
  assert.equal(find("[role=status]").textContent, "Code lines wrapped");
  await press(wrap);
  assert.equal(wideWrapper.dataset.wrapped, undefined);
  assert.equal(wrap.getAttribute("aria-pressed"), "false");
  assert.equal(wrap.textContent, "Wrap");
  assert.equal(find("[role=status]").textContent, "Code lines unwrapped");
});

test("mountCopyButtons batches overflow reads before inserting wrap buttons and supports deferred sync", (t) => {
  openPage(t, `${wrapper(HEADER, highlight("first"))}${wrapper(HEADER, highlight("second"))}`);
  const events: string[] = [];
  for (const id of ["first", "second"]) {
    const pre = find(`#${id} pre`);
    const header = find(`#${id}`).parentElement?.querySelector(".code-block__header") as HTMLElement;
    Object.defineProperties(pre, {
      scrollWidth: {
        get() {
          events.push(`read:${id}`);
          return 640;
        },
        configurable: true,
      },
      clientWidth: { value: 320, configurable: true },
    });
    const originalInsertBefore = header.insertBefore.bind(header);
    header.insertBefore = (<T extends Node>(node: T, child: Node | null): T => {
      if (node instanceof Element && node.classList.contains("wrap-code-button")) {
        events.push(`write:${id}`);
      }
      return originalInsertBefore(node, child);
    }) as typeof header.insertBefore;
  }

  const firstController = new AbortController();
  mountCopyButtons(document, document.body, firstController.signal);
  assert.deepEqual(events, ["read:first", "read:second", "write:first", "write:second"]);
  firstController.abort();

  // Deferred wrap sync skips synchronous layout reads and cancels cleanly when aborted.
  openPage(t, wrapper(HEADER, highlight("deferred")));
  let deferredReads = 0;
  Object.defineProperties(find("#deferred pre"), {
    scrollWidth: {
      get() {
        deferredReads += 1;
        return 640;
      },
      configurable: true,
    },
    clientWidth: { value: 320, configurable: true },
  });
  const frames: FrameRequestCallback[] = [];
  const origRaf = globalThis.requestAnimationFrame;
  const origCaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => {
    frames.push(cb);
    return frames.length;
  };
  globalThis.cancelAnimationFrame = () => {
    frames.length = 0;
  };
  t.after(() => {
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
  });

  const controller = new AbortController();
  mountCopyButtons(document, document.body, controller.signal, { deferWrapSync: true });
  assert.equal(deferredReads, 0, "no synchronous overflow read when deferred");
  assert.equal(frames.length, 1);
  controller.abort();
  assert.equal(frames.length, 0, "pending deferred sync cancelled on abort");
  assert.equal(document.querySelector(".wrap-code-button"), null);
});

test("mountCopyButtons observes only the container and skips redundant initial ResizeObserver passes", (t) => {
  openPage(
    t,
    `<div id="view"><article id="chapter">${wrapper(HEADER, highlight("a"))}${wrapper(HEADER, highlight("b"))}</article></div>`,
  );
  let reads = 0;
  for (const id of ["a", "b"]) {
    Object.defineProperties(find(`#${id} pre`), {
      scrollWidth: {
        get() {
          reads += 1;
          return 640;
        },
        configurable: true,
      },
      clientWidth: { value: 320, configurable: true },
    });
  }
  const observed: Element[] = [];
  let notify: ResizeObserverCallback | undefined;
  let disconnected = false;
  const origRO = globalThis.ResizeObserver;
  const origRaf = globalThis.requestAnimationFrame;
  const frames: FrameRequestCallback[] = [];
  class FakeResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      notify = callback;
    }
    observe(target: Element): void {
      observed.push(target);
    }
    unobserve(): void {}
    disconnect(): void {
      disconnected = true;
    }
  }
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  globalThis.requestAnimationFrame = (cb) => {
    frames.push(cb);
    return frames.length;
  };
  t.after(() => {
    if (origRO === undefined) Reflect.deleteProperty(globalThis, "ResizeObserver");
    else globalThis.ResizeObserver = origRO;
    globalThis.requestAnimationFrame = origRaf;
  });

  const view = find("#view");
  const article = find("#chapter");
  const controller = new AbortController();
  mountCopyButtons(article, document.body, controller.signal, { observe: view });
  assert.deepEqual(observed, [view], "only the explicit container element is observed");
  assert.equal(reads, 2, "one initial read per code block");

  // Initial baseline delivery records container width without scheduling a duplicate pass.
  notify?.([{ target: view, contentRect: { width: 720 } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
  assert.equal(frames.length, 0);

  // Same rounded width stays quiet.
  notify?.([{ target: view, contentRect: { width: 720.2 } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
  assert.equal(frames.length, 0);

  // A real width change queues one batched pass.
  notify?.([{ target: view, contentRect: { width: 480 } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
  assert.equal(frames.length, 1);
  frames.shift()?.(16);
  assert.equal(reads, 4, "resize measures all code blocks once");

  controller.abort();
  assert.equal(disconnected, true);
});

test("plain citation copy and BibTeX copy both work independently", async (t) => {
  await openPage(
    t,
    `<details class="cite-this-page">
      <p class="cite-this-page__plain">Goswami, Rohit (2026). <cite>Demo\n  Post</cite>. https://example.com/posts/demo/</p>
      <button type="button" class="cite-this-page__copy cite-this-page__copy-plain" data-copy-target=".cite-this-page__plain" hidden>Copy plain citation</button>
      <button type="button" class="cite-this-page__copy" hidden>Copy BibTeX</button>
      <pre class="cite-this-page__bibtex" tabindex="0"><code>@online{goswamiDemo2026}</code></pre>
    </details>`,
  ).run("copyClipboard.ts");
  const plainButton = find(".cite-this-page__copy-plain");
  assert.equal(plainButton.hidden, false);
  await press(plainButton);
  assert.equal(await navigator.clipboard.readText(), "Goswami, Rohit (2026). Demo Post. https://example.com/posts/demo/");
  const bibButton = find(".cite-this-page__copy:not(.cite-this-page__copy-plain)");
  assert.equal(bibButton.hidden, false);
  await press(bibButton);
  assert.equal(await navigator.clipboard.readText(), "@online{goswamiDemo2026}");
});

test("clicking a heading anchor copies its permalink URL without changing its accessible name", async (t) => {
  await openPage(
    t,
    `<div class="heading-line"><h2 id="methods">Methods</h2><a class="heading-anchor" href="#methods" aria-label="Permalink: Methods"></a></div>`,
    "https://example.com/posts/demo/",
  ).run("copyClipboard.ts");
  const anchor = find<HTMLAnchorElement>("a.heading-anchor");
  click(anchor, { ctrlKey: true });
  await settle();
  assert.equal(anchor.dataset.copied, undefined);
  await press(anchor);
  assert.equal(await navigator.clipboard.readText(), "https://example.com/posts/demo/#methods");
  assert.equal(anchor.dataset.copied, "true");
  assert.equal(anchor.textContent, "");
  assert.equal(anchor.getAttribute("aria-label"), "Permalink: Methods");
  assert.equal(find("[role=status]").textContent, "Link copied to clipboard");
});

async function openFolding(t: TestContext, markup: string, address?: string): Promise<TestPage> {
  const page = openPage(t, markup, address);
  await page.run("codefold.ts");
  return page;
}

const foldButtons = () => [...document.querySelectorAll<HTMLElement>("button.fold")];

/** The parts with the lines below the fold. A table with line numbers has two. */
const partsBelow = (block: string): HTMLElement[] =>
  [...document.querySelectorAll(`${block} .code-below`)].map((lines) => lines.shadowRoot?.firstElementChild as HTMLElement);

test("a long block is folded, and the button after it opens and closes it", async (t) => {
  const code = lines(1, 30, numbered);
  await openFolding(
    t,
    `<section>
      ${wrapper(HEADER, highlight("wrapped", code))}${highlight("bare", code)}${wrapper(highlight("short"))}
    </section>`,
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
  const [part] = partsBelow("#wrapped") as [HTMLElement];
  const state = () => [button.textContent, button.getAttribute("aria-expanded"), wrapped.dataset.folded, part.hidden];
  const linesKept = (): string => wrapped.style.getPropertyValue("--code-lines");
  assert.equal(button.getAttribute("aria-controls"), "wrapped");
  assert.equal(button.getAttribute("aria-label"), "Expand code, code example 1");
  assert.deepEqual(state(), ["Expand code", "false", "", true]);
  assert.equal(linesKept(), "13", "the room that the block has while it is far from the view");
  click(button);
  assert.deepEqual(state(), ["Collapse code", "true", undefined, false]);
  assert.equal(linesKept(), "", "the block has the lines that the template has counted");
  click(button);
  assert.deepEqual(state(), ["Expand code", "false", "", true]);
  assert.equal(linesKept(), "13");
});

test("the block comes back into view when it is closed, together with its header bar", async (t) => {
  const page = await openFolding(t, wrapper(HEADER, highlight("block", lines(1, 30, numbered))));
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

const listing = (code: string): string => `<pre tabindex="0" class="chroma"><code>${code}</code></pre>`;
const lineNumber = (number: number): string => `<span class="lnt">${number}\n</span>`;
const TABLE = `
  <div class="highlight" id="table"><div class="chroma"><table class="lntable"><tbody><tr>
    <td class="lntd">${listing(lines(1, 20, lineNumber))}</td><td class="lntd">${listing(lines(1, 20, numbered))}</td>
  </tr></tbody></table></div></div>`;

test("the first thirteen lines stay in view, however a listing is written", async (t) => {
  const comment = (from: number): string => `<span class="c">${lines(from, 20, command)}</span>`;
  await openFolding(
    t,
    highlight("lines", lines(1, 20, numbered)) +
      highlight("plain", lines(1, 20, command)) +
      highlight("comment", comment(1)) +
      TABLE,
  );
  for (const [listing, below] of [
    ["#lines", lines(14, 20, numbered)],
    ["#plain", lines(14, 20, command)],
    ["#comment", comment(14)], // One element for all lines is in both parts.
    ["#table td:first-child", lines(14, 20, lineNumber)],
    ["#table td:last-child", lines(14, 20, numbered)],
  ] as const) {
    assert.equal(find(`${listing} .code-below`).innerHTML, below, listing);
    assert.equal(find(`${listing} code`).lastElementChild?.className, "code-below", listing);
  }
  assert.equal(find("#plain code").textContent, lines(1, 20, command));
});

test("a folded block opens for a line that the browser's search has found", async (t) => {
  await openFolding(t, TABLE);
  const parts = partsBelow("#table");
  assert.deepEqual(parts.map((part) => part.hidden), [true, true]);
  parts[1]?.dispatchEvent(new Event("beforematch")); // The browser sends it before it shows what is hidden.
  assert.deepEqual(parts.map((part) => part.hidden), [false, false]);
  assert.deepEqual(foldButtons().map((button) => button.textContent), ["Collapse code"]);
});

test("nothing in the page itself is hidden, so reader views have the whole code", async (t) => {
  await openFolding(t, highlight("block", lines(1, 20, numbered)));
  assert.equal(find("#block").dataset.folded, "");
  assert.equal(document.querySelectorAll(":is(#block, #block *):is([inert], [hidden], [aria-hidden])").length, 0);
});

test("the Copy button copies the whole code of a folded block", async (t) => {
  const page = openPage(t, highlight("block", lines(1, 20, numbered)));
  await page.run("copyClipboard.ts");
  await page.run("codefold.ts");
  await press(copyButton("#block"));
  assert.equal(await navigator.clipboard.readText(), lines(1, 20, command));
  assert.equal(find("#block").dataset.folded, "");
});

test("a folded block opens when the reader has to copy the code by hand", async (t) => {
  const page = await openFolding(t, highlight("block", lines(1, 20, command)));
  await page.run("copyClipboard.ts");
  t.mock.method(navigator.clipboard, "writeText", () => Promise.reject(new Error("Not allowed")));
  Object.assign(document, { execCommand: () => false });
  await press(copyButton("#block"));
  assert.equal(find("#block").dataset.folded, undefined);
  assert.equal(getSelection()?.toString(), lines(1, 20, command));
});

test("a block with the line that the address leads to is open from the start", async (t) => {
  const anchored = (block: number) => (number: number): string =>
    line(number, `<a id="hl-${block}-${number}" href="#hl-${block}-${number}">Line ${number}</a>`);
  const code = (block: number): string => lines(1, 20, anchored(block));
  await openFolding(t, highlight("first", code(0)) + highlight("second", code(1)), "https://example.com/#hl-0-19");
  assert.deepEqual(
    foldButtons().map((button) => [button.getAttribute("aria-controls"), button.getAttribute("aria-expanded")]),
    [
      ["first", "true"],
      ["second", "false"],
    ],
  );
});

test("a block is folded when it has more than seventeen lines", async (t) => {
  await openFolding(
    t,
    `${highlight("a", lines(1, 17, command))}${highlight("b", lines(1, 18, command))}<div class="highlight"></div>`,
  );
  assert.deepEqual(
    foldButtons().map((button) => button.getAttribute("aria-controls")),
    ["b"],
  );
});

test("a block without an ID gets one that the page does not have yet", async (t) => {
  const block = `<div class="highlight"><pre>${lines(1, 20, command)}</pre></div>`;
  await openFolding(t, `<h2 id="code-example-2">Second</h2>${block}${block}`);
  assert.deepEqual(
    foldButtons().map((button) => [button.getAttribute("aria-controls"), button.getAttribute("aria-label")]),
    [
      ["code-example-1", "Expand code, code example 1"],
      ["code-example-3", "Expand code, code example 3"],
    ],
  );
});

test("downloadNameOf sanitizes paths, preserves known filenames, and appends language extensions", () => {
  assert.equal(downloadNameOf("src/solver/main.py", "python"), "main.py");
  assert.equal(downloadNameOf("..\\..\\Cargo.toml", "toml"), "Cargo.toml");
  assert.equal(downloadNameOf("Makefile", "makefile"), "Makefile");
  assert.equal(downloadNameOf("Example script", "python"), "Example-script.py");
  assert.equal(downloadNameOf(".env", "bash"), "env.sh");
  assert.equal(downloadNameOf("...", "python"), "");
  assert.equal(downloadNameOf("   ", "python"), "");
});

test("titled code blocks get a Download button before Copy that downloads plain code without line numbers", async (t) => {
  const titled = `<div class="highlight-wrapper code-block code-block--titled" data-lang="python">
    <div class="code-block__header"><span class="code-block__title">scripts/demo.py</span><span class="code-block__lang">python</span></div>
    ${highlight("py", line(1, "import math") + line(2, "print(math.pi)"))}
  </div>`;
  await openPage(t, titled).run("copyClipboard.ts");

  const contents = new Map<string, Blob>();
  const downloads: { name: string; content: Blob }[] = [];
  Object.assign(URL, {
    createObjectURL: (blob: Blob) => {
      const href = `blob:code-${contents.size}`;
      contents.set(href, blob);
      return href;
    },
    revokeObjectURL: () => {},
  });
  Object.assign(window.HTMLAnchorElement.prototype, {
    click(this: HTMLAnchorElement): void {
      downloads.push({ name: this.download, content: contents.get(this.href) ?? new Blob() });
    },
  });

  const header = find(".code-block__header");
  assert.deepEqual(childrenOf(header), [
    "code-block__title",
    "code-block__lang",
    "code-block__button download-code-button",
    "copy-code-button",
  ]);
  const dl = find<HTMLButtonElement>(".download-code-button", header);
  assert.equal(dl.textContent, "Download");
  assert.equal(dl.getAttribute("aria-label"), "Download demo.py");

  await press(dl);
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0]?.name, "demo.py");
  assert.equal(await downloads[0]?.content.text(), "import math\nprint(math.pi)\n");
  assert.equal(find("[role=status]").textContent, "Downloaded demo.py");
});
