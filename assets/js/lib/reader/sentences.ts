// The sentences of a chapter, for a voice that reads them aloud. Every character that it says leads
// back to a place in the text.

import { abbreviationsOf, simpleStarts } from "../line-breaks.ts";
import { sayFormula } from "./formula.ts";
import { blockOf, type ChapterText, type Part, type Piece } from "./text.ts";

/** Nobody can follow code by ear. */
const CODE = "pre, .code-tabs__label";
const NOTES = ".footnotes, .references, .csl-bib-body";
/** White space, an address, or other characters. Of an address, a voice says only the name of the server. */
const PARTS = /(\s+)|(https?:\/\/(?:www\.)?)([^\s/?#]*)\S*?(?=[.,;:!?)\]}"'»”’]*(?:\s|$))|(?:(?!https?:\/\/)\S)+/g;

export interface Sentence extends Part {
  /** What the voice says. */
  words: string;
  /** Whether it stands in a footnote or in a list of references. */
  isNote: boolean;
  /** The part of the text for a word, which starts at this character of the sentence. */
  partAt(at: number, length: number): Part;
}

/** All sentences of a chapter that can be read aloud, in the language of the page. */
export function sentencesOf({ text, pieces }: ChapterText, language: string): Sentence[] {
  const rules = { clauseBreaks: false, lowercaseStarts: false, abbreviations: abbreviationsOf(language, []) };
  const sentences: Sentence[] = [];
  for (const { box, own } of blocksOf(pieces)) {
    if (box.closest(CODE)) continue;
    const isNote = box.closest(NOTES) !== null || isHeadingOfNotes(box);
    const { words, places } = lineOf(text, own);
    const end = places.at(-1) ?? 0;
    const partAt = (at: number, length: number): Part => {
      const from = places[at] ?? end;
      // All words of a formula have the same place. Each of them stands for the whole formula.
      return { from, to: places.slice(at + length).find((place) => place > from) ?? end };
    };
    const starts = [0, ...simpleStarts(words, rules)];
    for (const [index, start] of starts.entries()) {
      const said = words.slice(start, starts[index + 1]).trimEnd();
      if (!/[\p{L}\p{N}]/u.test(said)) continue; // For example a row of stars.
      sentences.push({
        ...partAt(start, said.length),
        words: said,
        isNote,
        partAt: (at, length) => partAt(start + at, length),
      });
    }
  }
  return sentences;
}

/** The pieces of each paragraph, title, entry of a list or row of a table. */
function blocksOf(pieces: readonly Piece[]): { box: Element; own: Piece[] }[] {
  const blocks: { box: Element; own: Piece[] }[] = [];
  for (const piece of pieces) {
    const block = blockOf(piece.node);
    const box = block?.closest("tr") ?? block;
    const last = blocks.at(-1);
    if (box && last?.box === box) last.own.push(piece);
    else if (box) blocks.push({ box, own: [piece] });
  }
  return blocks;
}

function isHeadingOfNotes(box: Element): boolean {
  return /^h[1-6]$/.test(box.localName) && box.nextElementSibling?.matches(NOTES) === true;
}

/** What a voice says for a block, and the place in the chapter for each character and for the end. */
function lineOf(text: string, pieces: readonly Piece[]): { words: string; places: number[] } {
  let words = "";
  const places: number[] = [];
  const add = (said: string, placeOf: (at: number) => number): void => {
    words += said;
    for (let at = 0; at < said.length; at += 1) places.push(placeOf(at));
  };
  const addSpace = (place: number): void => {
    if (words && !words.endsWith(" ")) add(" ", () => place);
  };

  let before = pieces[0];
  for (const piece of pieces) {
    const { node, start, end } = piece;
    const gap = before?.end ?? 0;
    if (words && cellOf(piece) !== cellOf(before)) add(", ", () => gap);
    else if (gap < start) addSpace(gap); // Between two elements, or a <br>.
    before = piece;
    if (node instanceof Element) {
      const tex = node.getAttribute("data-tex");
      if (tex) add(sayFormula(tex), () => start); // A picture has none, and says nothing.
      continue;
    }
    for (const { 0: part, 1: space, 2: scheme = "", 3: server, index } of text.slice(start, end).matchAll(PARTS)) {
      if (space) addSpace(start + index);
      else add(server ?? part, (at) => start + index + scheme.length + at);
    }
  }
  places.push(before?.end ?? 0);
  return { words, places };
}

/** The cell of a table that a piece stands in. */
function cellOf(piece: Piece | undefined): Element | null | undefined {
  return piece && blockOf(piece.node)?.closest("td, th");
}
