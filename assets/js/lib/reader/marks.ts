// What the reader has marked in a book: words that he has highlighted, and pages with a bookmark. Each
// mark can have a note. The browser keeps them, with one entry for each book.

import { isRecord, records, text } from "../json.ts";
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
  /** Deletion timestamps keyed by stable mark ID so removed marks do not resurrect on merge. */
  tombstones(): Readonly<Record<string, number>>;
  /** Adds the marks of a file, and says what has come of it. */
  merge(others: readonly Mark[], deleted?: Readonly<Record<string, number>>): Merged;
  /** False when the browser refuses to keep them. They are lost with the page then. */
  areKept(): boolean;
  /** The reader has saved all of them in a file. */
  setFiled(): void;
  /** Whether he has files with all of them as they are now, which he has saved or opened. */
  areFiled(): boolean;
}

/** How many marks were new, how many of these are not in the text, how many notes changed, and how many tombstones removed local marks. */
export interface Merged {
  added: number;
  gone: number;
  changed: number;
  removed?: number;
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
  let deleted: Record<string, number> = {};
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
    deleted = asDeleted(kept.deleted);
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
    const payload = Object.keys(deleted).length ? { marks, filed, deleted } : { marks, filed };
    areKept = savePreference(key, JSON.stringify(payload));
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
    write(mark, note) {
      const remaining = without([mark]);
      delete deleted[idOf(book, mark)];
      save([...remaining, { ...mark, note, changed: now() }]);
    },
    recolor(mark, color) {
      const remaining = without([mark]);
      delete deleted[idOf(book, mark)];
      save([...remaining, { ...mark, color, changed: now() }]);
    },
    remove(gone) {
      const remaining = without(gone);
      if (!gone.length) return;
      const stamp = now();
      for (const each of gone) {
        const id = idOf(book, each);
        deleted[id] = Math.max(deleted[id] ?? 0, stamp);
      }
      save(remaining);
    },
    tombstones: () => ({ ...deleted }),
    merge(others, incomingDeleted) {
      read();
      const wereFiled = areFiled();
      let tombstonesChanged = false;
      if (incomingDeleted) {
        for (const [id, when] of Object.entries(incomingDeleted)) {
          if (!id || !Number.isFinite(when) || when <= 0) continue;
          if (when > (deleted[id] ?? 0)) {
            deleted[id] = when;
            tombstonesChanged = true;
          }
        }
      }
      const all = new Map(placed.map((each) => [idOf(book, each.mark), each]));
      let removed = 0;
      for (const [id, each] of [...all]) {
        const removedAt = deleted[id];
        if (removedAt !== undefined && removedAt >= Math.max(each.mark.at, each.mark.changed ?? 0)) {
          all.delete(id);
          removed += 1;
        }
      }
      const times = new Set([...all.values()].map(({ mark }) => mark.at));
      const count = { added: 0, gone: 0, changed: 0 };
      for (const other of others) {
        const id = idOf(book, other);
        const otherStamp = Math.max(other.at, other.changed ?? 0);
        const removedAt = deleted[id];
        if (removedAt !== undefined) {
          if (removedAt >= otherStamp) continue;
          delete deleted[id];
          tombstonesChanged = true;
        }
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
      if (count.added || count.changed || removed || tombstonesChanged) {
        save([...all.values()].map(({ mark }) => mark), wereFiled);
      }
      return removed ? { ...count, removed } : count;
    },
    areKept: () => areKept,
    setFiled: () => save(without([]), true),
    areFiled,
  };
}

function asDeleted(value: unknown): Record<string, number> {
  if (!isRecord(value) || Array.isArray(value)) return {};
  const result: Record<string, number> = {};
  for (const [id, when] of Object.entries(value)) {
    const ms = Number(when);
    if (id && Number.isFinite(ms) && ms > 0) result[id] = ms;
  }
  return result;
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

export interface MarkCounts {
  highlights: number;
  notes: number;
  bookmarks: number;
  total: number;
}

/** Counts the stored highlights, notes, and bookmarks of a book without opening it. */
export function readMarkCounts(book: string): MarkCounts {
  const kept = readRecord(PREFIX + book);
  let highlights = 0;
  let notes = 0;
  let bookmarks = 0;
  for (const raw of records(kept.marks)) {
    const mark = asMark(raw);
    if (mark.kind === "page") bookmarks += 1;
    else highlights += 1;
    if (mark.note.trim() !== "") notes += 1;
  }
  return { highlights, notes, bookmarks, total: highlights + bookmarks };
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
