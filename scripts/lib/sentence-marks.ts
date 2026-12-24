// Marks where the sentences of a page start. The marks go into its source.

import {
  type NodeReader,
  type Piece,
  NO_TEXT,
  TEXT,
  lineStarts,
  mayHaveSentences,
  placesOf,
  readParagraph,
} from "../../assets/js/lib/line-breaks.ts";
import { type Element, type Node, attribute, hasClass } from "./elements.ts";
import type { Parser } from "./html.ts";
import { type Change, changeSource, placeInText } from "./page-source.ts";

const MARK = '<span class="snapper-br"></span>';
/** On every paragraph that is done, so that the script in the page leaves it alone. */
const DONE = "data-snapper-done";

const nodes: NodeReader<Node> = {
  textOf: (node) => ("value" in node ? node.value : undefined),
  isOneOf: (node, selectors) => "tagName" in node && selectors.some((selector) => matches(node, selector)),
  childrenOf: (node) => ("childNodes" in node ? node.childNodes : []),
};

function matches(element: Element, selector: string): boolean {
  const name = selector.slice(1);
  if (selector.startsWith(".")) return hasClass(element, name);
  if (selector.startsWith("#")) return attribute(element, "id") === name;
  return element.tagName === selector;
}

/**
 * Puts the marks into a page. `sentenceStarts` finds them in the text of a paragraph. When it
 * also ends long lines, a paragraph with a single sentence needs marks as well.
 */
export function markSentences(
  html: string,
  parser: Parser,
  sentenceStarts: (text: string) => number[],
  endsLongLines = false,
): { html: string; paragraphs: number } {
  const additions: Change[] = [];
  const add = (at: number, text: string): void => void additions.push({ start: at, end: at, text });
  let paragraphs = 0;
  for (const paragraph of paragraphsIn(parser.parse(html, { sourceCodeLocationInfo: true }))) {
    const tag = paragraph.sourceCodeLocation?.startTag;
    if (!tag || attribute(paragraph, DONE) !== undefined) continue;
    const content = readParagraph<Node>(paragraph, nodes);
    if (!endsLongLines && !mayHaveSentences(content.text)) continue;
    const places = placesOf(content, lineStarts(content.text, sentenceStarts)).map(({ piece, at }) =>
      at === undefined ? placeBehind(piece, html) : placeInText(piece.node, at, html, parser),
    );
    // When the parser had to repair the text, its places are not those in the source. The browser does it then.
    if (!places.every((place) => place !== undefined)) continue;
    add(tag.startOffset + "<p".length, ` ${DONE}`);
    for (const place of places) add(place, MARK);
    paragraphs += 1;
  }
  return { html: changeSource(html, additions), paragraphs };
}

/** The paragraphs of a page that are for reading. */
function paragraphsIn(node: Node, isInText = false): Element[] {
  if (nodes.isOneOf(node, NO_TEXT)) return [];
  if (isInText && "tagName" in node && node.tagName === "p") return [node];
  const isText = isInText || nodes.isOneOf(node, TEXT);
  return [...nodes.childrenOf(node)].flatMap((child) => paragraphsIn(child, isText));
}

/** The place in the source behind a piece, and behind the elements that end with it. */
function placeBehind({ node, outermost }: Piece<Node>, html: string): number | undefined {
  const end = node.sourceCodeLocation?.endOffset;
  const outerEnd = outermost.sourceCodeLocation?.endOffset;
  if (end === undefined || outerEnd === undefined) return undefined;
  return /^(?:<\/[^>]*>)+$/.test(html.slice(end, outerEnd)) ? outerEnd : end;
}
