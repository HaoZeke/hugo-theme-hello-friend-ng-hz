// Reading speed and time left in the chapter and in the book.
// Starts at 238 words per minute (Brysbaert 2019, https://doi.org/10.1016/j.jml.2019.104047)
// and adapts to the reader's own pace once genuine reading turns are observed.

import { t } from "../i18n.ts";
import { isRecord } from "../json.ts";
import { readRecord, savePreference } from "../preference.ts";

/** Average adult silent reading speed for non-fiction, in words per minute (Brysbaert 2019). */
export const DEFAULT_WPM = 238;
export const PACE_STORAGE_KEY = "hf-reader-pace";

/** Minimum words advanced in a step before counting it toward reading speed. */
const MIN_WORDS = 25;
/** Maximum words in one step; larger jumps are navigation (TOC, search, slider), not sequential reading. */
const MAX_STEP_WORDS = 1800;
/** Minimum active dwell time in milliseconds; faster page turns are skimming or flipping through pages. */
const MIN_DWELL_MS = 2000;
/** Bounds of plausible silent reading speed in words per minute. */
const MIN_WPM = 50;
const MAX_WPM = 800;
/** Number of most recent reading samples kept in browser storage. */
const MAX_SAMPLES = 24;
/** Natural words (Latin/Greek/numbers with internal apostrophes/hyphens) and individual Han characters. */
const WORD_PATTERN = /[\p{Script=Han}]|[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

export interface PaceSample {
  /** Words read during this step. */
  words: number;
  /** Active visible milliseconds spent reading those words. */
  ms: number;
}

export interface WordIndex {
  /** Total words in each chapter. */
  chapterTotals: readonly number[];
  /** Words in chapter strictly before character offset. */
  wordsBefore(chapter: number, offset: number): number;
  /** Words between two character offsets in the same chapter. */
  wordsBetween(chapter: number, fromOffset: number, toOffset: number): number;
  /** Words remaining from offset to the end of the chapter and to the end of the book. */
  remaining(chapter: number, offset: number): { chapterWords: number; bookWords: number };
}

export interface RemainingTime {
  /** Estimated reading speed in words per minute. */
  wpm: number;
  /** Number of valid reading samples recorded so far. */
  samples: number;
  /** Words left from current position to the end of the chapter. */
  chapterWords: number;
  /** Words left from current position to the end of the book. */
  bookWords: number;
  /** Estimated minutes left in the chapter. */
  chapterMinutes: number;
  /** Estimated minutes left in the book. */
  bookMinutes: number;
}

export interface FormattedTimeLeft {
  /** Short chapter label, e.g. "6 min left in chapter" (empty when nothing remains). */
  chapter: string;
  /** Short book label when more chapters follow, e.g. "1 h 12 min in book" (empty otherwise). */
  book: string;
  /** Screen-reader phrase for book time, e.g. "1 h 12 min left in book" (empty otherwise). */
  bookSpoken: string;
}

export interface PaceTracker {
  /** Records a non-reading jump (initial load, TOC, search, slider, Back/Forward, backwards turn). */
  reset(chapter: number, offset: number): void;
  /** Observes forward reading progress. Set isPageTurn=true for discrete page turns, false for scrolling. */
  advance(chapter: number, offset: number, isPageTurn: boolean): boolean;
  /** Pauses active reading time (when the tab is hidden or Read Aloud is speaking). */
  pause(): void;
  /** Resumes active reading time when the tab is visible and silent reading continues. */
  resume(): void;
  /** Current estimated reading speed in words per minute. */
  wpm(): number;
  /** Current recorded valid samples (read-only view). */
  samples(): readonly PaceSample[];
  /** Remaining words and minutes from the given chapter and offset. */
  remaining(chapter: number, offset: number): RemainingTime;
  /** Human-readable time-left labels for the footer line. */
  format(chapter: number, offset: number): FormattedTimeLeft;
}

/** Counts natural words in a plain chapter text string. */
export function countWords(content: string): number {
  let count = 0;
  for (const _match of content.matchAll(WORD_PATTERN)) count += 1;
  return count;
}

/** Precomputes word start offsets per chapter so remaining-word queries run in O(log W). */
export function measureWords(texts: readonly string[]): WordIndex {
  const starts: number[][] = texts.map((content) => {
    const offsets: number[] = [];
    for (const match of content.matchAll(WORD_PATTERN)) {
      if (match.index !== undefined) offsets.push(match.index);
    }
    return offsets;
  });
  const chapterTotals = starts.map((offsets) => offsets.length);
  const suffixTotals: number[] = new Array(chapterTotals.length).fill(0);
  for (let i = chapterTotals.length - 2; i >= 0; i -= 1) {
    suffixTotals[i] = (suffixTotals[i + 1] ?? 0) + (chapterTotals[i + 1] ?? 0);
  }

  /** Binary search for the count of words whose start offset is strictly less than `offset`. */
  const wordsBefore = (chapter: number, offset: number): number => {
    const offsets = starts[chapter];
    if (!offsets?.length || offset <= 0) return 0;
    let low = 0;
    let high = offsets.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if ((offsets[mid] ?? 0) < offset) low = mid + 1;
      else high = mid;
    }
    return low;
  };

  return {
    chapterTotals,
    wordsBefore,
    wordsBetween: (chapter, fromOffset, toOffset) =>
      Math.max(0, wordsBefore(chapter, toOffset) - wordsBefore(chapter, fromOffset)),
    remaining(chapter, offset) {
      const total = chapterTotals[chapter] ?? 0;
      const chapterWords = Math.max(0, total - wordsBefore(chapter, offset));
      const bookWords = chapterWords + (suffixTotals[chapter] ?? 0);
      return { chapterWords, bookWords };
    },
  };
}

/** Parses persisted reading samples from browser storage, discarding invalid or out-of-range entries. */
export function asPaceSamples(kept: unknown): PaceSample[] {
  if (!isRecord(kept) || !Array.isArray(kept.samples)) return [];
  const valid: PaceSample[] = [];
  for (const entry of kept.samples) {
    if (!isRecord(entry)) continue;
    const words = Number(entry.words);
    const ms = Number(entry.ms);
    if (!Number.isFinite(words) || !Number.isFinite(ms) || words < MIN_WORDS || ms < MIN_DWELL_MS) continue;
    const rate = (words * 60_000) / ms;
    if (rate < MIN_WPM || rate > MAX_WPM) continue;
    valid.push({ words, ms });
  }
  return valid.slice(-MAX_SAMPLES);
}

export function readPaceSamples(): PaceSample[] {
  return asPaceSamples(readRecord(PACE_STORAGE_KEY));
}

export function savePaceSamples(samples: readonly PaceSample[]): void {
  savePreference(PACE_STORAGE_KEY, JSON.stringify({ samples: samples.slice(-MAX_SAMPLES) }));
}

/**
 * Estimates reading speed in words per minute from valid samples.
 * Before any samples exist, returns 238 WPM (Brysbaert 2019). With 1-2 samples, blends gently
 * with the prior in minutes-per-word space. From 3 samples onward, uses a trimmed harmonic mean
 * of per-sample WPM so remaining time is unbiased and converges to <10% error within five pages
 * while rejecting occasional slow or fast outlier pages.
 */
export function estimateWpm(samples: readonly PaceSample[]): number {
  const rates: number[] = [];
  for (const { words, ms } of samples) {
    if (words < MIN_WORDS || ms < MIN_DWELL_MS) continue;
    const rate = (words * 60_000) / ms;
    if (rate >= MIN_WPM && rate <= MAX_WPM) rates.push(rate);
  }
  if (!rates.length) return DEFAULT_WPM;

  const sorted = [...rates].sort((a, b) => a - b);
  let estimated: number;
  if (sorted.length < 3) {
    // Gentle shrinkage toward the Brysbaert 2019 prior on the first 1-2 pages only.
    const priorWeight = 3 - sorted.length; // 2 for 1 sample, 1 for 2 samples
    const invSum = sorted.reduce((sum, r) => sum + 1 / r, 0) + priorWeight / DEFAULT_WPM;
    estimated = (sorted.length + priorWeight) / invSum;
  } else {
    // Drop the fastest and slowest extremes (15% per tail, at least 1 on each end) and take harmonic mean.
    const trim = Math.max(1, Math.floor(sorted.length * 0.15));
    const kept = sorted.slice(trim, sorted.length - trim);
    const invMean = kept.reduce((sum, r) => sum + 1 / r, 0) / kept.length;
    estimated = 1 / invMean;
  }
  return Math.min(MAX_WPM, Math.max(MIN_WPM, estimated));
}

/** Formats a positive duration in minutes: "< 1 min", "12 min", "1 h", "1 h 12 min". */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  if (minutes < 1) return t("readerDurationUnderMinute", "< 1 min");
  const rounded = Math.round(minutes);
  if (rounded < 60) return t("readerDurationMinutes", "{minutes} min", { minutes: rounded });
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  return mins
    ? t("readerDurationHoursMinutes", "{hours} h {minutes} min", { hours, minutes: mins })
    : t("readerDurationHours", "{hours} h", { hours });
}

/** Formats remaining time for the footer line, omitting redundant book time on the last or only chapter. */
export function formatRemaining(
  { chapterWords, bookWords, chapterMinutes, bookMinutes }: Pick<
    RemainingTime,
    "chapterWords" | "bookWords" | "chapterMinutes" | "bookMinutes"
  >,
  chaptersCount: number,
): FormattedTimeLeft {
  const chText = chapterWords > 0 ? formatDuration(chapterMinutes) : "";
  const chapter = chText ? t("readerTimeLeftChapter", "{duration} left in chapter", { duration: chText }) : "";
  if (chaptersCount <= 1 || bookWords <= chapterWords) {
    return { chapter, book: "", bookSpoken: "" };
  }
  const bkText = formatDuration(bookMinutes);
  return {
    chapter,
    book: bkText ? t("readerTimeInBook", "{duration} in book", { duration: bkText }) : "",
    bookSpoken: bkText ? t("readerTimeLeftBook", "{duration} left in book", { duration: bkText }) : "",
  };
}

export interface PaceOptions {
  /** Clock source in milliseconds (injectable for deterministic tests). */
  now?: () => number;
  /** Whether to load from and persist to browser storage (defaults to true). */
  persist?: boolean;
}

/** Tracks active reading time and learns this reader's speed across pages and sessions. */
export function createPaceTracker(texts: readonly string[], options: PaceOptions = {}): PaceTracker {
  const now = options.now ?? (() => Date.now());
  const persist = options.persist ?? true;
  const index = measureWords(texts);
  let history: PaceSample[] = persist ? readPaceSamples() : [];

  let activeMs = 0;
  let resumedAt: number | null = now();
  let anchor: { chapter: number; offset: number; activeMs: number } | null = null;

  const currentActiveMs = (): number =>
    resumedAt === null ? activeMs : activeMs + Math.max(0, now() - resumedAt);

  const pause = (): void => {
    if (resumedAt === null) return;
    activeMs += Math.max(0, now() - resumedAt);
    resumedAt = null;
  };

  const resume = (): void => {
    if (resumedAt !== null) return;
    resumedAt = now();
  };

  const setAnchor = (chapter: number, offset: number): void => {
    anchor = { chapter, offset, activeMs: currentActiveMs() };
  };

  const recordSample = (words: number, ms: number): boolean => {
    if (words < MIN_WORDS || words > MAX_STEP_WORDS || ms < MIN_DWELL_MS) return false;
    const rate = (words * 60_000) / ms;
    if (rate < MIN_WPM || rate > MAX_WPM) return false;
    history = [...history, { words, ms }].slice(-MAX_SAMPLES);
    if (persist) savePaceSamples(history);
    return true;
  };

  const advance = (chapter: number, offset: number, isPageTurn: boolean): boolean => {
    if (!anchor) {
      setAnchor(chapter, offset);
      return false;
    }
    if (chapter < anchor.chapter || chapter > anchor.chapter + 1) {
      setAnchor(chapter, offset);
      return false;
    }

    let deltaWords = 0;
    if (chapter === anchor.chapter) {
      if (offset <= anchor.offset) {
        if (offset < anchor.offset) setAnchor(chapter, offset);
        return false;
      }
      deltaWords = index.wordsBetween(chapter, anchor.offset, offset);
    } else {
      // Stepped directly onto the start of the next chapter after finishing the previous chapter.
      if (offset > 0) {
        setAnchor(chapter, offset);
        return false;
      }
      deltaWords = index.remaining(anchor.chapter, anchor.offset).chapterWords;
    }

    const elapsedMs = currentActiveMs() - anchor.activeMs;
    if (deltaWords > MAX_STEP_WORDS) {
      setAnchor(chapter, offset);
      return false;
    }

    if (isPageTurn) {
      // Always move the anchor on a page turn so flipped/skimmed pages never pollute the next page.
      setAnchor(chapter, offset);
      return recordSample(deltaWords, elapsedMs);
    }

    // Scrolling flow accumulates incremental scroll events until enough words have passed.
    if (deltaWords < MIN_WORDS) return false;
    setAnchor(chapter, offset);
    return recordSample(deltaWords, elapsedMs);
  };

  const remaining = (chapter: number, offset: number): RemainingTime => {
    const wpm = estimateWpm(history);
    const { chapterWords, bookWords } = index.remaining(chapter, offset);
    return {
      wpm,
      samples: history.length,
      chapterWords,
      bookWords,
      chapterMinutes: chapterWords / wpm,
      bookMinutes: bookWords / wpm,
    };
  };

  return {
    reset: setAnchor,
    advance,
    pause,
    resume,
    wpm: () => estimateWpm(history),
    samples: () => history,
    remaining,
    format: (chapter, offset) => formatRemaining(remaining(chapter, offset), texts.length),
  };
}
