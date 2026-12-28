// Finds words in a whole book. Words that stand side by side in the query do so in the text as well.

import { clip } from "../text.ts";
import { inOneLine } from "./text.ts";

export interface Match {
  /** The place of the chapter in the book, and of the match in the text of the chapter. */
  chapter: number;
  from: number;
  to: number;
}

/** Signs that count as the same one: that of the keyboard, and those of a well-set text. */
const SAME_SIGNS = ["'‘’ʼ", '"“”„«»', "-‐‑–—"];
const BEFORE = 60;
const AFTER = 90;

/** Whether the query is long enough to search for. */
export function hasSearchPattern(query: string): boolean {
  return patternOf(query) !== null;
}

/** Every match in the texts of the chapters, in the order of the book. */
export function findInBook(texts: readonly string[], query: string): Match[] {
  const pattern = patternOf(query);
  if (!pattern) return [];
  return texts.flatMap((text, chapter) =>
    [...text.matchAll(pattern)].map(({ 0: found, index }) => ({ chapter, from: index, to: index + found.length })),
  );
}

/** A match with the text before it and after it, for a list of results. */
export function inContext(text: string, { from, to }: Match): { before: string; found: string; after: string } {
  const isCut = from > BEFORE;
  const before = inOneLine(text.slice(isCut ? from - BEFORE : 0, from));
  return {
    before: isCut ? `…${before.slice(before.indexOf(" ") + 1)}` : before.trimStart(),
    found: inOneLine(text.slice(from, to)),
    after: clip(inOneLine(text.slice(to, to + 2 * AFTER)).trimEnd(), AFTER),
  };
}

/** Null for a query that is too short. In scripts without an alphabet, one sign can be a word. */
function patternOf(query: string): RegExp | null {
  const words = query.split(/\s+/).filter(Boolean);
  if ([...words.join("")].length < 2 && !/\p{Lo}/u.test(query)) return null;
  const patterns = words.map((word) => [...word].map(patternOfSign).join(""));
  return new RegExp(patterns.join("\\s+"), "giu");
}

function patternOfSign(sign: string): string {
  const same = SAME_SIGNS.find((signs) => signs.includes(sign));
  return same ? `[${same}]` : sign.replace(/[.*+?^${}()|[\]\\/]/, "\\$&");
}
