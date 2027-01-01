// Colors parts of the text on the page. Its elements stay as they are, so no place in it changes.

import { type ChapterText, foldsAround, indexAt, type Part, rangeOf } from "./text.ts";

/** Elements that currently carry each highlight class per chapter text, so updates stay O(parts) instead of O(pieces). */
const coloredByText = new WeakMap<ChapterText, Map<string, Set<Element>>>();

/**
 * Tells the styles that the page has a highlight. The rules for the colors ask for this mark. Without it they would
 * count for every element of a text from the start, and a browser would need twice the time for the styles of an
 * article, although most readers never color anything.
 */
function markPage(): void {
  const { dataset } = document.body;
  if (!("highlights" in dataset)) dataset.highlights = "";
}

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
  const existing = CSS.highlights.get(name);
  if (!parts.length) {
    if (!existing || existing.size > 0 || existing.priority !== priority) {
      const empty = new Highlight();
      empty.priority = priority;
      CSS.highlights.set(name, empty);
    }
  } else {
    markPage();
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
  }

  // A drawn formula has no text that the browser could color. It gets a class with the same name.
  if (!text) return;
  let byName = coloredByText.get(text);
  const previous = byName?.get(name);
  if (!parts.length && !previous?.size) return;

  const next = new Set<Element>();
  const { pieces } = text;
  for (const { from, to } of parts) {
    if (from >= to) continue;
    for (let index = indexAt(pieces, from); index < pieces.length; index += 1) {
      const piece = pieces[index];
      if (!piece || piece.start >= to) break;
      if (piece.node instanceof Element) next.add(piece.node);
    }
  }

  if (previous) {
    for (const element of previous) {
      if (!next.has(element)) element.classList.remove(name);
    }
  }
  for (const element of next) {
    if (!previous?.has(element)) element.classList.add(name);
  }
  if (next.size) {
    if (!byName) {
      byName = new Map();
      coloredByText.set(text, byName);
    }
    byName.set(name, next);
  } else {
    byName?.delete(name);
  }
}
