// Where the sentences of a paragraph start. The script in a page uses this, and so does the command that
// prepares a built site. They look at different trees, so each of them brings a NodeReader for its own.

/** How to look at the nodes of a page. */
export interface NodeReader<Node> {
  /** The text of a text node, and undefined for every other node. */
  textOf(node: Node): string | undefined;
  /** Whether an element is one of these: the name of a tag, a ".class" or an "#id". */
  isOneOf(node: Node, selectors: readonly string[]): boolean;
  childrenOf(node: Node): Iterable<Node>;
}

/** The parts of a page that are for reading. */
export const TEXT = ["article", ".post-content", ".content", ".yue"];

/** What those parts have that is not for reading: lists, forms, captions, and what services add. */
export const NO_TEXT = [
  "header",
  "footer",
  "nav",
  "pre",
  "table",
  "figure",
  "dialog",
  "template",
  "noscript",
  "#search-results",
  ".no-sembr",
  ".archive-filter",
  ".article-fact",
  ".article-terms",
  ".babbler-anchor-marker",
  ".babbler-anchor-menu",
  ".babbler-comments",
  ".babbler-exports",
  ".bib-drawer",
  ".byline",
  ".cite-this-page",
  ".collection-controls",
  ".command-palette",
  ".csl-entry", // It has a period after each of its parts.
  ".footnote-popover",
  ".link-preview",
  ".littlefoot-footnote",
  ".littlefoot__popover",
  ".meerkat-filter-empty",
  ".meerkat-rollup",
  ".ook-shelf",
  ".packages-catalog",
  ".post-code",
  ".post-freshness",
  ".run-code-exports",
  ".search-container",
  ".series-index",
  ".series-position",
  ".series-summary",
  ".site-services",
  ".syndication",
  ".ttech-comments",
  ".webmentions-container",
];

/** The number of a footnote, before and after a script has made a button of it. No sentence contains it. */
const NOTES = [".footnote-ref", ".footnote-popover__btn", ".littlefoot"];

/** What has periods of its own. The sentence around it has one character in its place. */
const OPAQUE = [
  "button",
  "code",
  "kbd",
  "math",
  "mjx-container",
  "pre",
  "samp",
  "script",
  "style",
  "svg",
  ".katex",
  ".MathJax",
  ".no-sembr",
];
const PLACEHOLDER = "\ufffc";

/** Mathematics before MathJax has replaced it by an element. */
export const FORMULA =
  /\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$|\\begin\{(align|alignat|eqnarray|equation|flalign|gather|multline)\*?\}[\s\S]*?\\end\{\1\*?\}/g;

/** Stands for a <br>, after which there is a new line already. */
const LINE_END = "\u2028";

const CLOSERS = `"')\\]}»›”’」』】》〉）`;
/** These end a sentence without a space as well. */
const WIDE_STOPS = "。！？؟";

const MAY_END = new RegExp(`[.!?:;][${CLOSERS}]*\\s|[${WIDE_STOPS}][^]`);
const HAS_ENDED = new RegExp(`[.!?:${WIDE_STOPS}][${CLOSERS}]*$`);
const HAS_ENDED_WIDE = new RegExp(`[${WIDE_STOPS}][${CLOSERS}]*$`);

/** No sentence can start after a <br>, or where the author has put a space that keeps words together. */
const NO_BREAK = new RegExp(`${LINE_END}|^[\\u00a0\\u202f]+$`);

/** A text, or an element that counts as one character or as none. */
export interface Piece<Node> {
  node: Node;
  /** The largest element that ends where this piece does, or its own node. */
  outermost: Node;
  /** From where to where this piece goes in the text of the paragraph. */
  start: number;
  end: number;
  /** Turns a place in this piece into one in the text of its node. */
  placeOf(place: number): number;
}

export interface Paragraph<Node> {
  text: string;
  pieces: Piece<Node>[];
}

/** Reads a paragraph as one text, with a character in the place of code and mathematics. */
export function readParagraph<Node>(paragraph: Node, reader: NodeReader<Node>): Paragraph<Node> {
  const pieces: Piece<Node>[] = [];
  let text = "";
  const add = (node: Node, own: string, placeOf = (place: number): number => place): void => {
    pieces.push({ node, outermost: node, start: text.length, end: text.length + own.length, placeOf });
    text += own;
  };
  const read = (node: Node): void => {
    const own = reader.textOf(node);
    if (own !== undefined) {
      const { result, placeOf } = replaceParts(own, FORMULA, () => PLACEHOLDER);
      add(node, result, placeOf);
    } else if (reader.isOneOf(node, NOTES)) {
      add(node, "");
    } else if (reader.isOneOf(node, OPAQUE)) {
      add(node, PLACEHOLDER);
    } else if (reader.isOneOf(node, ["br"])) {
      text += LINE_END;
    } else {
      let last: Node | undefined;
      for (last of reader.childrenOf(node)) read(last);
      const piece = pieces[pieces.length - 1];
      if (piece && piece.outermost === last && node !== paragraph) piece.outermost = node;
    }
  };
  read(paragraph);
  return { text, pieces };
}

/** Replaces parts of a text, and tells where a place in the result was before. */
export function replaceParts(
  text: string,
  parts: RegExp,
  replace: (part: string) => string,
): { result: string; placeOf: (place: number) => number } {
  const shifts: { from: number; by: number }[] = [];
  let result = "";
  let done = 0;
  for (const { 0: part, index } of text.matchAll(parts)) {
    result += text.slice(done, index) + replace(part);
    done = index + part.length;
    shifts.push({ from: result.length, by: done - result.length });
  }
  const placeOf = (place: number): number => {
    let by = 0;
    for (const shift of shifts) if (shift.from <= place) by = shift.by;
    return place + by;
  };
  return { result: result + text.slice(done), placeOf };
}

/** Whether it is worth looking for sentences. Most short paragraphs have only one. */
export function mayHaveSentences(text: string): boolean {
  return MAY_END.test(text.trim());
}

/**
 * The places where a line of its own starts: with every sentence, and with every line of the
 * source, if the author has written one sentence on each. Never at the start of the text.
 */
export function lineStarts(text: string, sentenceStarts: (text: string) => number[]): number[] {
  const starts = new Set([...writtenLines(text), ...sentenceStarts(text)]);
  return [...starts]
    .filter((start) => !NO_BREAK.test(text.slice(text.slice(0, start).trimEnd().length, start)))
    .sort((a, b) => a - b);
}

function writtenLines(text: string): number[] {
  const starts: number[] = [];
  for (const { 0: space, index } of text.trimEnd().matchAll(/[^\S\n]*\n\s*/g)) {
    if (index === 0) continue;
    if (!HAS_ENDED.test(text.slice(0, index))) return [];
    starts.push(index + space.length);
  }
  return starts;
}

/**
 * The places where a formatter starts a line. Only its spaces count, and the text stays as it
 * is. If the formatter has changed anything else, nobody can tell what belongs where.
 */
export function formattedStarts(text: string, format: (text: string) => string): number[] {
  const output = format(text.trim().replace(/\s+/g, " ")).trim();
  const starts: number[] = [];
  let place = text.length - text.trimStart().length;
  for (const [, word = "", space = ""] of output.matchAll(/(\S+)(\s*)/g)) {
    if (!text.startsWith(word, place)) return [];
    const end = place + word.length;
    place = end + text.slice(end).search(/\S|$/);
    const isLineEnd = space.includes("\n");
    // A space that was not there is right only as the end of a line after an ideographic stop.
    if (space && place === end && !(isLineEnd && HAS_ENDED_WIDE.test(text.slice(0, end)))) return [];
    if (isLineEnd) starts.push(place);
  }
  return place === text.length ? starts : [];
}

export interface SentenceRules {
  /** Also start a line after ";" and ":". */
  clauseBreaks: boolean;
  /** A sentence can start with a small letter. */
  lowercaseStarts: boolean;
  abbreviations: ReadonlySet<string>;
}

/** The places where a sentence starts by a few simple rules, for a site without Snapper's own. */
export function simpleStarts(text: string, rules: SentenceRules): number[] {
  const stops = rules.clauseBreaks ? ".!?;:" : ".!?";
  const ends = new RegExp(
    `[${stops}][${CLOSERS}]*\\s+(?=\\S)|` +
      `[${WIDE_STOPS}][${CLOSERS}]*(?:\\s+(?=\\S)|(?=[^\\s${WIDE_STOPS}${CLOSERS}]))`,
    "g",
  );
  const starts: number[] = [];
  for (const { 0: end, index } of text.matchAll(ends)) {
    const start = index + end.length;
    if (end.startsWith(".") && !isFullStop(text.slice(0, index), text.slice(start), rules)) continue;
    starts.push(start);
  }
  return starts;
}

/** Whether a period ends the sentence. It can also be in a number or an ellipsis, or behind an abbreviation. */
function isFullStop(before: string, after: string, rules: SentenceRules): boolean {
  if (before.endsWith(".") || (/\d$/.test(before) && /^\d/.test(after))) return false;
  if (!rules.lowercaseStarts && /^\p{Ll}/u.test(after)) return false;
  const word = /[\p{L}.]+$/u.exec(before)?.[0] ?? "";
  const isInitials = /^(?:\p{L}\.){0,3}\p{L}$/u.test(word); // "J", or "U.S" and "e.g"
  return !isInitials && !rules.abbreviations.has(word.toLowerCase());
}

const ENGLISH =
  "al apr approx aug ca cf ch co col corp dec dept dr ed eds ehf eq eqs est etc feb fig figs gen inc jan jr " +
  "lt ltd mar mr mrs ms no nov oct pp prof ref refs rev sec sept sr st univ viz vol vs";

const OTHER_LANGUAGES = new Map([
  ["de", "abs bsp bzw ggf inkl nr str usw"],
  ["fr", "av bd env ex mlle mme"],
  ["is", "bls gr o.fl o.s.frv"],
  ["pl", "itd itp mln np nr ok tys tzw ul"],
]);

/** The abbreviations of English, of the language of the site, and those that the site adds. */
export function abbreviationsOf(language: string, others: readonly string[]): Set<string> {
  const [code = ""] = language.toLowerCase().split(/[-_]/);
  const own = OTHER_LANGUAGES.get(code)?.split(" ") ?? [];
  const added = others.map((word) => word.toLowerCase().replace(/\.+$/, "")).filter(Boolean);
  return new Set([...ENGLISH.split(" "), ...own, ...added]);
}

/**
 * Where to put a mark for each new line: at a place in the text of a node, or, without a
 * place, behind the outermost element of the piece. The last one comes first, so that a mark
 * does not move the places of the others.
 */
export function placesOf<Node>(
  { pieces }: Paragraph<Node>,
  starts: readonly number[],
): { piece: Piece<Node>; at?: number }[] {
  return [...starts].reverse().flatMap((start) => {
    const isBefore = (piece: Piece<Node>): boolean =>
      piece.end === start || (piece.start < start && start < piece.end);
    const piece = pieces.filter(isBefore).pop();
    if (!piece) return [];
    return piece.end === start ? { piece } : { piece, at: piece.placeOf(start - piece.start) };
  });
}
