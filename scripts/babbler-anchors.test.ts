// Babbler W3C TextQuoteSelector bridge: selection toolbar Comment action, margin markers,
// lazy iframe hydration, and bidirectional article/comment jumps.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
  hydrateBabbler,
  matchSelector,
  mountBabblerAnchors,
  parseAnchorsFromList,
  parseAnchorsFromTrees,
  parseSelector,
  selectorFromRange,
} from "../assets/js/lib/babbler-anchors.ts";
import { lettersIn } from "../assets/js/lib/reader/letters.ts";
import { readText } from "../assets/js/lib/reader/text.ts";
import { mountSelectionQuote } from "../assets/js/lib/selection-quote.ts";
import { answerFetches } from "./test-support/network.ts";
import { click, find, openPage, press, settle } from "./test-support/page.ts";
import { addPopovers } from "./test-support/popover.ts";

const HOST = "https://comments.example.com";
const PAGE = "https://example.org/posts/ice/";

function mountMockFrame(container: HTMLElement, origin = HOST) {
  const sent: Array<{ data: unknown; origin: string }> = [];
  const frame = document.createElement("iframe");
  frame.src = `${origin}/embed.html`;
  frame.dataset.babblerOrigin = origin;
  const contentWindow = {
    postMessage: (data: unknown, targetOrigin: string) => {
      sent.push({ data, origin: targetOrigin });
    },
  } as unknown as Window;
  Object.defineProperty(frame, "contentWindow", { value: contentWindow, configurable: true });
  container.append(frame);
  frame.dispatchEvent(new Event("load"));
  return {
    frame,
    received: () => sent.splice(0),
    send: (data: unknown, fromOrigin = origin) => {
      window.dispatchEvent(new window.MessageEvent("message", { data, origin: fromOrigin, source: contentWindow }));
    },
  };
}

function mockSelection(node: Node, start: number, end: number, selectedText: string): void {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  range.getBoundingClientRect = () =>
    ({ left: 100, top: 200, width: 140, height: 20, right: 240, bottom: 220 }) as DOMRect;
  document.getSelection = () =>
    ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => range,
      toString: () => selectedText,
      removeAllRanges: () => {},
    }) as unknown as Selection;
}

test("parseSelector validates W3C TextQuoteSelector fail-closed on type, size, and bidi/control chars", () => {
  assert.deepEqual(
    parseSelector({
      type: "TextQuoteSelector",
      exact: "  ice floats on water  ",
      prefix: "Cold ",
      suffix: " gently.",
    }),
    {
      type: "TextQuoteSelector",
      exact: "ice floats on water",
      prefix: "Cold ",
      suffix: " gently.",
    },
  );

  // Whitespace-only prefix/suffix are omitted.
  assert.deepEqual(
    parseSelector({ type: "TextQuoteSelector", exact: "water", prefix: "   ", suffix: "" }),
    { type: "TextQuoteSelector", exact: "water" },
  );

  // Wrong type, empty exact, oversized exact/context, control chars, or bidi overrides are rejected.
  assert.equal(parseSelector({ type: "RangeSelector", exact: "water" }), undefined);
  assert.equal(parseSelector({ type: "TextQuoteSelector", exact: "   " }), undefined);
  assert.equal(parseSelector({ type: "TextQuoteSelector", exact: "a".repeat(1001) }), undefined);
  assert.equal(parseSelector({ type: "TextQuoteSelector", exact: "ok", prefix: "p".repeat(257) }), undefined);
  assert.equal(parseSelector({ type: "TextQuoteSelector", exact: "ok", suffix: "s".repeat(257) }), undefined);
  assert.equal(parseSelector({ type: "TextQuoteSelector", exact: "bad\u202Etext" }), undefined);
  assert.equal(parseSelector({ type: "TextQuoteSelector", exact: "bad\x07text" }), undefined);
});

test("selectorFromRange extracts exact quote plus bounded 32-char prefix/suffix and strips bidi chars", (t) => {
  openPage(
    t,
    `<article><div class="post-content"><p id="p1">Before context alpha beta gamma delta ice floats on liquid water after context epsilon zeta eta.</p></div></article>`,
    PAGE,
  );
  const content = find(".post-content");
  const chapterText = readText(content);
  const textNode = find("#p1").firstChild!;
  const range = document.createRange();
  const full = textNode.textContent ?? "";
  const start = full.indexOf("ice floats");
  const end = start + "ice floats on liquid water".length;
  range.setStart(textNode, start);
  range.setEnd(textNode, end);

  const selector = selectorFromRange(chapterText, range);
  assert.ok(selector);
  assert.equal(selector.type, "TextQuoteSelector");
  assert.equal(selector.exact, "ice floats on liquid water");
  assert.equal(selector.prefix, "e context alpha beta gamma delta");
  assert.equal(selector.suffix, "after context epsilon zeta eta.");
  assert.ok((selector.prefix?.length ?? 0) <= 32);
  assert.ok((selector.suffix?.length ?? 0) <= 32);

  // Multibyte clamping preserves valid UTF-8 code points within 1000 bytes.
  const longMulti = "λ".repeat(700);
  find("#p1").textContent = longMulti;
  const multiText = readText(content);
  const multiRange = document.createRange();
  multiRange.setStart(find("#p1").firstChild!, 0);
  multiRange.setEnd(find("#p1").firstChild!, 700);
  const multiSelector = selectorFromRange(multiText, multiRange);
  assert.ok(multiSelector);
  assert.ok(new TextEncoder().encode(multiSelector.exact).length <= 1000);
  assert.equal(multiSelector.exact, "λ".repeat(500));
});

test("parseAnchorsFromTrees collects nested visible anchors and skips deleted or pending comments", () => {
  const anchors = parseAnchorsFromTrees([
    {
      id: "c1",
      user_name: "Ada",
      deleted: false,
      selector: { type: "TextQuoteSelector", exact: "first quote" },
      replies: [
        {
          id: "c2",
          user_name: "Emmy",
          deleted: false,
          selector: { type: "TextQuoteSelector", exact: "nested quote" },
          replies: [],
        },
        {
          id: "c3",
          user_name: "Hidden",
          deleted: true,
          selector: { type: "TextQuoteSelector", exact: "deleted quote" },
          replies: [],
        },
        {
          id: "c4",
          user_name: "Pending",
          awaiting_approval: true,
          selector: { type: "TextQuoteSelector", exact: "pending quote" },
          replies: [],
        },
      ],
    },
  ]);

  assert.equal(anchors.length, 2);
  assert.equal(anchors[0]?.id, "c1");
  assert.equal(anchors[0]?.replyCount, 1);
  assert.equal(anchors[1]?.id, "c2");
  assert.equal(anchors[1]?.author, "Emmy");

  assert.equal(parseAnchorsFromList([{ id: "c9", author: "Grace", selector: { type: "TextQuoteSelector", exact: "ok" } }]).length, 1);
});

function setupArticle(t: TestContext, extraCommentsMarkup = "", selectionQuotes = true) {
  openPage(
    t,
    `<article><div class="post-content">
       <p id="p1">Cold ice floats gently on liquid water in winter.</p>
       <p id="p2">Repeated phrase here and another thought.</p>
       <details id="d1"><summary>Hidden proof</summary><p id="p3">Repeated phrase here inside the folded proof.</p></details>
     </div></article>
     <div id="comments">
       <div id="ttech-comments"
         data-site="demo-site"
         data-page="${PAGE}"
         data-host="${HOST}"
         data-babbler-host="${HOST}"
         data-babbler-origin="${HOST}"
         ${selectionQuotes ? 'data-babbler-selection-quotes="true"' : ""}></div>
       ${extraCommentsMarkup}
     </div>`,
    PAGE,
  );
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
}

test("Comment button hydrates lazy template, queues selector, and delivers on ttech-comments-anchors", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  setupArticle(t, `<template data-when-near><span data-hydrated="1"></span></template>`);
  const openPopover = addPopovers(t);
  const requests = answerFetches(t, () => Response.json([]));

  mountSelectionQuote(document, document.body);
  mountBabblerAnchors(document);
  await settle();

  // Initial cookieless fetch happened for the page.
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0]?.url,
    `${HOST}/api/comments?site=demo-site&url=${encodeURIComponent("https://example.org/posts/ice")}`,
  );
  assert.equal(requests[0]?.init.credentials, "omit");
  assert.equal(requests[0]?.init.referrerPolicy, "no-referrer");

  const textNode = find("#p1").firstChild!;
  mockSelection(textNode, 5, 22, "ice floats gently");
  document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  t.mock.timers.tick(50);
  assert.equal(openPopover()?.className, "selection-quote");

  // Click Comment -> unpacks lazy <template> immediately.
  const commentBtn = find("[data-babbler-quote-comment]");
  assert.equal(commentBtn.textContent, "Comment");
  click(commentBtn);
  assert.ok(document.querySelector('[data-hydrated="1"]'), "lazy template was hydrated immediately");
  assert.equal(document.querySelector("template[data-when-near]"), null);

  // Now Babbler widget mounts its iframe and broadcasts initial anchors.
  const frame = mountMockFrame(find("#ttech-comments"));
  // On load it delivers select-quote once; on ttech-comments-anchors it flushes cleanly and clears queue.
  assert.equal(frame.received().length, 1);
  frame.send({ type: "ttech-comments-anchors", anchors: [] });
  const delivered = frame.received();
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0]?.origin, HOST);
  assert.deepEqual(delivered[0]?.data, {
    type: "ttech-comments-select-quote",
    selector: {
      type: "TextQuoteSelector",
      exact: "ice floats gently",
      prefix: "Cold",
      suffix: "on liquid water in winter. Repea",
    },
  });

  // Subsequent anchor broadcasts do NOT re-send the already-flushed selector.
  frame.send({ type: "ttech-comments-anchors", anchors: [] });
  assert.deepEqual(frame.received(), []);
});

test("initial fetch renders margin markers and clicking focuses single or multi-anchor comments", async (t) => {
  setupArticle(t);
  addPopovers(t);
  answerFetches(t, () =>
    Response.json([
      {
        id: "c-one",
        user_name: "Ada",
        deleted: false,
        selector: { type: "TextQuoteSelector", exact: "ice floats gently", prefix: "Cold", suffix: "on liquid" },
        replies: [],
      },
      {
        id: "c-two",
        user_name: "Emmy",
        deleted: false,
        selector: { type: "TextQuoteSelector", exact: "Repeated phrase here", prefix: "", suffix: "and another" },
        replies: [],
      },
      {
        id: "c-three",
        user_name: "Grace",
        deleted: false,
        selector: { type: "TextQuoteSelector", exact: "another thought", prefix: "and", suffix: "." },
        replies: [],
      },
    ]),
  );

  mountBabblerAnchors(document);
  await settle();

  const p1Marker = find("#p1 .babbler-anchor-marker");
  assert.equal(p1Marker.textContent, "1");
  assert.equal(p1Marker.getAttribute("aria-label"), "1 comment on this passage");

  const p2Marker = find("#p2 .babbler-anchor-marker");
  assert.equal(p2Marker.textContent, "2");
  assert.equal(p2Marker.getAttribute("aria-label"), "2 comments on this passage");
  assert.equal(p2Marker.getAttribute("aria-haspopup"), "dialog");

  const frame = mountMockFrame(find("#ttech-comments"));
  // Single-anchor marker jumps straight to c-one.
  click(p1Marker);
  const immediate = frame.received();
  assert.deepEqual(immediate[0]?.data, { type: "ttech-comments-focus-comment", id: "c-one" });

  // Multi-anchor marker opens accessible chooser popover; Escape closes it; picking item focuses c-three.
  click(p2Marker);
  assert.ok(document.querySelector(".babbler-anchor-menu"));
  press(document.body, "Escape");
  assert.equal(document.querySelector(".babbler-anchor-menu"), null);

  click(p2Marker);
  click(find('[data-babbler-anchor-jump="c-three"]'));
  assert.equal(document.querySelector(".babbler-anchor-menu"), null);
  assert.deepEqual(frame.received().at(-1)?.data, { type: "ttech-comments-focus-comment", id: "c-three" });
});

test("ttech-comments-jump-quote reveals folded details, highlights block, and ignores untrusted origins", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  setupArticle(t);
  answerFetches(t, () => Response.json([]));
  mountBabblerAnchors(document);
  await settle();

  const frame = mountMockFrame(find("#ttech-comments"));
  const details = find<HTMLDetailsElement>("#d1");
  assert.equal(details.open, false);

  // Untrusted origin is rejected.
  frame.send(
    {
      type: "ttech-comments-jump-quote",
      selector: { type: "TextQuoteSelector", exact: "Repeated phrase here", suffix: "inside the folded proof." },
    },
    "https://evil.example",
  );
  assert.equal(details.open, false);
  assert.equal(find("#p3").classList.contains("babbler-anchor-block--jumped"), false);

  // Trusted origin unfolds <details> and highlights the exact disambiguated paragraph (#p3, not #p2).
  frame.send({
    type: "ttech-comments-jump-quote",
    selector: { type: "TextQuoteSelector", exact: "Repeated phrase here", suffix: "inside the folded proof." },
  });
  assert.equal(details.open, true);
  assert.equal(find("#p3").classList.contains("babbler-anchor-block--jumped"), true);
  assert.equal(find("#p2").classList.contains("babbler-anchor-block--jumped"), false);

  // Temporary highlight clears after timeout.
  t.mock.timers.tick(2500);
  assert.equal(find("#p3").classList.contains("babbler-anchor-block--jumped"), false);
});

test("mountBabblerAnchors stays completely inert when data-babbler-selection-quotes is absent", async (t) => {
  setupArticle(t, "", false);
  const requests = answerFetches(t, () => Response.json([]));
  mountBabblerAnchors(document);
  await settle();
  assert.equal(requests.length, 0);
  assert.equal(hydrateBabbler(find("#ttech-comments")), false);
  const content = find(".post-content");
  const chapter = readText(content);
  assert.equal(
    matchSelector(chapter, lettersIn(chapter.text), content, { type: "TextQuoteSelector", exact: "nonexistent text" }),
    undefined,
  );
});
