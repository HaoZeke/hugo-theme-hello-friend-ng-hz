// Where the reader is in a book. It stays in the browser, with one entry for each book.

import { isRecord, text } from "../json.ts";
import { readRecord, savePreference } from "../preference.ts";

const PREFIX = "hf-book:";
/** So many characters are enough to find a place again. */
const WORDS = 40;

export interface Progress {
  /** What the address calls the chapter. */
  chapter: string;
  /** The place in the text of the chapter, and the words that stand there. */
  offset: number;
  words: string;
  /** How much of the book comes before the place, from 0 to 1. */
  share: number;
  /** When the reader was there, in milliseconds. */
  at: number;
}

export function readProgress(book: string): Progress | null {
  return asProgress(readRecord(PREFIX + book));
}

export function saveProgress(book: string, progress: Progress): void {
  savePreference(PREFIX + book, JSON.stringify(progress));
}

/** Reads a place that the browser has kept. Null when there is none. */
export function asProgress(kept: unknown): Progress | null {
  if (!isRecord(kept) || !kept.chapter) return null;
  const { chapter, offset, words, share, at } = kept;
  return {
    chapter: text(chapter),
    offset: Number(offset) || 0,
    words: text(words),
    share: Number(share) || 0,
    at: Number(at) || 0,
  };
}

/** Turns a place in a chapter into a share of the whole book, and back. */
export function measureBook(texts: readonly string[]) {
  const starts: number[] = [];
  let length = 0;
  for (const content of texts) {
    starts.push(length);
    length += content.length;
  }
  return {
    shareAt: (chapter: number, offset: number): number => ((starts[chapter] ?? 0) + offset) / Math.max(length, 1),
    placeAt(share: number): { chapter: number; offset: number } {
      const place = Math.round(share * length);
      const chapter = Math.max(starts.filter((start) => start <= place).length - 1, 0);
      return { chapter, offset: place - (starts[chapter] ?? 0) };
    },
  };
}

/** A share as the reader sees it. It says 100 % only at the end. */
export function percent(share: number): string {
  return `${Math.floor(100 * share)} %`;
}

export function wordsAt(content: string, offset: number): string {
  return content.slice(offset, offset + WORDS);
}

/** Finds a place again. The chapter can have changed since, so the nearest place with these words counts. */
export function placeIn(content: string, { offset, words }: Pick<Progress, "offset" | "words">): number {
  const at = Math.min(offset, content.length);
  const before = content.lastIndexOf(words, at);
  const after = content.indexOf(words, at);
  if (before < 0 || after < 0) return Math.max(before, after) < 0 ? at : Math.max(before, after);
  return at - before < after - at ? before : after;
}
