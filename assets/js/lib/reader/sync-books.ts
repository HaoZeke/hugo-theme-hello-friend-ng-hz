// Only the reader's three collections participate. Site settings, local export dates and other browser data stay here.
import { isRecord } from "../json.ts";
import { CARDS_PREFIX, parseCards, serializeCards } from "./cards.ts";
import { asMark, idOf, type Mark } from "./marks.ts";
import { asProgress } from "./progress.ts";
import { items, key, type Journal, type Page } from "./sync-state.ts";

export const ARTICLE_SCOPE_PREFIX = "article:";
const MARKS_PREFIX = "hf-marks:";
const ARTICLE_MARKS_PREFIX = MARKS_PREFIX + ARTICLE_SCOPE_PREFIX;

type Read = Pick<Storage, "getItem"> & Partial<Pick<Storage, "length" | "key">>;
export type Updates = Map<string, string | null>;

/** Canonical sync/storage scope key for a standalone blog article pathname. */
export function articleScopeKey(pathname: string): string {
  const clean = pathname.replace(/\/+$/, "") || "/";
  return `${ARTICLE_SCOPE_PREFIX}${clean}`;
}

function scopesOf(books: readonly string[], store: Read, journal?: Journal): string[] {
  const result = new Set<string>(books);
  if (typeof store.length === "number" && typeof store.key === "function") {
    for (let index = 0; index < store.length; index += 1) {
      const storageKey = store.key(index);
      if (storageKey?.startsWith(ARTICLE_MARKS_PREFIX)) {
        result.add(storageKey.slice(MARKS_PREFIX.length));
      }
    }
  }
  if (journal) {
    for (const entryKey of journal.keys()) {
      const parsed: unknown = JSON.parse(entryKey);
      if (Array.isArray(parsed) && typeof parsed[0] === "string" && parsed[0].startsWith(ARTICLE_SCOPE_PREFIX)) {
        result.add(parsed[0]);
      }
    }
  }
  return [...result];
}

function read(store: Read, name: string): Record<string, unknown> {
  const raw = store.getItem(name);
  if (raw === null) return {};
  const value: unknown = JSON.parse(raw);
  if (!isRecord(value) || Array.isArray(value)) throw new Error("Cannot read book");
  return value;
}

function list(value: unknown): Record<string, unknown>[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(isRecord)) throw new Error("Cannot read items");
  return value;
}

export function entries(books: readonly string[], store: Read): Map<string, Page> {
  const result = new Map<string, Page>();
  for (const book of scopesOf(books, store)) {
    const page: Page = new Map();
    result.set(book, page);
    const put = (name: string, data: unknown, at: number): void => {
      if (page.has(name)) throw new Error("Duplicate reading entry");
      page.set(name, { value: JSON.stringify(data), when: Math.max(at, 1) });
    };
    const place = asProgress(read(store, "hf-book:" + book));
    if (place) put(key(book, "place"), place, place.at);
    for (const record of list(read(store, "hf-marks:" + book).marks)) {
      const mark = asMark(record);
      const { at, chapter, kind, words, offset, note, color, changed } = mark;
      const id = idOf(book, mark);
      put(key(book, "mark", id), { at, chapter, kind, words, offset }, at);
      put(key(book, "note", id), note, changed ?? at);
      put(key(book, "color", id), color ?? "", changed ?? at);
    }
    const raw = list(read(store, CARDS_PREFIX + book).cards);
    const cards = parseCards(raw, book);
    if (cards.length !== raw.length) throw new Error("Cannot read a flashcard");
    for (const card of cards) {
      const { id, front, back, chapter, at, quote, fsrs, changed } = card;
      if (card.book !== book) throw new Error("Card from another book");
      put(key(book, "card", id), { front, back, chapter, at, quote }, changed ?? at);
      put(key(book, "review", id), fsrs, fsrs.lastReviewAt ?? at);
    }
  }
  return result;
}

function object(value: string): Record<string, unknown> {
  const result: unknown = JSON.parse(value);
  if (!isRecord(result) || Array.isArray(result)) throw new Error("Unreadable entry");
  return result;
}

/** Prepare the whole update first. The caller writes it before allowing any asynchronous work. */
export function prepare(books: readonly string[], journal: Journal, store: Read): Updates {
  const changes: Updates = new Map();
  const change = (name: string, value: string | null): void => {
    if (value !== store.getItem(name)) changes.set(name, value);
  };
  for (const book of scopesOf(books, store, journal)) {
    const progress = journal.get(key(book, "place"));
    if (progress) {
      const value = progress[2] === null ? null : asProgress(object(progress[2]));
      if (!value && progress[2] !== null) throw new Error("Missing chapter");
      change("hf-book:" + book, value && JSON.stringify(value));
    }

    const marks: Mark[] = [];
    const times = new Set<number>();
    for (const id of items(journal, book, "mark")) {
      const raw = object(journal.get(key(book, "mark", id))![2]!);
      const note = journal.get(key(book, "note", id));
      const color = journal.get(key(book, "color", id));
      const mark = asMark({ ...raw, id, note: JSON.parse(note?.[2] ?? '""'), color: JSON.parse(color?.[2] ?? '""') });
      // An old mark can be known only by its creation time. Keep its stable id when two clocks agreed.
      if (!Number.isSafeInteger(mark.at)) throw new Error("Invalid creation date");
      while (times.has(mark.at)) {
        if (mark.at >= Number.MAX_SAFE_INTEGER) throw new Error("Invalid creation date");
        mark.at++;
      }
      times.add(mark.at);
      const when = Math.max(note?.[0] ?? 0, color?.[0] ?? 0);
      if (when > mark.at) mark.changed = when;
      marks.push(mark);
    }
    const marked = "hf-marks:" + book;
    if (marks.length || store.getItem(marked) !== null) {
      const current = read(store, marked);
      marks.sort((a, b) => a.at - b.at);
      const deleted: Record<string, number> = {};
      if (isRecord(current.deleted) && !Array.isArray(current.deleted)) {
        for (const [id, when] of Object.entries(current.deleted)) {
          const ms = Number(when);
          if (id && Number.isFinite(ms) && ms > 0) deleted[id] = ms;
        }
      }
      for (const [entryKey, [when, , value]] of journal) {
        if (value !== null) continue;
        const parsed: unknown = JSON.parse(entryKey);
        if (
          Array.isArray(parsed) &&
          parsed[0] === book &&
          parsed[1] === "mark" &&
          typeof parsed[2] === "string" &&
          parsed[2]
        ) {
          deleted[parsed[2]] = Math.max(deleted[parsed[2]] ?? 0, when);
        }
      }
      for (const mark of marks) {
        delete deleted[idOf(book, mark)];
      }
      const nextPayload: Record<string, unknown> = { ...current, marks };
      if (Object.keys(deleted).length) nextPayload.deleted = deleted;
      else delete nextPayload.deleted;
      change(marked, JSON.stringify(nextPayload));
    }

    const cards = items(journal, book, "card").map((id) => {
      const [when, , value] = journal.get(key(book, "card", id))!;
      const review = journal.get(key(book, "review", id));
      const [card] = parseCards([{ ...object(value!), id, book, fsrs: review?.[2] ? object(review[2]) : undefined }], book);
      if (!card) throw new Error("Incomplete card");
      const changed = Math.max(when, review?.[0] ?? 0);
      if (changed > card.at) card.changed = changed;
      return card;
    });
    const deck = CARDS_PREFIX + book;
    if (cards.length || store.getItem(deck) !== null) {
      cards.sort((a, b) => a.at - b.at);
      change(deck, JSON.stringify({ ...read(store, deck), cards: serializeCards(cards) }));
    }
  }
  return changes;
}

/** Restore the original values after a failed write, for example if the browser runs out of space. */
export function apply(changes: Updates, store: Pick<Storage, "getItem" | "setItem" | "removeItem">): void {
  const saved: [string, string | null][] = [];
  const write = (name: string, value: string | null): void => {
    if (value === null) store.removeItem(name);
    else store.setItem(name, value);
  };
  try {
    for (const [name, value] of changes) {
      const old = store.getItem(name);
      write(name, value);
      saved.push([name, old]);
    }
  } catch (error) {
    for (const [name, value] of saved.reverse()) write(name, value);
    throw error;
  }
}
