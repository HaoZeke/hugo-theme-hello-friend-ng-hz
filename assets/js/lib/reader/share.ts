// Shareable links for a book without a server: one for selected words, a quotation with its source,
// and one that carries all highlights and notes in the fragment after "#", which no server receives.

import { isRecord, text } from "../json.ts";
import {
  DEFAULT_COLOR,
  DEFAULT_COLOR_NAMES,
  HIGHLIGHT_COLORS,
  type HighlightColor,
  normalizeColor,
  sanitizeColorName,
} from "./colors.ts";
import { type Letters, lettersIn, onlyLetters } from "./letters.ts";
import { type Mark, type PlacedMark, withoutBreaks } from "./marks.ts";
import { placeIn } from "./progress.ts";
import type { Place } from "./selectors.ts";
import { inOneLine, type Part } from "./text.ts";

export const QUOTE_PREFIX = "quote=";
export const NOTES_PREFIX = "notes=";

/** Selections with up to so many non-space code points are stored in full; longer ones store start and end. */
const SHORT_QUOTE = 80;
/** Code points kept at each end of a long selection. */
const EDGE = 36;
/** Non-space code points of surrounding context for a single quote link. */
const QUOTE_CONTEXT = 24;
/** Non-space code points of context for short highlights in a shared-notes link. */
const MARK_CONTEXT = 16;
/** So many consecutive letters are not the same at two places by chance. */
const SURE = 32;
/** Cap on unpacked shared-notes bytes to guard against malformed links. */
const MAX_NOTES_BYTES = 1_000_000;
/** So much of the text following a bookmark is shown in the shared list. */
const PAGE_TEXT = 90;

const COLOR_CODES: Readonly<Record<HighlightColor, number>> = {
  green: 1,
  yellow: 2,
  blue: 3,
  pink: 4,
};
const CODE_TO_COLOR: Readonly<Record<number, HighlightColor>> = {
  1: "green",
  2: "yellow",
  3: "blue",
  4: "pink",
};
const COLOR_KEYS: Readonly<Record<HighlightColor, string>> = {
  green: "g",
  yellow: "y",
  blue: "b",
  pink: "p",
};
const KEY_TO_COLOR: Readonly<Record<string, HighlightColor>> = {
  g: "green",
  y: "yellow",
  b: "blue",
  p: "pink",
};

export interface QuoteAnchor {
  start: string;
  end?: string | undefined;
  before: string;
  after: string;
  near: number;
  length?: number | undefined;
}

export interface QuoteSource {
  words: string;
  author: string;
  chapter: string;
  book: string;
  date: string;
  link: string;
}

export interface SharedMark {
  mark: Mark;
  before: string;
  after: string;
}

export interface SharedNotes {
  marks: SharedMark[];
  colors: Partial<Record<HighlightColor, string>>;
}

/** Whether a hash fragment (with or without leading "#") is a quote link or a shared-notes link. */
export function isShareHash(hash: string): boolean {
  const bare = hash.startsWith("#") ? hash.slice(1) : hash;
  return bare.startsWith(QUOTE_PREFIX) || bare.startsWith(NOTES_PREFIX);
}

/** Encodes selected words of a chapter into a fragment value ("quote=...") without needing async streams. */
export function encodeQuoteHash(chapterText: string, part: Part, letters: Letters = lettersIn(chapterText)): string {
  const spot = letters.spotAt(part);
  if (!spot.words) return "";
  const before = takeEnd(spot.before, QUOTE_CONTEXT);
  const after = takeStart(spot.after, QUOTE_CONTEXT);
  const units = [...spot.words];
  const payload =
    units.length <= SHORT_QUOTE
      ? [1, spot.words, before, after, spot.near]
      : [1, units.slice(0, EDGE).join(""), before, after, spot.near, units.slice(-EDGE).join(""), spot.words.length];
  return `${QUOTE_PREFIX}${toBase64Url(new TextEncoder().encode(JSON.stringify(payload)))}`;
}

/** Decodes a "#quote=..." fragment back into a quote anchor, or undefined when invalid. */
export function decodeQuoteHash(hash: string): QuoteAnchor | undefined {
  const bare = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!bare.startsWith(QUOTE_PREFIX)) return undefined;
  const bytes = fromBase64Url(bare.slice(QUOTE_PREFIX.length));
  if (!bytes || bytes.length > 16_384) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
  if (!Array.isArray(parsed) || parsed[0] !== 1) return undefined;
  const start = onlyLetters(text(parsed[1]));
  if (!start) return undefined;
  const before = onlyLetters(text(parsed[2]));
  const after = onlyLetters(text(parsed[3]));
  const near = Math.max(0, Math.floor(Number(parsed[4]) || 0));
  const end = onlyLetters(text(parsed[5]));
  const length = Number(parsed[6]) > 0 ? Math.floor(Number(parsed[6])) : undefined;
  return end ? { start, end, before, after, near, length } : { start, before, after, near };
}

/** Finds a quote anchor in a book, preferring the named chapter and falling back across chapters if moved. */
export function findQuoteInBook(
  texts: readonly string[],
  namedChapter: number,
  anchor: QuoteAnchor,
): Place | undefined {
  const findIn = (chapter: number): (Part & { same: number }) | undefined => {
    const content = texts[chapter];
    if (content === undefined) return undefined;
    return anchor.end ? findSpan(content, anchor) : lettersIn(content).find({
      words: anchor.start,
      before: anchor.before,
      after: anchor.after,
      near: anchor.near,
    });
  };

  const contextTotal = anchor.before.length + anchor.after.length;
  const baseWords = anchor.start.length + (anchor.end?.length ?? 0);
  const named = namedChapter >= 0 && namedChapter < texts.length ? findIn(namedChapter) : undefined;
  const goodContext = Math.min(contextTotal, 8);
  if (named && (named.same >= baseWords + goodContext || named.same === baseWords + contextTotal)) {
    return { chapter: namedChapter, from: named.from, to: named.to };
  }

  let best: (Place & { same: number }) | undefined = named
    ? { chapter: namedChapter, from: named.from, to: named.to, same: named.same }
    : undefined;
  for (let chapter = 0; chapter < texts.length; chapter += 1) {
    if (chapter === namedChapter) continue;
    const found = findIn(chapter);
    if (!found) continue;
    if (namedChapter >= 0 && found.same < SURE) continue;
    if (!best || found.same > best.same) best = { chapter, from: found.from, to: found.to, same: found.same };
  }
  return best ? { chapter: best.chapter, from: best.from, to: best.to } : undefined;
}

/** Formats selected words together with their author, title, date, and direct link. */
export function formatQuoteWithSource({ words, author, chapter, book, date, link }: QuoteSource): string {
  const cleaned = words
    .replaceAll("\uFFFC", "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const title = chapter && book && chapter !== book ? `“${chapter}”, ${book}` : book || chapter;
  const credit = [author.trim(), title].filter(Boolean).join(", ");
  const dated = date.trim() ? `${credit}${credit ? " " : ""}(${date.trim()})` : credit;
  const lines = [`“${cleaned}”`];
  if (dated) lines.push(`— ${dated}`);
  lines.push(link);
  return lines.join("\n");
}

/** Encodes all highlights, bookmarks, notes, and custom color names of a book into "#notes=...". */
export async function encodeSharedNotesHash(
  chapterNames: readonly string[],
  texts: readonly string[],
  marks: readonly PlacedMark[],
  customColors: Partial<Record<HighlightColor, string>> = {},
): Promise<string> {
  const chapters: string[] = [];
  const chapterIndex = (name: string): number => {
    const existing = chapters.indexOf(name);
    if (existing >= 0) return existing;
    chapters.push(name);
    return chapters.length - 1;
  };
  const lettersCache = new Map<number, Letters>();
  const lettersOf = (chapter: number): Letters => {
    let cached = lettersCache.get(chapter);
    if (!cached) {
      cached = lettersIn(texts[chapter] ?? "");
      lettersCache.set(chapter, cached);
    }
    return cached;
  };

  const baseTime = marks.length ? Math.min(...marks.map(({ mark }) => mark.at)) : 0;
  const encodedColors: Record<string, string> = {};
  for (const color of HIGHLIGHT_COLORS) {
    const label = sanitizeColorName(customColors[color]);
    if (label && label !== DEFAULT_COLOR_NAMES[color]) encodedColors[COLOR_KEYS[color]] = label;
  }

  const encodedMarks = marks.map((placed) => {
    const { mark } = placed;
    const chName = chapterNames[placed.chapter] ?? mark.chapter;
    const code: number | string =
      mark.kind === "page"
        ? 0
        : (COLOR_CODES[(mark.color ?? DEFAULT_COLOR) as HighlightColor] ?? mark.color ?? COLOR_CODES[DEFAULT_COLOR]);
    const offset = placed.isThere ? placed.from : mark.offset;
    const note = mark.note.trim();
    const dt = Math.max(0, mark.at - baseTime);
    let before = "";
    let after = "";
    if (placed.isThere && mark.kind === "words" && onlyLetters(mark.words).length < SURE) {
      const spot = lettersOf(placed.chapter).spotAt(placed);
      before = takeEnd(spot.before, MARK_CONTEXT);
      after = takeStart(spot.after, MARK_CONTEXT);
    }
    const tuple: unknown[] = [code, chapterIndex(chName), offset, mark.words, note, dt, before, after];
    while (tuple.length > 4 && (tuple.at(-1) === "" || tuple.at(-1) === 0)) tuple.pop();
    return tuple;
  });

  const payload: Record<string, unknown> = {
    v: 1,
    c: chapters,
    ...(baseTime > 0 && { t: baseTime }),
    ...(Object.keys(encodedColors).length && { n: encodedColors }),
    m: encodedMarks,
  };
  const raw = new TextEncoder().encode(JSON.stringify(payload));
  return `${NOTES_PREFIX}${toBase64Url(await packBytes(raw))}`;
}

/** Decodes a "#notes=..." fragment into shared marks and custom color names, or undefined when invalid. */
export async function decodeSharedNotesHash(hash: string): Promise<SharedNotes | undefined> {
  const bare = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!bare.startsWith(NOTES_PREFIX)) return undefined;
  const packed = fromBase64Url(bare.slice(NOTES_PREFIX.length));
  if (!packed || packed.length > MAX_NOTES_BYTES) return undefined;
  const raw = await unpackBytes(packed);
  if (!raw) return undefined;

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || parsed.v !== 1 || !Array.isArray(parsed.c) || !Array.isArray(parsed.m)) return undefined;

  const chapters = parsed.c.map((entry) => text(entry));
  const baseTime = Math.max(0, Math.floor(Number(parsed.t) || 0));
  const colors: Partial<Record<HighlightColor, string>> = {};
  if (isRecord(parsed.n)) {
    for (const [key, value] of Object.entries(parsed.n)) {
      const color = KEY_TO_COLOR[key];
      if (!color) continue;
      const label = sanitizeColorName(value);
      if (label && label !== DEFAULT_COLOR_NAMES[color]) colors[color] = label;
    }
  }

  const marks: SharedMark[] = [];
  for (const row of parsed.m) {
    if (!Array.isArray(row) || row.length < 4) continue;
    const rawCode = row[0];
    const isBookmark = rawCode === 0;
    const color = isBookmark
      ? undefined
      : typeof rawCode === "number"
        ? (CODE_TO_COLOR[rawCode] ?? DEFAULT_COLOR)
        : normalizeColor(rawCode);
    const chIdx = Number(row[1]);
    const chapter = Number.isInteger(chIdx) && chIdx >= 0 && chIdx < chapters.length ? (chapters[chIdx] ?? "") : "";
    const offset = Math.max(0, Math.floor(Number(row[2]) || 0));
    const words = withoutBreaks(text(row[3]));
    const note = text(row[4]);
    const dt = Math.max(0, Math.floor(Number(row[5]) || 0));
    const before = onlyLetters(text(row[6]));
    const after = onlyLetters(text(row[7]));
    const at = baseTime > 0 ? baseTime + dt : Date.now() + marks.length;
    marks.push({
      mark: {
        at,
        kind: isBookmark ? "page" : "words",
        chapter,
        offset,
        words,
        note,
        ...(color && { color }),
      },
      before,
      after,
    });
  }
  return { marks, colors };
}

/** Places decoded shared marks into the current text of a book so they can be viewed and merged cleanly. */
export function placeSharedMarks(
  shared: SharedNotes,
  chapterNames: readonly string[],
  texts: readonly string[],
): PlacedMark[] {
  const flatTexts = texts.map(withoutBreaks);
  const placed = shared.marks.map(({ mark, before, after }): PlacedMark => {
    const named = chapterNames.indexOf(mark.chapter);
    if (mark.kind === "page") {
      const chapter = named < 0 ? chapterNames.length : named;
      const content = flatTexts[chapter] ?? "";
      const from = named < 0 ? mark.offset : placeIn(content, mark);
      const start = inOneLine(content.slice(from, from + 2 * PAGE_TEXT) || mark.words).trim();
      const resolved: Mark = named >= 0 ? { ...mark, offset: from } : mark;
      return {
        mark: resolved,
        chapter,
        from,
        to: from,
        isThere: named >= 0,
        quote: start.length > PAGE_TEXT ? `${start.slice(0, PAGE_TEXT - 1).trimEnd()}…` : start,
      };
    }

    const wordsLetters = onlyLetters(mark.words);
    let found: Place | undefined;
    if (wordsLetters) {
      const namedText = named >= 0 ? (texts[named] ?? "") : "";
      const near = named >= 0 ? onlyLetters(namedText.slice(0, Math.min(mark.offset, namedText.length))).length : 0;
      const units = [...wordsLetters];
      const anchor: QuoteAnchor =
        units.length <= SHORT_QUOTE
          ? { start: wordsLetters, before, after, near }
          : {
              start: units.slice(0, EDGE).join(""),
              end: units.slice(-EDGE).join(""),
              before,
              after,
              near,
              length: wordsLetters.length,
            };
      found = findQuoteInBook(texts, named, anchor);
    }
    if (found) {
      const currentWords = withoutBreaks((texts[found.chapter] ?? "").slice(found.from, found.to));
      const resolved: Mark = {
        ...mark,
        chapter: chapterNames[found.chapter] ?? mark.chapter,
        offset: found.from,
        words: currentWords || mark.words,
      };
      return {
        mark: resolved,
        chapter: found.chapter,
        from: found.from,
        to: found.to,
        isThere: currentWords !== "",
        quote: inOneLine(currentWords || mark.words).trim(),
      };
    }
    const fallbackChapter = named < 0 ? chapterNames.length : named;
    return {
      mark,
      chapter: fallbackChapter,
      from: mark.offset,
      to: mark.offset + mark.words.length,
      isThere: false,
      quote: inOneLine(mark.words).trim(),
    };
  });
  return placed.sort((one, other) => one.chapter - other.chapter || one.from - other.from || one.mark.at - other.mark.at);
}

/** Finds a long start..end anchor inside one chapter text, tolerating edits inside or around the span. */
function findSpan(content: string, { start, end = "", before, after, near, length = 0 }: QuoteAnchor): (Part & { same: number }) | undefined {
  const letters = onlyLetters(content);
  const places: number[] = [];
  for (const { 0: word, index } of content.matchAll(/[^\s\uFFFC]+/g)) {
    for (let at = 0; at < word.length; at += 1) places.push(index + at);
  }
  const starts: Array<{ at: number; same: number }> = [];
  for (let at = letters.indexOf(start); at >= 0; at = letters.indexOf(start, at + 1)) {
    const same = sameAtEnd(letters.slice(Math.max(0, at - before.length), at), before);
    starts.push({ at, same });
  }
  if (!starts.length) return undefined;
  const ends: Array<{ at: number; same: number }> = [];
  for (let at = letters.indexOf(end); at >= 0; at = letters.indexOf(end, at + 1)) {
    const stop = at + end.length;
    const same = sameAtStart(letters.slice(stop, stop + after.length), after);
    ends.push({ at, same });
  }
  if (!ends.length) return undefined;

  let best: { startAt: number; endAt: number; same: number; lenDiff: number; nearDiff: number } | undefined;
  for (const s of starts) {
    for (const e of ends) {
      if (e.at < s.at || e.at + end.length < s.at + start.length) continue;
      const spanLen = e.at + end.length - s.at;
      const same = start.length + end.length + s.same + e.same;
      const lenDiff = length > 0 ? Math.abs(spanLen - length) : spanLen;
      const nearDiff = Math.abs(s.at - near);
      if (
        !best ||
        same > best.same ||
        (same === best.same && (lenDiff < best.lenDiff || (lenDiff === best.lenDiff && nearDiff < best.nearDiff)))
      ) {
        best = { startAt: s.at, endAt: e.at, same, lenDiff, nearDiff };
      }
    }
  }
  if (!best) return undefined;
  const first = places[best.startAt];
  const last = places[best.endAt + end.length - 1];
  return first === undefined || last === undefined ? undefined : { from: first, to: last + 1, same: best.same };
}

function sameAtStart(one: string, other: string): number {
  let count = 0;
  while (count < one.length && one[count] === other[count]) count += 1;
  return count;
}

function sameAtEnd(one: string, other: string): number {
  let count = 0;
  while (count < one.length && one.at(-1 - count) === other.at(-1 - count)) count += 1;
  return count;
}

function takeStart(value: string, count: number): string {
  return [...value].slice(0, count).join("");
}

function takeEnd(value: string, count: number): string {
  return [...value].slice(-count).join("");
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): Uint8Array | undefined {
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) return undefined;
  const padded = encoded.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (encoded.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return undefined;
  }
}

async function packBytes(raw: Uint8Array): Promise<Uint8Array> {
  try {
    if (typeof CompressionStream === "function") {
      const stream = new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
      if (compressed.length < raw.length) {
        const tagged = new Uint8Array(compressed.length + 1);
        tagged[0] = 1;
        tagged.set(compressed, 1);
        return tagged;
      }
    }
  } catch {
    // Fall back to raw UTF-8 if deflate-raw is unsupported.
  }
  const tagged = new Uint8Array(raw.length + 1);
  tagged[0] = 0;
  tagged.set(raw, 1);
  return tagged;
}

async function unpackBytes(packed: Uint8Array): Promise<Uint8Array | undefined> {
  if (packed.length < 2) return undefined;
  const mode = packed[0];
  const body = packed.subarray(1);
  if (mode === 0) return body.length <= MAX_NOTES_BYTES ? body : undefined;
  if (mode !== 1 || typeof DecompressionStream !== "function") return undefined;
  try {
    const stream = new Blob([body as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_NOTES_BYTES) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      merged.set(chunk, at);
      at += chunk.length;
    }
    return merged;
  } catch {
    return undefined;
  }
}
