// Finds a place of a text again by its letters. White space does not count, because the file of a book
// has other line breaks than the page. Pictures do not count either: a quote has none.

import type { Part } from "./text.ts";

const NO_LETTERS = /[\s\uFFFC]+/g;
const LETTERS = /[^\s\uFFFC]+/g;
/** So many letters before and after a part tell it from others with the same words. */
const AROUND = 32;

/** A part of a text, described by nothing but letters. */
export interface Spot {
  words: string;
  /** What stands before and after the words. */
  before: string;
  after: string;
  /** About how many letters of the text come before the words. */
  near: number;
}

export interface Found extends Part {
  /** How many letters in a row are those of the spot: its words, and what is around them. */
  same: number;
}

export interface Letters {
  spotAt(part: Part): Spot;
  /**
   * The words of a spot in this text, or undefined when it does not have them. The place whose surroundings
   * are most like those of the spot counts, and then the one that is nearest.
   */
  find(spot: Spot): Found | undefined;
}

/** A text without white space and pictures. */
export function onlyLetters(text: string): string {
  return text.replace(NO_LETTERS, "");
}

export function lettersIn(text: string): Letters {
  const letters = onlyLetters(text);
  /** Where each letter is in the text. */
  const places: number[] = [];
  for (const { 0: word, index } of text.matchAll(LETTERS)) {
    for (let at = 0; at < word.length; at += 1) places.push(index + at);
  }
  /** How many letters come before a place. */
  const countBefore = (place: number): number => {
    let from = 0;
    let to = places.length;
    while (from < to) {
      const middle = (from + to) >> 1;
      if ((places[middle] ?? 0) < place) from = middle + 1;
      else to = middle;
    }
    return from;
  };

  return {
    spotAt({ from, to }) {
      const start = countBefore(from);
      const end = countBefore(to);
      return {
        words: letters.slice(start, end),
        before: letters.slice(Math.max(0, start - AROUND), start),
        after: letters.slice(end, end + AROUND),
        near: start,
      };
    },
    find({ words, before, after, near }) {
      let best = -1;
      let most = -1;
      for (let at = words ? letters.indexOf(words) : -1; at >= 0; at = letters.indexOf(words, at + 1)) {
        const end = at + words.length;
        const same =
          sameAtEnd(letters.slice(Math.max(0, at - before.length), at), before) +
          sameAtStart(letters.slice(end, end + after.length), after);
        if (same > most || (same === most && Math.abs(at - near) < Math.abs(best - near))) {
          best = at;
          most = same;
        }
      }
      const first = places[best];
      const last = places[best + words.length - 1];
      return first === undefined || last === undefined
        ? undefined
        : { from: first, to: last + 1, same: words.length + most };
    },
  };
}

function sameAtStart(one: string, other: string): number {
  let length = 0;
  while (length < one.length && one[length] === other[length]) length += 1;
  return length;
}

function sameAtEnd(one: string, other: string): number {
  let length = 0;
  while (length < one.length && one.at(-1 - length) === other.at(-1 - length)) length += 1;
  return length;
}
