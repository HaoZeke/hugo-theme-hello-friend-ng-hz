// Says where a part of a chapter is in the file of a book, so that other programs find it there, and finds
// what they have described. A chapter can have changed since then, and can have another number. So there are
// several selectors for each place, and the words of a quote count more than any number.
// https://www.w3.org/TR/epub-anno-10/#selector

import { isText } from "../dom.ts";
import { records, text } from "../json.ts";
import { contentOf } from "./book.ts";
import { type Found, lettersIn, onlyLetters, type Spot } from "./letters.ts";
import { type ChapterText, elementIn, type Part, partIn, type Piece, rangeOf, readText } from "./text.ts";

/** What a file says about a place, field by field. */
export type Selector = Record<string, unknown>;

/** A part of a book: the number of a chapter, and a part of the text that it has on the page. */
export interface Place extends Part {
  chapter: number;
}

export interface Selectors {
  describe(place: Place): Selector[];
  /**
   * Finds what was described, or gives undefined when the book does not have it. The number is that of the
   * chapter that the file names, or -1. A point is a place without a length, and always is somewhere in a
   * chapter that is there.
   */
  find(chapter: number, selectors: readonly Selector[], isPoint: boolean): Place | undefined;
}

/** So many letters before and after a quote are in the file. */
const AROUND = 32;
/** So many letters in a row are not the same at two places by chance. */
const SURE = 32;

/** Takes the chapters as the file of the book has them, and their texts as they are on the page. */
export function openSelectors(originals: readonly Document[], texts: readonly string[]): Selectors {
  const chapters = originals.map((original, index) => openChapter(original, texts[index] ?? ""));

  /** The words of a quote are in the chapter that the file names, or stand between the same words in another one. */
  const findQuote = (spot: Spot, named: number): (Found & { chapter: number }) | undefined => {
    const others = [...chapters.keys()].filter((chapter) => chapter !== named);
    const all = spot.before.length + spot.words.length + spot.after.length;
    let best: (Found & { chapter: number }) | undefined;
    for (const chapter of [named, ...others]) {
      const found = chapters[chapter]?.findQuote(spot);
      if (!found || (best && best.same >= found.same) || (chapter !== named && found.same < SURE)) continue;
      best = { ...found, chapter };
      if (found.same === all && all >= SURE) break;
    }
    return best;
  };

  return {
    describe: ({ chapter, from, to }) => chapters[chapter]?.describe({ from, to }) ?? [],
    find(named, selectors, isPoint) {
      const range = chapters[named]?.rangeFor(selectors);
      const quote = selectors.find(({ type }) => type === "TextQuoteSelector");
      const words = onlyLetters(text(quote?.exact));
      const found = findQuote(
        {
          words,
          before: onlyLetters(text(quote?.prefix)),
          after: onlyLetters(text(quote?.suffix)),
          near: (range && chapters[named]?.lettersBefore(range)) ?? 0,
        },
        named,
      );
      const number = found?.chapter ?? named;
      const chapter = chapters[number];
      // A highlight is gone when its words are. A bookmark still has a place then.
      const place = found ?? (words && !isPoint ? undefined : range);
      const part = (place && chapter?.show(place, isPoint)) ?? (isPoint ? chapter?.pointAt(selectors) : undefined);
      return part && { chapter: number, ...part };
    },
  };
}

function openChapter(original: Document, pageText: string) {
  const body = original.querySelector("body") ?? original.documentElement;
  // Each text is read when it is needed. A long book has many that are not.
  /** All of the text in the file, which is what its selectors count. */
  const whole = lazy(() => wholeText(body));
  const wholeLetters = lazy(() => lettersIn(whole().text));
  /** The text of the chapter without what the page leaves out, such as the numbers of lines. */
  const read = lazy(() => readText(contentOf(original)));
  const readLetters = lazy(() => lettersIn(read().text));
  const pageLetters = lazy(() => lettersIn(pageText));

  return {
    describe({ from, to }: Part): Selector[] {
      const share = { type: "ProgressionSelector", value: from / Math.max(pageText.length, 1) };
      const part = readLetters().find(pageLetters().spotAt({ from, to }));
      if (!part) return [share];
      const range = rangeOf(read(), part.from, part.to);
      const { commonAncestorContainer: around } = range;
      const element = (isText(around) ? around.parentElement : (around as Element)) ?? body;
      return [
        { type: "CssSelector", value: pathTo(element, body), refinedBy: positionIn(element, range) },
        positionIn(body, range),
        quoteOf(body, range),
        share,
      ];
    },
    findQuote: (spot: Spot): Found | undefined => wholeLetters().find(spot),
    /** What the selectors other than a quote lead to. The one that is usually the most precise counts first. */
    rangeFor(selectors: readonly Selector[]): Range | undefined {
      const order = ["CssSelector", "FragmentSelector", "TextPositionSelector"];
      const sorted = order.flatMap((type) => selectors.filter((selector) => selector.type === type));
      return firstOf(sorted, (selector) => select(selector, body));
    },
    lettersBefore(range: Range): number {
      const { length } = textBefore(body, range);
      return wholeLetters().spotAt({ from: length, to: length }).near;
    },
    /** A part of the file as a part of the text on the page. Of a point, only the start counts. */
    show(place: Range | Part, isPoint: boolean): Part | undefined {
      const range = "from" in place ? rangeOf(whole(), place.from, place.to) : place;
      if (isPoint) range.setEnd(body, body.childNodes.length);
      const part = partIn(read(), range);
      if (!part) return undefined;
      const found = pageLetters().find(readLetters().spotAt(isPoint ? { from: part.from, to: part.from + 1 } : part));
      return found && { from: found.from, to: isPoint ? found.from : found.to };
    },
    /** The place that a share of the chapter gives, or else its start. */
    pointAt(selectors: readonly Selector[]): Part {
      const share = Number(selectors.find(({ type }) => type === "ProgressionSelector")?.value) || 0;
      const from = Math.round(Math.min(Math.max(share, 0), 1) * pageText.length);
      return { from, to: from };
    },
  };
}

/** The text of an element as the DOM has it, with nothing left out. */
function wholeText(element: Element): ChapterText {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const pieces: Piece[] = [];
  let content = "";
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    pieces.push({ node, start: content.length, end: content.length + node.length });
    content += node.data;
  }
  return { text: content, pieces };
}

/** The part of an element that a selector leads to. It can have others, each of which leads to a part of that. */
function select(selector: Selector, scope: Element): Range | undefined {
  const { type, value, refinedBy } = selector;
  if (type === "TextPositionSelector") {
    const start = Number(selector.start);
    const end = Number(selector.end);
    if (!(start >= 0 && end >= start)) return undefined;
    const content = wholeText(scope);
    return rangeOf(content, unitsIn(content.text, start), unitsIn(content.text, end));
  }
  const element = type === "CssSelector" ? elementAt(text(value), scope) : elementIn(scope, text(value));
  if (!element) return undefined;
  const range = document.createRange();
  range.selectNodeContents(element);
  return firstOf(records([refinedBy].flat()), (each) => select(each, element)) ?? range;
}

/** The first element with this selector that is in another one, or is that one itself. */
function elementAt(selector: string, scope: Element): Element | undefined {
  try {
    return [...scope.ownerDocument.querySelectorAll(selector)].find((element) => scope.contains(element));
  } catch {
    return undefined; // Not a selector.
  }
}

/** A selector for an element in the body of a chapter: the way that leads down to it. */
function pathTo(element: Element, body: Element): string {
  const { parentElement: parent, localName } = element;
  if (!parent || element === body) return localName;
  return `${pathTo(parent, body)} > ${localName}:nth-child(${[...parent.children].indexOf(element) + 1})`;
}

function positionIn(element: Element, range: Range): Selector {
  const start = lengthOf(textBefore(element, range));
  return { type: "TextPositionSelector", start, end: start + lengthOf(range.toString()) };
}

function quoteOf(body: Element, range: Range): Selector {
  const after = document.createRange();
  after.setStart(range.endContainer, range.endOffset);
  after.setEnd(body, body.childNodes.length);
  // A sign of two units is not cut in two.
  return {
    type: "TextQuoteSelector",
    exact: range.toString(),
    prefix: [...textBefore(body, range).slice(-2 * AROUND)].slice(-AROUND).join(""),
    suffix: [...after.toString().slice(0, 2 * AROUND)].slice(0, AROUND).join(""),
  };
}

/** The text of an element up to the start of a range. */
function textBefore(element: Element, { startContainer, startOffset }: Range): string {
  const before = document.createRange();
  before.setStart(element, 0);
  before.setEnd(startContainer, startOffset);
  return before.toString();
}

/** The length of a text as selectors count it. A sign such as an emoji has two units in a string, and counts once. */
function lengthOf(content: string): number {
  return content.length - (content.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0);
}

/** How many units of a string so many signs have. */
function unitsIn(content: string, signs: number): number {
  let units = 0;
  for (let count = 0; count < signs && units < content.length; count += 1) {
    units += (content.codePointAt(units) ?? 0) > 0xffff ? 2 : 1;
  }
  return units;
}

function lazy<Value extends object>(make: () => Value): () => Value {
  let value: Value | undefined;
  return () => (value ??= make());
}

function firstOf<Item, Result>(items: readonly Item[], find: (item: Item) => Result | undefined): Result | undefined {
  for (const item of items) {
    const result = find(item);
    if (result !== undefined) return result;
  }
  return undefined;
}
