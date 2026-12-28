// What the reader has marked in a book: words that he has highlighted, and pages with a bookmark. Each
// mark can have a note. The browser keeps them, with one entry for each book.

import { records, text } from "../json.ts";
import { onPreferenceChange, readRecord, savePreference } from "../preference.ts";
import { clip } from "../text.ts";
import { uuidFor } from "../uuid.ts";
import { DEFAULT_COLOR, type HighlightColor, normalizeColor } from "./colors.ts";
import { placeIn, wordsAt } from "./progress.ts";
import { inOneLine, type Part } from "./text.ts";

const PREFIX = "hf-marks:";
/** So much of the text that follows a bookmark is in the list. */
const PAGE_TEXT = 90;

export interface Mark {
  /** When it was made, in milliseconds. No other mark of the book has the same time. */
  at: number;
  /** The name that it had in a file. A mark that was made here gets one when it goes into a file. */
  id?: string | undefined;
  /** When its note or color was changed last, in milliseconds. */
  changed?: number | undefined;
  kind: "words" | "page";
  /** What the address calls the chapter. */
  chapter: string;
  /** The place in the text of the chapter, and the words that stand there. */
  offset: number;
  words: string;
  note: string;
  /** The highlight color name. Absent on bookmarks and on highlights kept before colors existed. */
  color?: string | undefined;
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
  highlight(chapter: number, part: Part, color?: HighlightColor): Mark;
  bookmark(chapter: number, offset: number): Mark;
  write(mark: Mark, note: string): void;
  recolor(mark: Mark, color: HighlightColor): void;
  remove(gone: readonly Mark[]): void;
  /** Adds the marks of a file, and says what has come of it. */
  merge(others: readonly Mark[]): Merged;
  /** False when the browser refuses to keep them. They are lost with the page then. */
  areKept(): boolean;
  /** The reader has saved all of them in a file. */
  setFiled(): void;
  /** Whether he has files with all of them as they are now, which he has saved or opened. */
  areFiled(): boolean;
}

/** How many marks were new, how many of these are not in the text, and how many notes have changed. */
export interface Merged {
  added: number;
  gone: number;
  changed: number;
}

/** The name of a mark of a book, which is the same on every device. */
export function idOf(book: string, { id, at, chapter, words }: Mark): string {
  return id ?? uuidFor(at, [book, chapter, words].join("\n"));
}

/** A text on one line. A new version of a chapter can break its lines at other places. */
export function withoutBreaks(content: string): string {
  return content.replace(/\s/g, " ");
}

/** Reads the marks of a book, whose chapters have these names and texts. The function runs after every change. */
export function keepMarks(
  book: string,
  names: readonly string[],
  texts: readonly string[],
  onChange: () => void,
): Marks {
  const key = PREFIX + book;
  const flatTexts = texts.map(withoutBreaks);
  let placed: PlacedMark[] = [];
  let areKept = true;
  /** Marks that have not changed since this time, in milliseconds, are in a file. */
  let filed = 0;

  const now = (): number => Math.max(Date.now(), filed + 1);
  const areFiled = (): boolean => latest(placed.map(({ mark }) => mark)) <= filed;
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
    const kept = readRecord(key);
    filed = Number(kept.filed) || 0;
    placed = records(kept.marks)
      .map(asMark)
      .map(place)
      .sort((one, other) => one.chapter - other.chapter || one.from - other.from || one.mark.at - other.mark.at);
  };
  /** The marks without some of them. Another tab can have changed them, so they are read again. */
  const without = (gone: readonly Mark[]): Mark[] => {
    read();
    return placed.map(({ mark }) => mark).filter(({ at }) => gone.every((each) => each.at !== at));
  };
  const save = (marks: readonly Mark[], areInFiles = false): void => {
    if (areInFiles) filed = Math.max(Date.now(), latest(marks));
    areKept = savePreference(key, JSON.stringify({ marks, filed }));
    read();
    onChange();
  };
  const add = (others: readonly Mark[], mark: Omit<Mark, "at">): Mark => {
    const added = { at: Math.max(now(), ...placed.map(({ mark: { at } }) => at + 1)), ...mark };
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
    highlight(chapter, { from, to }, color) {
      read();
      const old = placed.filter(
        (each) => each.mark.kind === "words" && each.isThere && each.chapter === chapter && each.from < to && each.to > from,
      );
      const offset = Math.min(from, ...old.map((each) => each.from));
      const end = Math.max(to, ...old.map((each) => each.to));
      const keptColor = color ?? old[0]?.mark.color;
      return add(without(old.map(({ mark }) => mark)), {
        kind: "words",
        chapter: names[chapter] ?? "",
        offset,
        words: (flatTexts[chapter] ?? "").slice(offset, end),
        note: old.map(({ mark }) => mark.note.trim()).filter(Boolean).join("\n\n"),
        ...(keptColor && { color: keptColor }),
      });
    },
    bookmark(chapter, offset) {
      const words = wordsAt(flatTexts[chapter] ?? "", offset);
      return add(without([]), { kind: "page", chapter: names[chapter] ?? "", offset, words, note: "" });
    },
    write: (mark, note) => save([...without([mark]), { ...mark, note, changed: now() }]),
    recolor: (mark, color) => save([...without([mark]), { ...mark, color, changed: now() }]),
    remove: (gone) => save(without(gone)),
    merge(others) {
      read();
      const wereFiled = areFiled();
      const all = new Map(placed.map((each) => [idOf(book, each.mark), each]));
      const times = new Set(placed.map(({ mark }) => mark.at));
      const count = { added: 0, gone: 0, changed: 0 };
      for (const other of others) {
        const id = idOf(book, other);
        const same = all.get(id);
        if (same) {
          const noteUpdates = hasNewerNote(other, same.mark);
          const colorUpdates = hasNewerColor(other, same.mark);
          if (!noteUpdates && !colorUpdates) continue;
          const changed = Math.max(same.mark.changed ?? 0, other.changed ?? 0) || undefined;
          all.set(id, {
            ...same,
            mark: {
              ...same.mark,
              ...(noteUpdates && { note: other.note }),
              ...(colorUpdates && other.color && { color: other.color }),
              changed,
            },
          });
          count.changed += 1;
          continue;
        }
        let at = Math.min(other.at, Date.now());
        while (times.has(at)) at += 1;
        times.add(at);
        const added = place({ ...other, id, at });
        if ([...all.values()].some((each) => covers(each, added))) continue;
        for (const [key, each] of all) if (covers(added, each)) all.delete(key);
        all.set(id, added);
        count.added += 1;
        if (!added.isThere) count.gone += 1;
      }
      if (count.added || count.changed) save([...all.values()].map(({ mark }) => mark), wereFiled);
      return count;
    },
    areKept: () => areKept,
    setFiled: () => save(without([]), true),
    areFiled,
  };
}

/** When one of these marks was made or changed last. The clock of another device can be ahead. */
function latest(marks: readonly Mark[]): number {
  return Math.max(0, ...marks.map(({ at, changed = at }) => changed));
}

/** Whether the note of the first version of a mark takes the place of the other one. An empty one never does. */
function hasNewerNote(one: Mark, other: Mark): boolean {
  const isLater = (one.changed ?? one.at) > (other.changed ?? other.at);
  return one.note.trim() !== "" && one.note !== other.note && (isLater || !other.note.trim());
}

/** Whether the color of the first version of a mark takes the place of the other one. */
function hasNewerColor(one: Mark, other: Mark): boolean {
  if (!one.color || one.color === (other.color ?? DEFAULT_COLOR)) return false;
  const isLater = (one.changed ?? one.at) > (other.changed ?? other.at);
  return isLater || !other.color;
}

/** Whether nothing is lost when only the first of two marks stays. */
function covers(one: PlacedMark, other: PlacedMark): boolean {
  const isAround = one.chapter === other.chapter && one.from <= other.from && one.to >= other.to;
  const isSameKind = one.mark.kind === other.mark.kind && one.isThere && other.isThere;
  const isSameColor = (one.mark.color ?? DEFAULT_COLOR) === (other.mark.color ?? DEFAULT_COLOR);
  return isSameKind && isAround && isSameColor && one.mark.note.includes(other.mark.note.trim());
}

export function asMark({ at, id, changed, kind, chapter, offset, words, note, color }: Record<string, unknown>): Mark {
  const keptColor = normalizeColor(color);
  return {
    at: Number(at) || 0,
    id: text(id) || undefined,
    changed: Number(changed) || undefined,
    kind: kind === "page" ? "page" : "words",
    chapter: text(chapter),
    offset: Number(offset) || 0,
    words: text(words),
    note: text(note),
    ...(keptColor && { color: keptColor }),
  };
}
