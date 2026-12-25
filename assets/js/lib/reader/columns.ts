// Where an element stands in the columns of a chapter. It has a box in each one that has some of it.

/** Whether an element is in a fold that is closed. Safari gives it a box even so, but not a true one. */
export const isFolded = (element: Element): boolean =>
  element.closest("details:not([open]) > :not(summary)") !== null;

/** The height of an element that is not cut. Safari can leave an empty part of it in the column before. */
export const heightOf = (element: Element): number => [...element.getClientRects()].at(-1)?.height ?? 0;

/** The boxes of the letters and pictures in an element. */
export function lettersIn(element: Element): DOMRect[] {
  const letters = document.createRange();
  letters.selectNodeContents(element);
  return [...letters.getClientRects()].filter(({ width }) => width > 0);
}

/** The parts of an element, one for each column that has some of it, but not an empty one before its words. */
export function partsOf(element: Element): DOMRect[] {
  const parts = [...element.getClientRects()];
  if (parts.length < 2) return parts;
  const [first] = lettersIn(element);
  return first ? parts.filter(({ right }) => right > first.left) : parts.slice(-1);
}
