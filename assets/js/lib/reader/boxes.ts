// A figure, a short quote or note, and a few rows of code stay whole on a page, as the styles say. One that is
// higher than a page cannot, and every browser puts such a box somewhere else. So it is told apart here, and can
// go on in the next column like any other text.

import { isFolded, partsOf } from "./columns.ts";

/** What the styles can keep whole. */
const BOXES = "figure, blockquote, .alert, .sidenote, .code-block[data-rows]";

/** Those that can be seen. A fold is measured when it opens. */
const boxesIn = (text: Element): HTMLElement[] => {
  const boxes = [...text.querySelectorAll<HTMLElement>(BOXES)];
  return text.querySelector("details:not([open])") ? boxes.filter((box) => !isFolded(box)) : boxes;
};

const isParted = (box: Element): boolean => partsOf(box).length > 1;

/** Whether a box is parted that the styles keep whole. */
const isCut = (box: Element): boolean =>
  box.getClientRects().length > 1 && getComputedStyle(box).breakInside === "avoid" && isParted(box);

/** Forgets which boxes are higher than a page, and which begin a column. */
export function freeBoxes(text: Element): void {
  for (const box of text.querySelectorAll<HTMLElement>("[data-whole]")) delete box.dataset.whole;
}

/**
 * Tells the styles which boxes are higher than a page. To find out, a box begins a column for a moment. Safari
 * gets to know its height that way too. It would go by the height from before a change, and then cut a picture in
 * two, or part a figure from its caption although a page has room for both.
 */
export function measureBoxes(text: Element): void {
  const boxes = boxesIn(text).filter((box) => box.dataset.whole || isCut(box));
  if (!boxes.length) return;
  for (const box of boxes) {
    // A break within another box would part that one.
    if (boxes.some((other) => other !== box && other.contains(box))) delete box.dataset.whole;
    else box.dataset.whole = "next";
  }
  const parted = new Set(boxes.filter(isParted)); // The browser lays the chapter out once for all of them.
  for (const box of boxes) {
    if (parted.has(box)) box.dataset.whole = "no";
    else delete box.dataset.whole;
  }
}

/**
 * Begins the next column with each box that is parted although a page has room for it. Safari 17 parts one again
 * when something above it has got another height. What follows moves along, so one box is looked at after the other.
 */
export function movePartedBoxes(text: Element): void {
  for (const box of boxesIn(text)) {
    if (isCut(box)) box.dataset.whole = "next";
  }
}
