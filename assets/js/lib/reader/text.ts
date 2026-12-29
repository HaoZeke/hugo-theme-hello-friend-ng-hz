// The text of a chapter as one string. A place in the chapter is then a number, which stays the same
// when the text gets another size or a formula is drawn, and which leads back to a line on the page.

import { isShown, isText } from "../dom.ts";

/** Elements that stand within a line. Every other one starts and ends a line of its own. */
const INLINE = new Set(
  "a abbr b bdi bdo button cite code data del dfn em i ins kbd mark q s samp small span strong sub sup time u var".split(" "),
);
const PICTURES = new Set(["img", "svg", "math", "video"]);
const PICTURE = "\uFFFC"; // The sign of Unicode for an object that stands in a text.
/** Numbers of lines and footnotes, the lines below a title, and what a script has added. */
const LEFT_OUT =
  "button, .footnote-ref, .footnote-backref, .chapter-meta, .ln, .lnt, .code-block__header, .screen-reader-text";
/** What scrolls in a box of its own when it is too wide for the page. */
export const SCROLLS = ".table-scroll, .lntable";

/** The part of the text that is in one node: a text node, a picture or a formula. */
export interface Piece {
  node: Text | Element;
  start: number;
  end: number;
}

export interface ChapterText {
  text: string;
  pieces: readonly Piece[];
}

/** A part of the text: from one place up to another. */
export interface Part {
  from: number;
  to: number;
}

/** A part of the text for a list. White space becomes one space, and a picture leaves nothing. */
export function inOneLine(text: string): string {
  return text.replaceAll(PICTURE, "").replace(/\s+/g, " ");
}

/** Reads the text of a chapter. It is the same before and after the chapter was put into the page. */
export function readText(chapter: Element): ChapterText {
  const parts: string[] = [];
  const pieces: Piece[] = [];
  let length = 0;
  let isAtBreak = true;

  const write = (content: string): void => {
    if (!content) return;
    parts.push(content);
    length += content.length;
    isAtBreak = /\s$/.test(content);
  };
  const writePiece = (node: Text | Element, content: string): void => {
    if (content.trim()) pieces.push({ node, start: length, end: length + content.length });
    write(content);
  };
  const visit = (node: Node): void => {
    if (isText(node)) return writePiece(node, node.data);
    if (!isElement(node) || node.matches(LEFT_OUT)) return;
    const tex = node.getAttribute("data-tex");
    if (tex !== null) return writePiece(node, tex);
    if (PICTURES.has(node.localName)) return writePiece(node, PICTURE);
    const isBlock = !INLINE.has(node.localName);
    if (isBlock && !isAtBreak) write("\n");
    node.childNodes.forEach(visit);
    if (isBlock && !isAtBreak) write("\n");
  };
  visit(chapter);
  return { text: parts.join(""), pieces };
}

/** The first place that is not before the part in view. The function says this of the box of a line. */
export function firstInView({ pieces }: ChapterText, isPast: (box: DOMRect) => boolean): number {
  const at = firstWhere(pieces.length, (index) => {
    const last = firstShown(pieces, index)?.boxes.at(-1);
    return !last || !isPast(last);
  });
  const piece = firstShown(pieces, at)?.piece ?? pieces.at(-1);
  if (!piece) return 0;
  const inPiece = firstWhere(piece.end - piece.start, (index) => {
    const line = lineIn(piece, index);
    return !line || !isPast(line);
  });
  return piece.start + inPiece;
}

/** The line at a place, or the next one when that is folded away. */
export function boxAt({ pieces }: ChapterText, offset: number): DOMRect | undefined {
  const index = indexAt(pieces, offset);
  const piece = pieces[index];
  const line = piece && lineIn(piece, Math.max(0, offset - piece.start));
  return line ?? firstShown(pieces, index + 1)?.boxes[0];
}

/** The first line of an element, or the box of one without text of its own, such as the number of a footnote. */
export function lineOf({ pieces }: ChapterText, element: Element): DOMRect | undefined {
  const piece = pieces.find(({ node }) => element.contains(node));
  return boxesOf(piece ?? { node: element, start: 0, end: 0 })[0];
}

/** Whether the text at a place has a line on the page. It has none while it is folded away. */
export function isOnPage({ pieces }: ChapterText, offset: number): boolean {
  const piece = pieces[indexAt(pieces, offset)];
  return piece !== undefined && boxesOf(piece).length > 0;
}

/** The element whose lines a node stands in, such as a paragraph. A link within a line does not count. */
export function blockOf(node: Node): Element | null {
  let element = node.parentElement;
  while (element && INLINE.has(element.localName)) element = element.parentElement;
  return element;
}

/** The element of a chapter with this ID. Something else on the page can have the same one. */
export function elementIn(chapter: ParentNode, id: string): HTMLElement | null {
  return [...chapter.querySelectorAll<HTMLElement>("[id]")].find((element) => element.id === id) ?? null;
}

/** The place where an element of the chapter begins. */
export function offsetOf({ pieces }: ChapterText, element: Element): number {
  const { DOCUMENT_POSITION_PRECEDING: BEFORE, DOCUMENT_POSITION_CONTAINS: AROUND } = Node;
  const at = firstWhere(pieces.length, (index) => {
    const node = pieces[index]?.node ?? null;
    return !node || (element.compareDocumentPosition(node) & (BEFORE | AROUND)) !== BEFORE;
  });
  return (pieces[at] ?? pieces.at(-1))?.start ?? 0;
}

/** Marks out a part of the text on the page. */
export function rangeOf({ pieces }: ChapterText, from: number, to: number): Range {
  const range = document.createRange();
  const first = pieces[indexAt(pieces, from)];
  const last = pieces[indexAt(pieces, to - 1)];
  if (first && isText(first.node)) range.setStart(first.node, Math.max(0, from - first.start));
  else if (first) range.setStartBefore(first.node);
  if (last && isText(last.node)) range.setEnd(last.node, Math.max(0, to - last.start));
  else if (last) range.setEndAfter(last.node);
  return range;
}

/**
 * The part of the text that is marked out on the page, or undefined when it has no words. White space
 * and pictures at its ends do not belong to it. A formula counts as a whole.
 */
export function partIn({ text, pieces }: ChapterText, range: Range): Part | undefined {
  const touched = pieces.filter(({ node }) => range.intersectsNode(node));
  const first = touched[0];
  const last = touched.at(-1);
  if (!first || !last) return undefined;
  const isEmpty = (at: number): boolean => /[\s\uFFFC]/.test(text.charAt(at));
  let from = first.start + (isText(first.node) && range.startContainer === first.node ? range.startOffset : 0);
  let to = isText(last.node) && range.endContainer === last.node ? last.start + range.endOffset : last.end;
  while (from < to && isEmpty(from)) from += 1;
  while (from < to && isEmpty(to - 1)) to -= 1;
  return from < to ? { from, to } : undefined;
}

/** Every <details> that holds the whole part, and folds it away while it is closed. Its title stays in view. */
export function foldsAround({ pieces }: ChapterText, { from, to }: Part): HTMLDetailsElement[] {
  const first = pieces[indexAt(pieces, from)]?.node ?? null;
  const last = pieces[indexAt(pieces, to - 1)]?.node ?? null;
  const folds: HTMLDetailsElement[] = [];
  for (let element = first?.parentElement; element; element = element.parentElement) {
    if (element.localName !== "details" || !element.contains(last)) continue;
    if (!element.querySelector(":scope > summary")?.contains(first)) folds.push(element as HTMLDetailsElement);
  }
  return folds;
}

/** Brings a place into view in what stands around it: opens what folds it away, and scrolls a wide table. Returns any folds it opened. */
export function reveal(text: ChapterText, offset: number): HTMLDetailsElement[] {
  const opened: HTMLDetailsElement[] = [];
  for (const fold of foldsAround(text, { from: offset, to: offset + 1 })) {
    if (!fold.open) {
      fold.open = true;
      opened.push(fold);
    }
  }
  const piece = text.pieces[indexAt(text.pieces, offset)];
  const element = piece?.node.parentElement;
  const frame = element?.closest<HTMLElement>(SCROLLS);
  if (!piece || !element || !frame || !isShown(element)) return opened;
  scrollToElement(frame, element);
  const [line] = linesOf(piece, Math.max(0, offset - piece.start));
  if (!line) return opened;
  const { left, top } = scrolledTo(frame, line);
  frame.scrollBy({ left: line.left - left, top: line.top - top, behavior: "instant" });
  return opened;
}

/**
 * Scrolls a box to an element by its place in the box. The lines of the element do not tell this in
 * Safari: what is below the part of a table in view has a box in the next column of the page there.
 */
function scrollToElement(frame: HTMLElement, element: HTMLElement): void {
  let left = 0;
  let top = 0;
  let part = element;
  while (part !== frame && frame.contains(part.offsetParent)) {
    left += part.offsetLeft;
    top += part.offsetTop;
    part = part.offsetParent as HTMLElement;
  }
  const x = Math.min(left, Math.max(frame.scrollLeft, left + element.offsetWidth - frame.clientWidth));
  const y = Math.min(top, Math.max(frame.scrollTop, top + element.offsetHeight - frame.clientHeight));
  frame.scrollTo({ left: x, top: y, behavior: "instant" });
}

/** The piece that a place is in, or the next one when it is between two. */
export function indexAt(pieces: readonly Piece[], offset: number): number {
  return firstWhere(pieces.length, (index) => (pieces[index]?.end ?? 0) > offset);
}

/** The first piece from this one on that has a place on the page. What is folded away has none. */
function firstShown(pieces: readonly Piece[], index: number): { piece: Piece; boxes: DOMRect[] } | undefined {
  for (const piece of pieces.slice(index)) {
    const boxes = boxesOf(piece);
    if (boxes.length) return { piece, boxes };
  }
  return undefined;
}

/**
 * The boxes of a piece on the page: one in every line. A text can be measured from a character on. What
 * is out of view in a wide table is on the page of the table, although its line may lie over the next one.
 */
function boxesOf(piece: Piece, from = 0): DOMRect[] {
  const frame = piece.node.parentElement?.closest(SCROLLS);
  const lines = [...linesOf(piece, from)];
  return frame ? lines.map((line) => scrolledTo(frame, line)) : lines;
}

/**
 * The line of a place in a piece. The lines of a long formula have an equal share of its places, because it can begin
 * on one page and end on the next one.
 */
function lineIn(piece: Piece, index: number): DOMRect | undefined {
  if (isText(piece.node)) return boxesOf(piece, index)[0];
  const lines = boxesOf(piece);
  return lines[Math.floor((index * lines.length) / (piece.end - piece.start))];
}

/** Where a line is once the box around it has been scrolled to it. */
function scrolledTo(frame: Element, { left, top, width, height }: DOMRect): DOMRect {
  const box = frame.getBoundingClientRect();
  const x = Math.max(box.left, Math.min(left, box.right - width));
  const y = Math.max(box.top, Math.min(top, box.bottom - height));
  return new DOMRect(x, y, width, height);
}

function linesOf({ node }: Piece, from: number): Iterable<DOMRect> {
  const element = isText(node) ? node.parentElement : node;
  // Chrome has boxes for the text in a closed <details> as well. They lie over what follows it.
  if (!element || !isShown(element)) return [];
  if (!isText(node)) return node.getClientRects();
  const range = document.createRange();
  range.setStart(node, from);
  range.setEnd(node, node.length);
  return range.getClientRects();
}

/** The first number below the length for which the test is true, when it is true for all that follow. */
function firstWhere(length: number, isTrue: (at: number) => boolean): number {
  let from = 0;
  let to = length;
  while (from < to) {
    const middle = (from + to) >> 1;
    if (isTrue(middle)) to = middle;
    else from = middle + 1;
  }
  return from;
}

function isElement(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE;
}
