// The notes on a book in the form that programs for e-books exchange: the EPUB Annotations of the W3C.
// https://www.w3.org/TR/epub-anno-10/

import { isRecord, records, text } from "../json.ts";
import { lettersOf } from "../text.ts";
import { uuidFor } from "../uuid.ts";
import { decoded } from "./address.ts";
import type { Book } from "./book.ts";
import { type Flashcard, parseCards, serializeCards } from "./cards.ts";
import {
  DEFAULT_COLOR,
  DEFAULT_COLOR_NAMES,
  HIGHLIGHT_COLORS,
  type HighlightColor,
  normalizeColor,
  sanitizeColorName,
} from "./colors.ts";
import { idOf, type Mark, type PlacedMark, withoutBreaks } from "./marks.ts";
import { wordsAt } from "./progress.ts";
import type { Place, Selector, Selectors } from "./selectors.ts";
import { inOneLine } from "./text.ts";

const CONTEXT = "https://www.w3.org/ns/epub-anno.jsonld";
/** Where the reader is. The format has no field for this, and other programs take no notice of ours. */
const PLACE = "hf:place";
/** Custom names that the reader gave to the highlight colors. */
const COLORS = "hf:colors";
/** Flashcards and their FSRS-6 scheduling state for this book. */
const CARDS = "hf:cards";
/** Deletion timestamps keyed by mark ID so removed marks stay deleted across merges. */
const DELETED = "hf:deleted";

export interface NotedText {
  book: Book;
  /** What the page calls the book. */
  name: string;
  /** The texts of its chapters. */
  texts: readonly string[];
  selectors: Selectors;
}

/** A place in a book, without a length. */
export type Point = Pick<Place, "chapter" | "from">;

/** What a file with notes has for the open book. */
export interface Notes {
  /** The title of the book that they are for, or "". */
  title: string;
  isSameBook: boolean;
  marks: Mark[];
  /** Where the reader was, when the file says so. */
  place: Point | undefined;
  /** Custom names for highlight colors stored in the file. */
  colors: Partial<Record<HighlightColor, string>>;
  /** Flashcards stored in the file for this book. */
  cards: Flashcard[];
  /** Deletion tombstones keyed by mark ID (timestamp in milliseconds). */
  deleted: Record<string, number>;
}

/** Writes the marks of a book, and where the reader is. */
export function writeAnnotations(
  { book, name, texts, selectors }: NotedText,
  marks: readonly PlacedMark[],
  place: Point,
  colors: Partial<Record<HighlightColor, string>> = {},
  cards: readonly Flashcard[] = [],
  deleted: Readonly<Record<string, number>> = {},
): Record<string, unknown> {
  const sourceOf = (chapter: number): string => encodeURI(book.chapters[chapter]?.file ?? "");
  const describePoint = ({ chapter, from }: Point): Selector[] =>
    selectors.describe({ chapter, from, to: from + wordsAt(texts[chapter] ?? "", from).length });
  const describe = (placed: PlacedMark): Selector[] => {
    const exact = inOneLine(placed.mark.words).trim();
    if (!placed.isThere) return exact ? [{ type: "TextQuoteSelector", exact, prefix: "", suffix: "" }] : [];
    return placed.mark.kind === "page" ? describePoint(placed) : selectors.describe(placed);
  };
  const customColors = Object.keys(colors).length ? { [COLORS]: colors } : {};
  const savedCards = cards.length ? { [CARDS]: serializeCards(cards) } : {};
  const tombstones: Record<string, string> = {};
  for (const [id, when] of Object.entries(deleted)) {
    if (id && Number.isFinite(when) && when > 0) tombstones[id] = timeOf(when);
  }
  const savedDeleted = Object.keys(tombstones).length ? { [DELETED]: tombstones } : {};

  return {
    "@context": CONTEXT,
    id: uuidFor(Date.now(), name),
    type: "AnnotationSet",
    generated: timeOf(Date.now()),
    about: {
      ...(book.identifier && { "dc:identifier": [book.identifier] }),
      "dc:title": book.title,
      "dc:creator": book.authors,
    },
    [PLACE]: { source: sourceOf(place.chapter), selector: describePoint(place) },
    ...customColors,
    ...savedCards,
    ...savedDeleted,
    items: marks.map((placed) => {
      const { mark } = placed;
      const body =
        mark.kind === "words"
          ? { type: "TextualBody", value: mark.note, color: mark.color ?? DEFAULT_COLOR }
          : mark.note.trim() || mark.color
            ? { type: "TextualBody", value: mark.note, ...(mark.color && { color: mark.color }) }
            : undefined;
      return {
        id: idOf(name, mark),
        type: "Annotation",
        motivation: mark.kind === "page" ? "bookmarking" : "highlighting",
        created: timeOf(mark.at),
        ...(mark.changed && { modified: timeOf(mark.changed) }),
        target: { source: sourceOf(placed.chapter) || mark.chapter, selector: describe(placed) },
        ...(body && { body }),
      };
    }),
  };
}

/** Reads what this reader or another program has written. Throws when it is something else. */
export function readAnnotations({ book, name, texts, selectors }: NotedText, content: unknown): Notes {
  if (!isRecord(content) || !Array.isArray(content.items)) throw new Error("The file has no annotations.");
  const about = isRecord(content.about) ? content.about : {};
  const title = textIn(about["dc:title"]);
  const isNamed = book.identifier !== "" && [about["dc:identifier"]].flat().includes(book.identifier);
  // Before the standard, everything without a motivation was a highlight. Now it is a bookmark.
  const isOlder = JSON.stringify(content["@context"] ?? "").includes("/ns/anno.jsonld");

  const chapterAt = (source: string): number => {
    const path = decoded(source.replace(/[?#].*$/s, "")).replace(/^[./]+/, "");
    const isSame = (file: string): boolean => `/${file}`.endsWith(`/${path}`) || `/${path}`.endsWith(`/${file}`);
    return path ? book.chapters.findIndex(({ file, name }) => isSame(file) || path === name) : -1;
  };
  const readMark = (item: Record<string, unknown>): Mark => {
    const target = isRecord(item.target) ? item.target : {};
    const source = text(target.source);
    const list = records([target.selector].flat());
    // Without a selector, the whole chapter is meant.
    const isPoint = item.motivation === "bookmarking" || (!item.motivation && !isOlder) || !list.length;
    const named = chapterAt(source);
    const found = selectors.find(named, list, isPoint);
    const chapter = found?.chapter ?? named;
    // Words that are gone stay in the list, about where they were.
    const valueOf = (type: string, field: string): unknown => list.find((each) => each.type === type)?.[field];
    const from = found?.from ?? (Number(valueOf("TextPositionSelector", "start")) || 0);
    const all = texts[chapter] ?? "";
    const words = isPoint ? wordsAt(all, from) : all.slice(from, found?.to);
    const bodies = records([item.body].flat());
    const color = bodies.map(({ color: shade }) => normalizeColor(shade)).find(Boolean);
    return {
      id: text(item.id) || undefined,
      at: Date.parse(text(item.created)) || Date.now(),
      changed: Date.parse(text(item.modified)) || undefined,
      kind: isPoint ? "page" : "words",
      chapter: book.chapters[chapter]?.name ?? source,
      offset: from,
      words: found ? withoutBreaks(words) : inOneLine(text(valueOf("TextQuoteSelector", "exact"))).trim(),
      note: bodies.map(({ value }) => textIn(value)).filter(Boolean).join("\n\n"),
      ...(color && { color }),
    };
  };
  const place = isRecord(content[PLACE]) ? content[PLACE] : undefined;
  const colors: Partial<Record<HighlightColor, string>> = {};
  if (isRecord(content[COLORS])) {
    for (const color of HIGHLIGHT_COLORS) {
      const label = sanitizeColorName(content[COLORS][color]);
      if (label && label !== DEFAULT_COLOR_NAMES[color]) colors[color] = label;
    }
  }

  const deleted: Record<string, number> = {};
  if (isRecord(content[DELETED])) {
    for (const [id, raw] of Object.entries(content[DELETED])) {
      const ms = typeof raw === "number" ? raw : Date.parse(text(raw));
      if (id && Number.isFinite(ms) && ms > 0) deleted[id] = ms;
    }
  }

  return {
    title,
    isSameBook: isNamed || lettersOf(title) === lettersOf(book.title),
    marks: records(content.items).map(readMark),
    place: place && selectors.find(chapterAt(text(place.source)), records(place.selector), true),
    colors,
    cards: parseCards(content[CARDS], name),
    deleted,
  };
}

/** A text that can come with its language. */
function textIn(value: unknown): string {
  return text(isRecord(value) ? value.text : value);
}

function timeOf(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}
