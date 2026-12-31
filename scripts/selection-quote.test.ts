// Text Fragment permalink builder, quoted citation formatter, and blog selection toolbar.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildTextFragmentUrl,
  encodeFragmentPart,
  formatQuotedCitation,
  mountSelectionQuote,
  readCitationMeta,
} from "../assets/js/lib/selection-quote.ts";
import { click, find, openPage, press, settle } from "./test-support/page.ts";
import { addPopovers } from "./test-support/popover.ts";

test("encodeFragmentPart percent-encodes hyphens, commas, and spaces per WICG Text Fragments", () => {
  assert.equal(encodeFragmentPart("non-equilibrium, free-energy"), "non%2Dequilibrium%2C%20free%2Denergy");
});

test("buildTextFragmentUrl encodes short selections verbatim and long selections as start,end anchors", () => {
  assert.equal(
    buildTextFragmentUrl("https://example.org/posts/ice/#old", "Ice floats on liquid water.", "Before cold", "after melt"),
    "https://example.org/posts/ice/#:~:text=Before%20cold-,Ice%20floats%20on%20liquid%20water.,-after%20melt",
  );

  const longQuote =
    "One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen";
  assert.equal(
    buildTextFragmentUrl("https://example.org/posts/ice/", longQuote),
    "https://example.org/posts/ice/#:~:text=One%20two%20three%20four,thirteen%20fourteen%20fifteen%20sixteen",
  );
});

test("readCitationMeta and formatQuotedCitation build clean Markdown quotes with attribution", (t) => {
  openPage(
    t,
    `<link rel="canonical" href="https://example.org/posts/ice/">
     <meta name="citation_author" content="Ada Lovelace">
     <meta name="citation_author" content="Emmy Noether">
     <meta name="citation_publication_date" content="2026/05/12">
     <meta name="citation_title" content="Notes on Ice">
     <meta name="citation_doi" content="10.59350/abc123">`,
    "https://example.org/posts/ice/",
  );
  const meta = readCitationMeta(document, location.href);
  assert.deepEqual(meta, {
    authors: ["Ada Lovelace", "Emmy Noether"],
    year: "2026",
    title: "Notes on Ice",
    url: "https://doi.org/10.59350/abc123",
  });
  assert.equal(
    formatQuotedCitation("Ice floats on water.", meta),
    '> "Ice floats on water."\n>\n> -- Ada Lovelace, Emmy Noether (2026), Notes on Ice, https://doi.org/10.59350/abc123',
  );
});

test("mountSelectionQuote shows a popover toolbar for article selections and copies link or quote", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  openPage(
    t,
    `<link rel="canonical" href="https://example.org/posts/ice/">
     <meta name="citation_author" content="Ada Lovelace">
     <meta name="citation_publication_date" content="2026/05/12">
     <meta name="citation_title" content="Notes on Ice">
     <article><div class="post-content">
       <p id="p1">Cold ice floats gently on liquid water.</p>
       <pre><code id="c1">let x = 42 + 99;</code></pre>
     </div></article>`,
    "https://example.org/posts/ice/",
  );
  const openPopover = addPopovers(t);
  let clipboardText = "";
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (text: string) => {
        clipboardText = text;
      },
    },
    configurable: true,
  });

  mountSelectionQuote(document, document.body);
  // No toolbar exists in the DOM before any selection occurs.
  assert.equal(document.querySelector(".selection-quote"), null);

  const textNode = find("#p1").firstChild!;
  const mockSelection = (node: Node, start: number, end: number, text: string) => {
    const range = {
      startContainer: node,
      startOffset: start,
      endContainer: node,
      endOffset: end,
      getBoundingClientRect: () => ({ left: 100, top: 200, width: 120, height: 20, right: 220, bottom: 220 }) as DOMRect,
    };
    document.getSelection = () =>
      ({
        isCollapsed: false,
        rangeCount: 1,
        getRangeAt: () => range,
        toString: () => text,
      }) as unknown as Selection;
  };

  // Code selections are ignored.
  mockSelection(find("#c1").firstChild!, 0, 14, "let x = 42 + 99");
  document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  t.mock.timers.tick(50);
  assert.equal(openPopover(), undefined);

  // Prose selection opens the toolbar.
  mockSelection(textNode, 5, 22, "ice floats gently");
  document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  t.mock.timers.tick(50);
  assert.equal(openPopover()?.className, "selection-quote");

  click(find("[data-quote-link]"));
  await settle();
  assert.equal(
    clipboardText,
    "https://example.org/posts/ice/#:~:text=Cold-,ice%20floats%20gently,-on%20liquid%20water.",
  );

  click(find("[data-quote-copy]"));
  await settle();
  assert.equal(
    clipboardText,
    '> "ice floats gently"\n>\n> -- Ada Lovelace (2026), Notes on Ice, https://example.org/posts/ice/#:~:text=Cold-,ice%20floats%20gently,-on%20liquid%20water.',
  );

  // Escape dismisses cleanly.
  assert.equal(press(document.body, "Escape").defaultPrevented, true);
  assert.equal(openPopover(), undefined);
});
