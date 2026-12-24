// Keeps a heading together with what it stands above while a chapter stands in columns. Firefox and
// Safari do not follow "break-after" there. The styles lay an empty box over what comes below each
// heading, as a part of the heading. No browser cuts a heading in two, so it begins the next column when
// this one has no room for its words and the box. The box gets its height here. Nothing that is measured
// for that is higher in one column than in another, so one look at the chapter is enough.

/** What stands above something else. js/lib/reader/chapter.ts puts the empty element before code, a quote or a note. */
const ABOVE = "h2, h3, h4, h5, h6, dt, summary, .chapter-header, .code-tabs__label, .table-caption, .reader__room";

/** The title in such a box. The element before the box keeps the title with the first lines below it. */
const TITLE = ".code-block__header, .alert__title, .alert-heading";

/** What has to stand in one column: its height, and the margin above it. */
interface Start {
  margin: number;
  height: number;
}

const pixels = (length: string): number => Number.parseFloat(length) || 0;

/** The height of an element that is not cut. Safari can leave an empty part of it in the column before. */
const heightOf = (element: Element): number => [...element.getClientRects()].at(-1)?.height ?? 0;

/** The boxes of the letters in an element. */
function lettersIn(element: Element): DOMRect[] {
  const letters = document.createRange();
  letters.selectNodeContents(element);
  return [...letters.getClientRects()].filter(({ width }) => width > 0);
}

/** The parts of a text, one for each column that has some of it, but not an empty one before its words. */
function partsOf(text: Element): DOMRect[] {
  const parts = [...text.getClientRects()];
  if (parts.length < 2) return parts;
  const [first] = lettersIn(text);
  return first ? parts.filter(({ right }) => right > first.left) : parts.slice(-1);
}

/** The height of a text in all of its columns. */
const fullHeightOf = (text: Element): number => partsOf(text).reduce((sum, { height }) => sum + height, 0);

/** The height of the words in a heading. The box over what comes below them is a part of its own box. */
function ownHeightOf(heading: Element): number {
  if (!heading.hasChildNodes()) return 0;
  return fullHeightOf(heading) - pixels(getComputedStyle(heading, "::after").height);
}

/** How far the letters of a heading reach over its upper edge. Safari begins a column with the letters. */
function overhangOf(heading: Element): number {
  const [part] = partsOf(heading);
  if (!part) return 0;
  const tops = lettersIn(heading).flatMap(({ left, top }) => (left < part.right ? [top] : []));
  return Math.max(0, part.top - Math.min(...tops));
}

/**
 * Whether a node takes room above what follows it. A blank text does not, nor does an element without
 * anything in it. What floats stands beside the text, such as the label of code with a single line.
 */
function takesRoom(node: Node): boolean {
  if (!(node instanceof Element)) return node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue ?? "");
  const { float, position } = getComputedStyle(node);
  if (/left|right|inline/.test(float) || /absolute|fixed/.test(position)) return false;
  return node.matches(".reader__room") || heightOf(node) > 0; // The empty element has the margin of what is next.
}

/** What comes below an element. */
function nextTo(element: Element): Element | undefined {
  if (element.matches("details:not([open]) > summary")) return undefined; // It is folded away.
  let next = element.nextElementSibling;
  while (next && !takesRoom(next)) next = next.nextElementSibling;
  return next ?? undefined;
}

/** The block that an element begins with, unless it begins with words. */
function firstBlockIn(element: Element): Element | undefined {
  let first = element.firstChild;
  while (first && !takesRoom(first)) first = first.nextSibling;
  if (!(first instanceof Element)) return undefined;
  return getComputedStyle(first).display.startsWith("inline") ? undefined : first;
}

/** The height of the bar that code without a header has above it. */
function barAbove(element: Element): number {
  if (!element.matches(".highlight")) return 0;
  const { content, height } = getComputedStyle(element, "::before");
  return /none|normal/.test(content) ? 0 : pixels(height);
}

/**
 * The height of the first lines of a text. A browser leaves no fewer of them at the end of a column than
 * "orphans" says, unless the text is shorter. Firefox does not know that rule, and leaves a single one.
 */
function heightOfLines(text: Element, lines: number): number {
  const { lineHeight, orphans } = getComputedStyle(text);
  const line = pixels(lineHeight);
  const fewest = line ? Math.min(Number(orphans) || 1, Math.round(fullHeightOf(text) / line)) : 0;
  const more = text.querySelector(".reader-tex") ? 0.5 : 0; // A formula can make its line higher than the others.
  return (Math.max(lines, fewest) + more) * line;
}

/** The start of an element that the end of a column must not part. A text begins with this many lines. */
function startOf(element: Element, lines: number): Start {
  const style = getComputedStyle(element);
  const margin = pixels(style.marginTop);
  if (element.matches(`${ABOVE}, ${TITLE}`)) {
    return { margin, height: ownHeightOf(element) + heightBelow(element, lines) };
  }
  const isWhole = style.breakInside === "avoid" || element.matches("img, svg, video, iframe");
  if (isWhole) return { margin, height: heightOf(element) };

  const first = firstBlockIn(element);
  const inner = first ? startOf(first, lines) : { margin: 0, height: heightOfLines(element, lines) };
  // The text can end with these lines. Firefox moves all of a box when only its lower edge has no room.
  const height = inner.height + pixels(style.paddingBottom) + pixels(style.borderBottomWidth);
  const edge = pixels(style.paddingTop) + pixels(style.borderTopWidth) + barAbove(element);
  if (edge) return { margin, height: edge + inner.margin + height };
  // With nothing between them, the two margins lie over each other.
  return { margin: Math.max(margin, inner.margin), height };
}

/**
 * How much below a heading has to stand in the same column, with this many lines of a text. The box over it
 * is so many whole pixels high, and what stands above this heading needs room for all of them.
 */
function heightBelow(heading: Element, lines: number): number {
  const next = nextTo(heading);
  if (!next) return 0;
  const { margin, height } = startOf(next, lines);
  return Math.ceil(Math.max(pixels(getComputedStyle(heading).marginBottom), margin) + height);
}

/** The heading right below another one. It can be the first term of a list. */
function headingBelow(heading: Element): Element | undefined {
  let next = nextTo(heading);
  while (next && !next.matches(ABOVE)) next = firstBlockIn(next);
  return next;
}

/** A column, and how many lines of a text a heading keeps in it when there is room for them. */
interface Column {
  height: number;
  lines: number;
}

const columnOf = (text: Element): Column => ({
  height: heightOf(text),
  lines: Number(getComputedStyle(text).getPropertyValue("--kept-lines")) || 1,
});

/** How a heading stands in its column. */
interface Hold {
  /** The height of the box below its words. */
  below: number;
  /** How many lines of a text that is enough for, or 0 when no column has room for both. */
  lines: number;
  /** Whether a column has room for all of its words. */
  isWhole: boolean;
}

/** A heading that keeps nothing. */
const FREE: Hold = { below: 0, lines: 0, isWhole: true };

/** How a heading stands in a column when it keeps no more than this many lines of a text. */
function holdOf(heading: Element, column: Column, most: number): Hold {
  const own = ownHeightOf(heading);
  const room = column.height - overhangOf(heading);
  const isWhole = own <= room;
  for (let lines = most; isWhole && lines > 0; lines -= 1) {
    const below = heightBelow(heading, lines);
    if (own + below <= room) return { below, lines, isWhole };
  }
  return { below: 0, lines: 0, isWhole };
}

/**
 * Tells the styles how a heading stands. After a change, the browser has to lay the chapter out again before
 * something can be measured, so all headings are measured first.
 */
function keep({ style }: HTMLElement, { below, isWhole }: Hold): void {
  const values = {
    "--below": `${below}px`,
    // Safari would cut through the letters of a heading that is higher than its column.
    "--inside": isWhole ? "avoid" : "auto",
    // A column can end below a heading that keeps nothing. To hold the two together, Chrome would part a
    // heading that comes next from its own text.
    "--after": below ? "avoid" : "auto",
  };
  for (const [name, value] of Object.entries(values)) {
    if (style.getPropertyValue(name) !== value) style.setProperty(name, value);
  }
}

/** Keeps all headings of a chapter, whenever something in it has got another size. */
export function keepHeadings(text: Element): void {
  const headings = [...text.querySelectorAll<HTMLElement>(ABOVE)];
  /** Frees those that are parted, also from the box below their words. */
  const freeParted = (from: HTMLElement[]): void => {
    const parted = from.filter((heading) => partsOf(heading).length > 1);
    for (const heading of parted) keep(heading, FREE);
  };
  // The first part of a heading reaches to the end of the column, however much of that is free. A heading that
  // is whole again can be measured.
  freeParted(headings);

  const column = columnOf(text);
  const holds = new Map<HTMLElement, Hold>();
  /** A heading right below another one keeps no more lines than that. A column has no room for them. */
  const limits = new Map<Element, number>();
  for (const heading of headings) {
    const hold = holdOf(heading, column, limits.get(heading) ?? column.lines);
    holds.set(heading, hold);
    const next = hold.lines && hold.lines < column.lines ? headingBelow(heading) : undefined;
    if (next) limits.set(next, hold.lines);
  }
  for (const [heading, hold] of holds) keep(heading, hold);
  // A heading that is higher with its box than it was without one can be too high for a column. The box is
  // cut then, and what comes next would begin above the top of its page.
  freeParted(headings.filter((heading) => holds.get(heading)?.below));
}
