// What the reader has marked in a book: words that he has highlighted, and pages with a bookmark. Each
// mark can have a note. The browser keeps them, with one entry for each book.

import { records, text } from "../json.ts";
import { onPreferenceChange, readRecord, savePreference } from "../preference.ts";
import { clip } from "../text.ts";
import { placeIn, wordsAt } from "./progress.ts";
import { inOneLine, type Part } from "./text.ts";

const PREFIX = "hf-marks:";
/** So much of the text that follows a bookmark is in the list. */
const PAGE_TEXT = 90;

export interface Mark {
  /** When it was made, in milliseconds. No other mark of the book has the same time. */
  at: number;
  kind: "words" | "page";
  /** What the address calls the chapter. */
  chapter: string;
  /** The place in the text of the chapter, and the words that stand there. */
  offset: number;
  words: string;
  note: string;
}

/** A mark with its place in the book as it is now. */
export interface PlacedMark extends Part {
  mark: Mark;
  /** The number of the chapter. A chapter that is gone has the number after the last one. */
  chapter: number;
  /** Whether the book still has what was marked. */
  isThere: boolean;
  /** What a list shows of the text. */
  quote: string;
}

export interface Marks {
  /** All marks in the order of the book. */
  list(): readonly PlacedMark[];
  /** Highlights a part of a chapter. Highlights that are in it already become a part of the new one. */
  highlight(chapter: number, part: Part): Mark;
  bookmark(chapter: number, offset: number): Mark;
  write(mark: Mark, note: string): void;
  remove(gone: readonly Mark[]): void;
  /** False when the browser refuses to keep them. They are lost with the page then. */
  areKept(): boolean;
}

/** Reads the marks of a book, whose chapters have these names and texts. The function runs after every change. */
export function keepMarks(
  book: string,
  names: readonly string[],
  texts: readonly string[],
  onChange: () => void,
): Marks {
  const key = PREFIX + book;
  // A new version of a chapter can break its lines at other places.
  const flatTexts = texts.map((content) => content.replace(/\s/g, " "));
  let placed: PlacedMark[] = [];
  let areKept = true;

  const place = (mark: Mark): PlacedMark => {
    const index = names.indexOf(mark.chapter);
    const chapter = index < 0 ? names.length : index;
    const content = flatTexts[chapter] ?? "";
    const from = index < 0 ? mark.offset : placeIn(content, mark);
    if (mark.kind === "page") {
      const start = inOneLine(content.slice(from, from + 2 * PAGE_TEXT) || mark.words).trim();
      return { mark, chapter, from, to: from, isThere: index >= 0, quote: clip(start, PAGE_TEXT) };
    }
    const { words } = mark;
    const isThere = words !== "" && content.startsWith(words, from);
    return { mark, chapter, from, to: from + words.length, isThere, quote: inOneLine(words).trim() };
  };
  const read = (): void => {
    placed = records(readRecord(key).marks)
      .map(asMark)
      .map(place)
      .sort((one, other) => one.chapter - other.chapter || one.from - other.from || one.mark.at - other.mark.at);
  };
  /** The marks without some of them. Another tab can have changed them, so they are read again. */
  const without = (gone: readonly Mark[]): Mark[] => {
    read();
    return placed.map(({ mark }) => mark).filter(({ at }) => gone.every((each) => each.at !== at));
  };
  const save = (marks: readonly Mark[]): void => {
    areKept = savePreference(key, JSON.stringify({ marks }));
    read();
    onChange();
  };
  const add = (others: readonly Mark[], mark: Omit<Mark, "at">): Mark => {
    const added = { at: Math.max(Date.now(), ...placed.map(({ mark: { at } }) => at + 1)), ...mark };
    save([...others, added]);
    return added;
  };

  read();
  onPreferenceChange(key, () => {
    read();
    onChange();
  });

  return {
    list: () => placed,
    highlight(chapter, { from, to }) {
      read();
      const old = placed.filter(
        (each) => each.mark.kind === "words" && each.isThere && each.chapter === chapter && each.from < to && each.to > from,
      );
      const offset = Math.min(from, ...old.map((each) => each.from));
      const end = Math.max(to, ...old.map((each) => each.to));
      return add(without(old.map(({ mark }) => mark)), {
        kind: "words",
        chapter: names[chapter] ?? "",
        offset,
        words: (flatTexts[chapter] ?? "").slice(offset, end),
        note: old.map(({ mark }) => mark.note.trim()).filter(Boolean).join("\n\n"),
      });
    },
    bookmark(chapter, offset) {
      const words = wordsAt(flatTexts[chapter] ?? "", offset);
      return add(without([]), { kind: "page", chapter: names[chapter] ?? "", offset, words, note: "" });
    },
    write: (mark, note) => save([...without([mark]), { ...mark, note }]),
    remove: (gone) => save(without(gone)),
    areKept: () => areKept,
  };
}

function asMark({ at, kind, chapter, offset, words, note }: Record<string, unknown>): Mark {
  return {
    at: Number(at) || 0,
    kind: kind === "page" ? "page" : "words",
    chapter: text(chapter),
    offset: Number(offset) || 0,
    words: text(words),
    note: text(note),
  };
}
