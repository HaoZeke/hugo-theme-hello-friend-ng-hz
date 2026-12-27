// Flashcards for books of the reader, scheduled with FSRS-6. Stored in localStorage per book
// ("hf-cards:<book>"), carried in .annotations files, and exported to Anki plain-text TSV.

import { onReturn } from "../dom.ts";
import { isRecord, records, text } from "../json.ts";
import { onPreferenceChange, readRecord, savePreference } from "../preference.ts";
import { uuidFor } from "../uuid.ts";
import { CARD_STATE, type CardState, createCard, type FsrsCard, type Rating, reviewCard } from "./fsrs.ts";

export const CARDS_PREFIX = "hf-cards:";
const CHANGE_EVENT = "hf-cards-change";

export interface Flashcard {
  /** Stable identifier across devices and files. */
  id: string;
  /** Book slug ("physics"). */
  book: string;
  /** Chapter name ("heat"), or "" for a book-level card. */
  chapter: string;
  /** Optional excerpt from the book that the card came from. */
  quote?: string | undefined;
  /** Question or prompt shown before revealing the answer. */
  front: string;
  /** Answer shown after reveal. */
  back: string;
  /** Creation time in epoch milliseconds. */
  at: number;
  /** Last text or review change time in epoch milliseconds. */
  changed?: number | undefined;
  /** FSRS-6 scheduling state. */
  fsrs: FsrsCard;
}

export interface NewCardInput {
  front: string;
  back: string;
  chapter?: string | undefined;
  quote?: string | undefined;
}

export interface MergedCards {
  added: number;
  changed: number;
}

export interface Cards {
  /** All cards for this book, in creation order. */
  list(): readonly Flashcard[];
  /** Cards due at or before `now`, ordered for review. */
  due(now?: number): Flashcard[];
  /** Creates and saves a new card. Throws if front or back is empty. */
  create(input: NewCardInput, now?: number): Flashcard;
  /** Updates the front and back text of an existing card. */
  edit(id: string, fields: { front: string; back: string }, now?: number): Flashcard | undefined;
  /** Applies an FSRS-6 rating to an existing card. */
  review(id: string, rating: Rating, now?: number): Flashcard | undefined;
  /** Deletes a card by id. */
  remove(id: string): boolean;
  /** Merges cards from a file without regressing review progress or newer edits. */
  merge(others: readonly Flashcard[]): MergedCards;
  /** False when the browser refused to persist the last write. */
  areKept(): boolean;
  /** Marks all current cards as saved in a file. */
  setFiled(): void;
  /** Whether every card's current text and schedule is already in a file. */
  areFiled(): boolean;
}

export interface DeckBook {
  name: string;
  title: string;
}

export interface Deck {
  /** Books that currently hold at least one flashcard. */
  books(): DeckBook[];
  /** Title for a book slug, falling back to the slug. */
  titleOf(book: string): string;
  /** All cards across all books, or for one book when `book` is non-empty. */
  all(book?: string): Flashcard[];
  /** Cards due at or before `now`, ordered for review. */
  due(book?: string, now?: number): Flashcard[];
  /** Earliest future due timestamp across cards that are not yet due, or undefined. */
  nextDueAt(book?: string, now?: number): number | undefined;
  /** Finds a card by id across all books. */
  find(id: string): Flashcard | undefined;
  create(book: string, input: NewCardInput, now?: number): Flashcard;
  edit(book: string, id: string, fields: { front: string; back: string }, now?: number): Flashcard | undefined;
  review(book: string, id: string, rating: Rating, now?: number): Flashcard | undefined;
  remove(book: string, id: string): boolean;
}

interface StoredCards {
  cards: Flashcard[];
  filed: number;
}

/** Keeps the flashcards of one book, running `onChange` after every local or cross-tab update. */
export function keepCards(book: string, onChange: () => void): Cards {
  const key = CARDS_PREFIX + book;
  const self = {};
  let stored: StoredCards = { cards: [], filed: 0 };
  let areKept = true;

  const read = (): void => {
    stored = readBookCards(book);
  };
  const nextTime = (at = Date.now()): number => Math.max(at, stored.filed + 1);
  const areFiled = (): boolean => latestCardChange(stored.cards) <= stored.filed;
  const write = (cards: readonly Flashcard[], areInFiles = false): void => {
    const filed = areInFiles ? Math.max(Date.now(), latestCardChange(cards)) : stored.filed;
    areKept = writeBookCards(book, cards, filed, self);
    read();
    onChange();
  };

  read();
  onPreferenceChange(key, () => {
    read();
    onChange();
  });
  window.addEventListener(CHANGE_EVENT, (event) => {
    const detail = (event as CustomEvent<{ book?: string; source?: object }>).detail;
    if (detail?.source === self) return;
    if (!detail?.book || detail.book === book) {
      read();
      onChange();
    }
  });

  return {
    list: () => stored.cards,
    due: (now = Date.now()) => dueOrder(stored.cards, now),
    create(input, now) {
      read();
      const created = makeCard(book, stored.cards, input, now ?? nextTime());
      write([...stored.cards, created]);
      return created;
    },
    edit(id, fields, now) {
      read();
      const result = editCardInList(stored.cards, id, fields, now ?? nextTime());
      if (!result) return undefined;
      write(result.list);
      return result.card;
    },
    review(id, rating, now) {
      read();
      const time = now ?? Date.now();
      const result = reviewCardInList(stored.cards, id, rating, time, Math.max(time, stored.filed + 1));
      if (!result) return undefined;
      write(result.list);
      return result.card;
    },
    remove(id) {
      read();
      const next = stored.cards.filter((card) => card.id !== id);
      if (next.length === stored.cards.length) return false;
      write(next);
      return true;
    },
    merge(others) {
      read();
      const wereFiled = areFiled();
      const { list, count } = mergeCardLists(book, stored.cards, others);
      if (count.added || count.changed) write(list, wereFiled);
      return count;
    },
    areKept: () => areKept,
    setFiled() {
      read();
      write(stored.cards, true);
    },
    areFiled,
  };
}

/** Opens the cross-book deck across all known shelf books and any other stored `hf-cards:*` books. */
export function openDeck(knownBooks: readonly DeckBook[], onChange: () => void): Deck {
  const titles = new Map(knownBooks.map(({ name, title }) => [name, title]));
  const orderedNames = knownBooks.map(({ name }) => name);

  const bookNames = (): string[] => {
    const names = new Set(orderedNames);
    try {
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key?.startsWith(CARDS_PREFIX)) {
          const slug = key.slice(CARDS_PREFIX.length);
          if (slug) names.add(slug);
        }
      }
    } catch {
      // Storage enumeration can be blocked; known shelf books still work via preference.ts fallback.
    }
    return [...names];
  };

  const readAll = (book?: string): Flashcard[] => {
    if (book) return readBookCards(book).cards;
    return bookNames().flatMap((name) => readBookCards(name).cards);
  };

  const notify = (): void => onChange();
  window.addEventListener("storage", ({ key }) => {
    if (key === null || key.startsWith(CARDS_PREFIX)) notify();
  });
  window.addEventListener(CHANGE_EVENT, notify);
  onReturn(notify);

  return {
    books() {
      return bookNames()
        .filter((name) => readBookCards(name).cards.length > 0)
        .map((name) => ({ name, title: titles.get(name) ?? name }));
    },
    titleOf: (book) => titles.get(book) ?? book,
    all: (book) => readAll(book),
    due: (book, now = Date.now()) => dueOrder(readAll(book), now),
    nextDueAt(book, now = Date.now()) {
      let earliest: number | undefined;
      for (const card of readAll(book)) {
        if (card.fsrs.dueAt > now && (earliest === undefined || card.fsrs.dueAt < earliest)) {
          earliest = card.fsrs.dueAt;
        }
      }
      return earliest;
    },
    find(id) {
      return readAll().find((card) => card.id === id);
    },
    create(book, input, now) {
      const stored = readBookCards(book);
      const time = now ?? Math.max(Date.now(), stored.filed + 1);
      const created = makeCard(book, stored.cards, input, time);
      writeBookCards(book, [...stored.cards, created], stored.filed);
      return created;
    },
    edit(book, id, fields, now) {
      const stored = readBookCards(book);
      const result = editCardInList(stored.cards, id, fields, now ?? Math.max(Date.now(), stored.filed + 1));
      if (!result) return undefined;
      writeBookCards(book, result.list, stored.filed);
      return result.card;
    },
    review(book, id, rating, now) {
      const stored = readBookCards(book);
      const time = now ?? Date.now();
      const result = reviewCardInList(stored.cards, id, rating, time, Math.max(time, stored.filed + 1));
      if (!result) return undefined;
      writeBookCards(book, result.list, stored.filed);
      return result.card;
    },
    remove(book, id) {
      const stored = readBookCards(book);
      const next = stored.cards.filter((card) => card.id !== id);
      if (next.length === stored.cards.length) return false;
      writeBookCards(book, next, stored.filed);
      return true;
    },
  };
}

/** Parses flashcards stored inside a JSON array (such as `hf:cards` in `.annotations`). */
export function parseCards(value: unknown, fallbackBook = ""): Flashcard[] {
  const result: Flashcard[] = [];
  for (const raw of records(value)) {
    const parsed = asFlashcard(raw, fallbackBook);
    if (parsed) result.push(parsed);
  }
  return result.sort((one, other) => one.at - other.at);
}

/** Serializes cards for `hf:cards` inside `.annotations` JSON. */
export function serializeCards(cards: readonly Flashcard[]): Record<string, unknown>[] {
  return cards.map((card) => ({
    id: card.id,
    book: card.book,
    chapter: card.chapter,
    ...(card.quote && { quote: card.quote }),
    front: card.front,
    back: card.back,
    at: card.at,
    ...(card.changed !== undefined && { changed: card.changed }),
    fsrs: {
      state: card.fsrs.state,
      stability: card.fsrs.stability,
      difficulty: card.fsrs.difficulty,
      learningStep: card.fsrs.learningStep,
      scheduledDays: card.fsrs.scheduledDays,
      dueAt: card.fsrs.dueAt,
      lastReviewAt: card.fsrs.lastReviewAt,
      reps: card.fsrs.reps,
      lapses: card.fsrs.lapses,
    },
  }));
}

/**
 * Formats flashcards as an Anki 2.1.54+ tab-separated plain-text import file.
 * Uses `#html:false` so angle brackets, ampersands, and LaTeX stay literal, and RFC 4180 quoting
 * for fields containing tabs, line breaks, quotes, or a leading `#`.
 */
export function exportAnkiText(cards: readonly Flashcard[]): string {
  const lines = [
    "#separator:tab",
    "#html:false",
    "#columns:Front\tBack\tTags",
    "#tags column:3",
  ];
  for (const card of cards) {
    const tags = ankiTagsFor(card);
    lines.push(`${escapeAnkiField(card.front)}\t${escapeAnkiField(card.back)}\t${escapeAnkiField(tags)}`);
  }
  return `${lines.join("\n")}\n`;
}

function escapeAnkiField(value: string): string {
  const normalized = value.replace(/\r\n?/g, "\n");
  if (/[\t\n"]/.test(normalized) || normalized.startsWith("#")) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

function ankiTagsFor(card: Flashcard): string {
  const tags = ["reader"];
  const bookTag = sanitizeTag(card.book);
  if (bookTag) tags.push(`book::${bookTag}`);
  const chapterTag = sanitizeTag(card.chapter);
  if (chapterTag) tags.push(`chapter::${chapterTag}`);
  return tags.join(" ");
}

function sanitizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/[^A-Za-z0-9:_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function readBookCards(book: string): StoredCards {
  const kept = readRecord(CARDS_PREFIX + book);
  return {
    cards: parseCards(kept.cards, book),
    filed: Number(kept.filed) || 0,
  };
}

function writeBookCards(book: string, cards: readonly Flashcard[], filed: number, source?: object): boolean {
  const kept = savePreference(CARDS_PREFIX + book, JSON.stringify({ cards: serializeCards(cards), filed }));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { book, source } }));
  }
  return kept;
}

function makeCard(book: string, existing: readonly Flashcard[], input: NewCardInput, now: number): Flashcard {
  const front = input.front.trim();
  const back = input.back.trim();
  if (!front || !back) throw new Error("A flashcard needs both a front and a back.");
  const chapter = (input.chapter ?? "").trim();
  const quote = input.quote?.trim() || undefined;
  const at = Math.max(now, ...existing.map((card) => card.at + 1));
  const id = uuidFor(at, [book, chapter, front, back].join("\n"));
  return {
    id,
    book,
    chapter,
    ...(quote && { quote }),
    front,
    back,
    at,
    fsrs: createCard(at),
  };
}

function editCardInList(
  cards: readonly Flashcard[],
  id: string,
  fields: { front: string; back: string },
  now: number,
): { list: Flashcard[]; card: Flashcard } | undefined {
  const front = fields.front.trim();
  const back = fields.back.trim();
  if (!front || !back) throw new Error("A flashcard needs both a front and a back.");
  const index = cards.findIndex((card) => card.id === id);
  if (index < 0) return undefined;
  const current = cards[index] as Flashcard;
  const updated: Flashcard = { ...current, front, back, changed: Math.max(now, (current.changed ?? current.at) + 1) };
  const list = [...cards];
  list[index] = updated;
  return { list, card: updated };
}

function reviewCardInList(
  cards: readonly Flashcard[],
  id: string,
  rating: Rating,
  reviewTime: number,
  changedTime: number,
): { list: Flashcard[]; card: Flashcard } | undefined {
  const index = cards.findIndex((card) => card.id === id);
  if (index < 0) return undefined;
  const current = cards[index] as Flashcard;
  const updated: Flashcard = {
    ...current,
    changed: Math.max(changedTime, (current.changed ?? current.at) + 1),
    fsrs: reviewCard(current.fsrs, rating, reviewTime),
  };
  const list = [...cards];
  list[index] = updated;
  return { list, card: updated };
}

function mergeCardLists(
  book: string,
  local: readonly Flashcard[],
  others: readonly Flashcard[],
): { list: Flashcard[]; count: MergedCards } {
  const all = new Map(local.map((card) => [card.id, card]));
  const times = new Set(local.map((card) => card.at));
  const count: MergedCards = { added: 0, changed: 0 };

  for (const raw of others) {
    const other: Flashcard = { ...raw, book };
    const existing = all.get(other.id);
    if (existing) {
      const otherChanged = other.changed ?? other.at;
      const localChanged = existing.changed ?? existing.at;
      const textUpdates = otherChanged > localChanged && (other.front !== existing.front || other.back !== existing.back);
      const scheduleUpdates = hasMoreProgress(other.fsrs, existing.fsrs);
      if (!textUpdates && !scheduleUpdates) continue;
      const changed = Math.max(localChanged, otherChanged);
      all.set(other.id, {
        ...existing,
        ...(textUpdates && { front: other.front, back: other.back }),
        ...(scheduleUpdates && { fsrs: other.fsrs }),
        changed,
      });
      count.changed += 1;
      continue;
    }
    let at = Math.min(other.at, Date.now());
    while (times.has(at)) at += 1;
    times.add(at);
    all.set(other.id, { ...other, at });
    count.added += 1;
  }

  return {
    list: [...all.values()].sort((one, other) => one.at - other.at),
    count,
  };
}

function hasMoreProgress(candidate: FsrsCard, current: FsrsCard): boolean {
  if (candidate.reps !== current.reps) return candidate.reps > current.reps;
  const candReview = candidate.lastReviewAt ?? 0;
  const curReview = current.lastReviewAt ?? 0;
  if (candReview !== curReview) return candReview > curReview;
  return false;
}

function dueOrder(cards: readonly Flashcard[], now: number): Flashcard[] {
  return cards
    .filter((card) => card.fsrs.dueAt <= now)
    .sort((one, other) => {
      // Learning / Relearning / Review cards due now come before unseen New cards.
      const oneNew = one.fsrs.state === CARD_STATE.New ? 1 : 0;
      const otherNew = other.fsrs.state === CARD_STATE.New ? 1 : 0;
      return oneNew - otherNew || one.fsrs.dueAt - other.fsrs.dueAt || one.at - other.at;
    });
}

function latestCardChange(cards: readonly Flashcard[]): number {
  return Math.max(0, ...cards.map((card) => Math.max(card.changed ?? card.at, card.fsrs.lastReviewAt ?? 0)));
}

function asFlashcard(raw: Record<string, unknown>, fallbackBook: string): Flashcard | undefined {
  const front = text(raw.front).trim();
  const back = text(raw.back).trim();
  if (!front || !back) return undefined;
  const at = finiteNumber(raw.at, 0);
  const book = text(raw.book).trim() || fallbackBook;
  const chapter = text(raw.chapter).trim();
  const quote = text(raw.quote).trim() || undefined;
  const id = text(raw.id).trim() || uuidFor(at, [book, chapter, front, back].join("\n"));
  const changed = raw.changed !== undefined ? finiteNumber(raw.changed, undefined) : undefined;
  const fsrs = asFsrsCard(raw.fsrs, at);
  return {
    id,
    book,
    chapter,
    ...(quote && { quote }),
    front,
    back,
    at,
    ...(changed !== undefined && { changed }),
    fsrs,
  };
}

function asFsrsCard(value: unknown, fallbackDue: number): FsrsCard {
  if (!isRecord(value)) return createCard(fallbackDue);
  const rawState = Number(value.state);
  const state: CardState =
    rawState === CARD_STATE.New ||
    rawState === CARD_STATE.Learning ||
    rawState === CARD_STATE.Review ||
    rawState === CARD_STATE.Relearning
      ? rawState
      : CARD_STATE.New;
  const lastReviewAt =
    value.lastReviewAt === null || value.lastReviewAt === undefined
      ? null
      : finiteNumber(value.lastReviewAt, null);
  return {
    state,
    stability: Math.max(0, finiteNumber(value.stability, 0)),
    difficulty: Math.max(0, Math.min(10, finiteNumber(value.difficulty, 0))),
    learningStep: Math.max(0, Math.floor(finiteNumber(value.learningStep, 0))),
    scheduledDays: Math.max(0, Math.floor(finiteNumber(value.scheduledDays, 0))),
    dueAt: finiteNumber(value.dueAt, fallbackDue),
    lastReviewAt,
    reps: Math.max(0, Math.floor(finiteNumber(value.reps, 0))),
    lapses: Math.max(0, Math.floor(finiteNumber(value.lapses, 0))),
  };
}

function finiteNumber<Fallback>(value: unknown, fallback: Fallback): number | Fallback {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
