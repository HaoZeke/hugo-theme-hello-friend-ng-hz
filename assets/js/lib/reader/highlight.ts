// Colors parts of the text on the page. Its elements stay as they are, so no place in it changes.

import { type ChapterText, foldsAround, type Part, rangeOf } from "./text.ts";

/**
 * Gives a color to these parts of a chapter, and takes it from every other one. scss/reader.scss has
 * the color under this name. Where two of them meet, the one with the higher priority is seen.
 */
export function colorParts(
  name: string,
  text: ChapterText | undefined,
  parts: readonly Part[],
  priority = 0,
): void {
  if (!("Highlight" in window)) return; // The lists beside the text work in every browser.
  const highlight = new Highlight();
  highlight.priority = priority;
  const colorAgain = (): void => {
    if (CSS.highlights.get(name) === highlight) colorParts(name, text, parts, priority);
  };
  // Safari gives the color of words that are folded away to the next line in view. They have none until
  // they are unfolded.
  const color = (chapter: ChapterText, part: Part): void => {
    const folds = foldsAround(chapter, part);
    if (folds.every(({ open }) => open)) highlight.add(rangeOf(chapter, part.from, part.to));
    for (const fold of folds) fold.addEventListener("toggle", colorAgain, { once: true });
  };
  if (text) parts.forEach((part) => color(text, part));
  CSS.highlights.set(name, highlight);

  // A drawn formula has no text that the browser could color. It gets a class with the same name.
  for (const { node, start, end } of text?.pieces ?? []) {
    if (node instanceof Element) node.classList.toggle(name, parts.some(({ from, to }) => from < end && start < to));
  }
}
