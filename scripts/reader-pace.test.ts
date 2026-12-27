// Reading speed estimation and time left in the chapter and in the book.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  asPaceSamples,
  countWords,
  createPaceTracker,
  DEFAULT_WPM,
  estimateWpm,
  formatDuration,
  formatRemaining,
  measureWords,
  PACE_STORAGE_KEY,
} from "../assets/js/lib/reader/pace.ts";
import { openPage } from "./test-support/page.ts";

/** Builds a synthetic chapter of `words` natural words and returns both text and page start offsets. */
function makeChapter(pages: readonly number[]): { text: string; offsets: number[] } {
  const parts: string[] = [];
  const offsets: number[] = [];
  let cursor = 0;
  let n = 0;
  for (const pageWords of pages) {
    offsets.push(cursor);
    const words: string[] = [];
    for (let i = 0; i < pageWords; i += 1) {
      n += 1;
      words.push(`word${n}`);
    }
    const chunk = `${words.join(" ")}.\n`;
    parts.push(chunk);
    cursor += chunk.length;
  }
  return { text: parts.join(""), offsets };
}

test("word counting handles natural prose, hyphenated tokens, Han characters, and pictures", () => {
  assert.equal(countWords(""), 0);
  assert.equal(countWords("   \n\t — () "), 0);
  assert.equal(countWords("Hello, world! Don't drop FSRS-6 or \uFFFC pictures."), 7);
  assert.equal(countWords("日本語テスト 123"), 5); // 3 Han chars + 1 Katakana token + 1 number
});

test("word index reports words before, words between, and remaining chapter/book words", () => {
  const ch1 = makeChapter([100, 150, 200]); // 450 words
  const ch2 = makeChapter([300, 300]); // 600 words
  const index = measureWords([ch1.text, ch2.text]);

  assert.deepEqual(index.chapterTotals, [450, 600]);
  assert.equal(index.wordsBefore(0, 0), 0);
  assert.equal(index.wordsBefore(0, ch1.offsets[1] ?? 0), 100);
  assert.equal(index.wordsBefore(0, ch1.offsets[2] ?? 0), 250);
  assert.equal(index.wordsBetween(0, ch1.offsets[0] ?? 0, ch1.offsets[1] ?? 0), 100);
  assert.equal(index.wordsBetween(0, ch1.offsets[1] ?? 0, ch1.offsets[2] ?? 0), 150);

  assert.deepEqual(index.remaining(0, 0), { chapterWords: 450, bookWords: 1050 });
  assert.deepEqual(index.remaining(0, ch1.offsets[2] ?? 0), { chapterWords: 200, bookWords: 800 });
  assert.deepEqual(index.remaining(1, ch2.offsets[1] ?? 0), { chapterWords: 300, bookWords: 300 });
});

test("before any reading samples, speed defaults to 238 WPM (Brysbaert 2019)", () => {
  const ch1 = makeChapter([238, 238, 238]); // 714 words -> 3 min at 238 WPM
  const ch2 = makeChapter([476]); // 476 words -> 2 min at 238 WPM
  let clock = 1_000_000;
  const tracker = createPaceTracker([ch1.text, ch2.text], { now: () => clock, persist: false });

  assert.equal(DEFAULT_WPM, 238);
  assert.equal(tracker.wpm(), 238);
  assert.equal(tracker.samples().length, 0);

  const rem = tracker.remaining(0, 0);
  assert.equal(rem.wpm, 238);
  assert.equal(Math.round(rem.chapterMinutes), 3);
  assert.equal(Math.round(rem.bookMinutes), 5);
  assert.deepEqual(tracker.format(0, 0), {
    chapter: "3 min left in chapter",
    book: "5 min in book",
    bookSpoken: "5 min left in book",
  });
});

test("simulated readers across 80 to 650 WPM converge below 10% error after five pages", () => {
  const pageSizes = [210, 260, 190, 280, 240, 300, 250, 220, 270, 230];
  const ch1 = makeChapter(pageSizes);
  const ch2 = makeChapter([400, 400, 400]);

  // Deterministic +/- 12% page-to-page variation around true speed, plus exact speed (0% jitter).
  const jitters = [1.0, 0.91, 1.11, 0.94, 1.07];

  for (const trueWpm of [80, 120, 150, 200, 238, 350, 500, 650]) {
    for (const withJitter of [false, true]) {
      let clock = 500_000;
      const tracker = createPaceTracker([ch1.text, ch2.text], { now: () => clock, persist: false });
      tracker.reset(0, ch1.offsets[0] ?? 0);

      for (let page = 0; page < 5; page += 1) {
        const words = pageSizes[page] ?? 0;
        const factor = withJitter ? (jitters[page] ?? 1) : 1;
        const pageWpm = trueWpm * factor;
        const ms = (words / pageWpm) * 60_000;
        clock += ms;
        const recorded = tracker.advance(0, ch1.offsets[page + 1] ?? 0, true);
        assert.equal(recorded, true, `page ${page + 1} at ${trueWpm} WPM should be recorded`);
      }

      const rem = tracker.remaining(0, ch1.offsets[5] ?? 0);
      const expectedChapterMinutes = rem.chapterWords / trueWpm;
      const expectedBookMinutes = rem.bookWords / trueWpm;
      const wpmRelError = Math.abs(rem.wpm - trueWpm) / trueWpm;
      const chRelError = Math.abs(rem.chapterMinutes - expectedChapterMinutes) / expectedChapterMinutes;
      const bkRelError = Math.abs(rem.bookMinutes - expectedBookMinutes) / expectedBookMinutes;

      assert.ok(
        wpmRelError < 0.1,
        `trueWpm=${trueWpm} jitter=${withJitter}: wpm=${rem.wpm.toFixed(1)} error=${(wpmRelError * 100).toFixed(2)}%`,
      );
      assert.ok(chRelError < 0.1, `chapter time error ${(chRelError * 100).toFixed(2)}% >= 10%`);
      assert.ok(bkRelError < 0.1, `book time error ${(bkRelError * 100).toFixed(2)}% >= 10%`);
    }
  }
});

test("pages that are only turned over (rapid flipping) do not count", () => {
  const pageSizes = [220, 220, 220, 220, 220, 220, 220, 220];
  const ch = makeChapter(pageSizes);
  let clock = 10_000;
  const tracker = createPaceTracker([ch.text], { now: () => clock, persist: false });
  tracker.reset(0, ch.offsets[0] ?? 0);

  // Flip through 6 pages rapidly (0.4s, 0.8s, 1.5s, 3s -> 4400 WPM, 10s -> 1320 WPM, 15s -> 880 WPM).
  const flipDelays = [400, 800, 1500, 3000, 10_000, 15_000];
  for (let i = 0; i < flipDelays.length; i += 1) {
    clock += flipDelays[i] ?? 0;
    const recorded = tracker.advance(0, ch.offsets[i + 1] ?? 0, true);
    assert.equal(recorded, false, `flip ${i + 1} (${flipDelays[i]}ms) must not count`);
  }
  assert.equal(tracker.samples().length, 0);
  assert.equal(tracker.wpm(), DEFAULT_WPM);

  // Now read 5 real pages at 160 WPM; then flip 2 more pages rapidly and verify speed stays at 160 WPM.
  const longCh = makeChapter(Array.from({ length: 10 }, () => 240));
  const t2 = createPaceTracker([longCh.text], { now: () => clock, persist: false });
  t2.reset(0, longCh.offsets[0] ?? 0);
  for (let i = 0; i < 5; i += 1) {
    clock += (240 / 160) * 60_000; // 90s per 240-word page = 160 WPM
    assert.equal(t2.advance(0, longCh.offsets[i + 1] ?? 0, true), true);
  }
  const learned = t2.wpm();
  assert.ok(Math.abs(learned - 160) < 0.01);

  for (let i = 5; i < 8; i += 1) {
    clock += 600;
    assert.equal(t2.advance(0, longCh.offsets[i + 1] ?? 0, true), false);
  }
  assert.equal(t2.wpm(), learned);
});

test("idle time, hidden tabs, backwards turns, and outlier pages are handled cleanly", () => {
  const ch1 = makeChapter([200, 200, 200, 200, 200, 200, 200]);
  const ch2 = makeChapter([200, 200]);
  let clock = 100_000;
  const tracker = createPaceTracker([ch1.text, ch2.text], { now: () => clock, persist: false });
  tracker.reset(0, ch1.offsets[0] ?? 0);

  // Idle for 20 minutes on page 1 (< 50 WPM) -> ignored.
  clock += 20 * 60_000;
  assert.equal(tracker.advance(0, ch1.offsets[1] ?? 0, true), false);
  assert.equal(tracker.samples().length, 0);

  // Backwards page turn -> resets anchor without recording.
  clock += 60_000;
  assert.equal(tracker.advance(0, ch1.offsets[0] ?? 0, true), false);
  assert.equal(tracker.samples().length, 0);

  // Hidden tab for 10 minutes in the middle of reading page 1 at 200 WPM (30s before + 30s after).
  clock += 30_000;
  tracker.pause();
  clock += 10 * 60_000;
  tracker.resume();
  clock += 30_000;
  assert.equal(tracker.advance(0, ch1.offsets[1] ?? 0, true), true);
  assert.equal(tracker.samples()[0]?.ms, 60_000);

  // Read 4 more pages at 200 WPM, with one slow outlier page at 90 WPM; trimmed harmonic mean stays < 10% error.
  const speeds = [200, 90, 200, 200];
  for (let i = 0; i < speeds.length; i += 1) {
    const speed = speeds[i] ?? 200;
    clock += (200 / speed) * 60_000;
    assert.equal(tracker.advance(0, ch1.offsets[i + 2] ?? 0, true), true);
  }
  assert.ok(Math.abs(tracker.wpm() - 200) / 200 < 0.05);

  // Stepping from the last page of chapter 1 to offset 0 of chapter 2 counts the last page.
  tracker.reset(0, ch1.offsets[6] ?? 0);
  clock += (200 / 200) * 60_000;
  assert.equal(tracker.advance(1, 0, true), true);
});

test("scrolling flow accumulates small increments until enough words pass", () => {
  const ch = makeChapter([10, 10, 10, 10, 10, 10, 10, 10, 10, 10]); // 10-word increments
  let clock = 0;
  const tracker = createPaceTracker([ch.text], { now: () => clock, persist: false });
  tracker.reset(0, ch.offsets[0] ?? 0);

  // 10 words in 3s (200 WPM): below MIN_WORDS (25), keep accumulating.
  clock += 3000;
  assert.equal(tracker.advance(0, ch.offsets[1] ?? 0, false), false);
  // 20 words in 6s: still below 25.
  clock += 3000;
  assert.equal(tracker.advance(0, ch.offsets[2] ?? 0, false), false);
  // 30 words in 9s = 200 WPM: reaches >= 25 words and records!
  clock += 3000;
  assert.equal(tracker.advance(0, ch.offsets[3] ?? 0, false), true);
  assert.equal(tracker.samples().length, 1);
  assert.equal(tracker.samples()[0]?.words, 30);
  assert.equal(tracker.samples()[0]?.ms, 9000);
});

test("pace samples persist in browser storage and ignore corrupt entries", (t) => {
  openPage(t, "<!doctype html><html><body></body></html>");
  const ch = makeChapter([250, 250, 250, 250, 250, 250]);
  let clock = 0;
  const first = createPaceTracker([ch.text], { now: () => clock, persist: true });
  first.reset(0, ch.offsets[0] ?? 0);
  for (let i = 0; i < 5; i += 1) {
    clock += (250 / 300) * 60_000; // 300 WPM
    first.advance(0, ch.offsets[i + 1] ?? 0, true);
  }
  assert.ok(localStorage.getItem(PACE_STORAGE_KEY));

  // New tracker in another book or session loads the learned 300 WPM immediately.
  const second = createPaceTracker([ch.text], { now: () => clock, persist: true });
  assert.ok(Math.abs(second.wpm() - 300) < 0.01);

  // Corrupt or implausible samples are ignored.
  assert.deepEqual(
    asPaceSamples({
      samples: [
        { words: 5, ms: 5000 }, // too few words
        { words: 200, ms: 500 }, // too fast
        { words: 200, ms: 900_000 }, // too slow (< 50 WPM)
        { words: "bad", ms: 10_000 },
        { words: 200, ms: 60_000 }, // valid 200 WPM
      ],
    }),
    [{ words: 200, ms: 60_000 }],
  );
  assert.equal(estimateWpm([]), DEFAULT_WPM);
});

test("duration and footer formatting omit redundant book time on the last or only chapter", () => {
  assert.equal(formatDuration(0), "");
  assert.equal(formatDuration(0.4), "< 1 min");
  assert.equal(formatDuration(1), "1 min");
  assert.equal(formatDuration(14.6), "15 min");
  assert.equal(formatDuration(60), "1 h");
  assert.equal(formatDuration(72.2), "1 h 12 min");

  assert.deepEqual(
    formatRemaining({ chapterWords: 200, bookWords: 200, chapterMinutes: 2, bookMinutes: 2 }, 1),
    { chapter: "2 min left in chapter", book: "", bookSpoken: "" },
  );
  assert.deepEqual(
    formatRemaining({ chapterWords: 200, bookWords: 200, chapterMinutes: 2, bookMinutes: 2 }, 4),
    { chapter: "2 min left in chapter", book: "", bookSpoken: "" },
  );
  assert.deepEqual(
    formatRemaining({ chapterWords: 400, bookWords: 16000, chapterMinutes: 2, bookMinutes: 80 }, 4),
    { chapter: "2 min left in chapter", book: "1 h 20 min in book", bookSpoken: "1 h 20 min left in book" },
  );
});
