// The text of a chapter as one string. A place in the chapter is then a number, which stays the same
// when the text gets another size or a formula is drawn, and which leads back to a line on the page.

import { isShown } from "../dom.ts";

/** Elements that stand within a line. Every other one starts and ends a line of its own. */
const INLINE = new Set(
  "a abbr b bdi bdo button cite code data del dfn em i ins kbd mark q s samp small span strong sub sup time u var".split(" "),
);
const PICTURES = new Set(["img", "svg", "math", "video"]);
const PICTURE = "\uFFFC"; // The sign of Unicode for an object that stands in a text.
/** Numbers of lines and footnotes, the lines below a title, and what a script has added. */
const LEFT_OUT =
  "button, .footnote-ref, .footnote-backref, .chapter-meta, .ln, .lnt, .code-block__header, .screen-reader-text";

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
  if (!piece || !isText(piece.node)) return piece?.start ?? 0;
  const inPiece = firstWhere(piece.node.length, (index) => {
    const [box] = boxesOf(piece, index);
    return !box || !isPast(box);
  });
  return piece.start + inPiece;
}

/** The line at a place, or the next one when that is folded away. */
export function boxAt({ pieces }: ChapterText, offset: number): DOMRect | undefined {
  const index = indexAt(pieces, offset);
  const piece = pieces[index];
  const [box] = piece ? boxesOf(piece, Math.max(0, offset - piece.start)) : [];
  return box ?? firstShown(pieces, index + 1)?.boxes[0];
}

/** Whether the text at a place has a line on the page. It has none while it is folded away. */
export function isOnPage({ pieces }: ChapterText, offset: number): boolean {
  const piece = pieces[indexAt(pieces, offset)];
  return piece !== undefined && [...boxesOf(piece)].length > 0;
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

/** Opens every <details> around a place. The title of one is in view without that. */
export function unfold({ pieces }: ChapterText, offset: number): void {
  const node = pieces[indexAt(pieces, offset)]?.node ?? null;
  for (let element = node?.parentElement; element; element = element.parentElement) {
    if (element.localName !== "details") continue;
    if (!element.querySelector(":scope > summary")?.contains(node)) element.setAttribute("open", "");
  }
}

/** The piece that a place is in, or the next one when it is between two. */
function indexAt(pieces: readonly Piece[], offset: number): number {
  return firstWhere(pieces.length, (index) => (pieces[index]?.end ?? 0) > offset);
}

/** The first piece from this one on that has a place on the page. What is folded away has none. */
function firstShown(pieces: readonly Piece[], index: number): { piece: Piece; boxes: DOMRect[] } | undefined {
  for (const piece of pieces.slice(index)) {
    const boxes = [...boxesOf(piece)];
    if (boxes.length) return { piece, boxes };
  }
  return undefined;
}

/** The boxes of a piece on the page: one in every line. A text can be measured from a character on. */
function boxesOf({ node }: Piece, from = 0): Iterable<DOMRect> {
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

function isText(node: Node): node is Text {
  return node.nodeType === Node.TEXT_NODE;
}

function isElement(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE;
}
