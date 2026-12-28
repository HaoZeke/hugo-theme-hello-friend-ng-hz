// Folds long blocks of code. The first lines stay in view, and a button below them shows the others.

import { byId, fragmentTarget, scrollBehavior } from "./lib/dom.ts";
import { t } from "./lib/i18n.ts";

const MAX_LINES = 17;
const LINES_IN_VIEW = 13; // Fewer, so there is always something to unfold.
const TAB = " ".repeat(4); // A tab takes no more columns than these.

const target = fragmentTarget(location.hash);
let number = 0;

const linesOf = (code: Element): string[] => (code.textContent ?? "").replace(/\n$/, "").split("\n");

/** Everything in a listing that comes after the lines in view. */
function rangeBelow(code: Element): Range {
  let place = linesOf(code).slice(0, LINES_IN_VIEW).join("\n").length + 1;
  const texts = document.createTreeWalker(code, window.NodeFilter.SHOW_TEXT);
  let text = texts.nextNode() as Text;
  while (place > text.length) {
    place -= text.length;
    text = texts.nextNode() as Text;
  }
  const range = document.createRange();
  range.selectNodeContents(code);
  if (place < text.length) {
    range.setStart(text, place);
  } else {
    // Behind the elements that end here too. From within them, the range would take empty copies along.
    let last: Node = text;
    while (!last.nextSibling && last.parentNode !== code) last = last.parentNode as Node;
    range.setStartAfter(last);
  }
  return range;
}

/**
 * Puts the lines below the fold into a part that can be hidden, and returns it. The part is in a shadow
 * tree, because the reader views of browsers leave out everything in the page itself that is hidden.
 */
function splitOff(code: Element): HTMLElement {
  const lines = document.createElement("span");
  lines.className = "code-below";
  lines.append(rangeBelow(code).extractContents());
  code.append(lines);

  const part = document.createElement("div");
  part.setAttribute("part", "lines"); // Its name in style sheets.
  part.append(document.createElement("slot"));
  lines.attachShadow({ mode: "open" }).append(part);
  // While it is hidden it takes the width of the longest line, so the lines above it stay in their place.
  // The template has counted the columns of a fenced listing. Here they are counted for the others.
  const width = Math.max(...linesOf(lines).map((line) => line.replace(/\t/g, TAB).length));
  part.style.containIntrinsicInlineSize = `calc(var(--code-columns, ${width}) * 1ch)`;
  return part;
}

function mountFold(block: HTMLElement): void {
  // Line numbers in a table are a listing of their own.
  const listings = [...block.querySelectorAll("pre")].map((pre) => pre.querySelector("code") ?? pre);
  if (!listings.some((code) => linesOf(code).length > MAX_LINES)) return;
  const parts = listings.filter((code) => linesOf(code).length > LINES_IN_VIEW).map(splitOff);

  number += 1;
  while (byId(`code-example-${number}`)) number += 1;
  const name = t("codeExample", "code example {number}", { number });
  block.id ||= `code-example-${number}`;

  const wrapper = block.closest(".highlight-wrapper"); // It also holds the header bar.
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button fold";
  button.setAttribute("aria-controls", block.id);

  const show = (open: boolean): void => {
    const action = open ? t("collapseCode", "Collapse code") : t("expandCode", "Expand code");
    block.toggleAttribute("data-folded", !open);
    for (const part of parts) part.hidden = open ? false : "until-found";
    // The room that the browser keeps for the listing while it is far from the view.
    block.style.setProperty("--code-lines", open ? "" : String(LINES_IN_VIEW));
    button.textContent = action;
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", t("codeFoldLabel", "{action}, {name}", { action, name }));
  };
  button.addEventListener("click", () => {
    const open = block.hasAttribute("data-folded");
    show(open);
    if (!open) (wrapper ?? block).scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
  });
  // The browser is about to show a line that its search has found, or that a link leads to.
  for (const part of parts) part.addEventListener("beforematch", () => show(true));

  show(target !== null && block.contains(target));
  if (wrapper) wrapper.append(button);
  else block.after(button);
}

document.querySelectorAll<HTMLElement>(".highlight").forEach(mountFold);
