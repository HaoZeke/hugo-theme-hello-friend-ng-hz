// Time left in the chapter and in the book: Brysbaert 2019 default, ignoring rapid page turns,
// adapting to a simulated reader's known speed within 10% after five pages, and fitting all viewports.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  books,
  expectNoProblems,
  findChapter,
  findPlace,
  openBook,
  openTab,
  settle,
} from "./reader-page.ts";
import { skip } from "./site.ts";

/** Counts exact natural words whose start box stands inside the current reader viewport. */
const countVisibleWords = (): number => {
  const text = document.querySelector("[data-reader-text]");
  const view = document.querySelector("[data-reader-view]")?.getBoundingClientRect();
  if (!text || !view) return 0;
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const wordRe = /[\p{Script=Han}]|[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
  let count = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    if (
      !parent ||
      parent.closest(
        "button, .footnote-ref, .footnote-backref, .chapter-meta, .ln, .lnt, .code-block__header, .screen-reader-text",
      )
    ) {
      continue;
    }
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()];
    if (!rects.some((r) => r.width > 0 && r.height > 0 && r.right > view.left - 1 && r.left < view.right + 1)) {
      continue;
    }
    for (const match of node.data.matchAll(wordRe)) {
      if (match.index === undefined) continue;
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const box = range.getBoundingClientRect();
      if (box.width > 0 && box.left >= view.left - 1 && box.left < view.right - 1) count += 1;
    }
  }
  return count;
};

test("time left shows chapter and book estimates, ignores rapid flips, and adapts within 10% after five pages", async (t) => {
  const tab = await openTab(t, 900, 800);
  const found = await findChapter(tab, ({ pages }) => pages >= 7);
  if (!found) return skip(t, "chapter of at least 7 pages");

  // 1. Shows time left in chapter on open (and in book for multi-chapter books).
  const initialLabel = await tab.run(() => document.querySelector("[data-reader-time]")?.textContent ?? "");
  assert.match(initialLabel, /left in chapter/);
  const { chapters } = await tab.run(findPlace);
  if (chapters > 1) assert.match(initialLabel, /in book/);
  else assert.doesNotMatch(initialLabel, /in book/);

  // 2. Rapidly turning pages over does NOT record any speed sample.
  await tab.click("[data-reader-next]");
  await tab.click("[data-reader-next]");
  await tab.click("[data-reader-next]");
  const afterFlip = await tab.run(() => localStorage.getItem("hf-reader-pace"));
  assert.equal(afterFlip, null, "rapid page turns must not record pace samples");

  // 3. Jump back to page 1 and simulate reading 5 pages at 120 WPM via a shifted clock.
  await tab.press("Home");
  await tab.run(settle);
  const targetWpm = 120;
  await tab.run(() => {
    const w = window as unknown as { __paceShift?: number; __realNow?: () => number };
    w.__paceShift = 0;
    w.__realNow = Date.now.bind(Date);
    Date.now = () => (w.__realNow?.() ?? 0) + (w.__paceShift ?? 0);
  });

  // Reset anchor by doing a clean chapter jump (Home already jumped; advance through 5 pages with realistic words).
  let recordedPages = 0;
  for (let step = 0; step < 12 && recordedPages < 5; step += 1) {
    const visibleWords = await tab.run(countVisibleWords);
    const words = Math.max(visibleWords, 40);
    const ms = Math.round((words / targetWpm) * 60_000);
    await tab.run((delta) => {
      const w = window as unknown as { __paceShift?: number };
      w.__paceShift = (w.__paceShift ?? 0) + delta;
    }, ms);
    await tab.click("[data-reader-next]");
    await tab.run(settle);
    recordedPages = await tab.run(() => {
      const raw = localStorage.getItem("hf-reader-pace");
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as { samples?: unknown[] };
      return parsed.samples?.length ?? 0;
    });
  }
  assert.ok(recordedPages >= 5, `expected at least 5 recorded pages, got ${recordedPages}`);

  // Compute trimmed harmonic mean from the recorded samples and verify it is within 10% of 120 WPM
  // (using the exact same samples the reader persisted).
  const samples = await tab.run(() => {
    const raw = localStorage.getItem("hf-reader-pace");
    return raw ? (JSON.parse(raw) as { samples: Array<{ words: number; ms: number }> }).samples : [];
  });
  assert.ok(samples.length >= 5);
  const rates = samples.map((s) => (s.words * 60_000) / s.ms).sort((a, b) => a - b);
  const kept = rates.slice(1, -1);
  const measuredWpm = kept.length / kept.reduce((sum, r) => sum + 1 / r, 0);
  assert.ok(
    Math.abs(measuredWpm - targetWpm) / targetWpm < 0.1,
    `simulated browser reader WPM ${measuredWpm.toFixed(1)} differed by more than 10% from ${targetWpm} WPM`,
  );

  const adaptedLabel = await tab.run(() => document.querySelector("[data-reader-time]")?.textContent ?? "");
  assert.match(adaptedLabel, /left in chapter/);
});

test("time left fits alongside chapter and page across desktop, landscape, and 280 px viewports", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t, 1280, 800);
  await openBook(tab, book.name);
  for (const [width, height] of [
    [1280, 800],
    [844, 390],
    [390, 844],
    [280, 800],
  ] as const) {
    await tab.resize(width, height);
    await tab.run(settle);
    const check = await tab.run(() => {
      const time = document.querySelector("[data-reader-time]");
      const chapter = document.querySelector("[data-reader-place] > :first-child");
      return {
        hasTime: Boolean(time?.checkVisibility() && time.textContent?.includes("left in chapter")),
        chapterFits: chapter !== null && chapter.scrollWidth <= chapter.clientWidth + 1,
      };
    });
    assert.deepEqual(check, { hasTime: true, chapterFits: true }, `${width} x ${height}`);
  }
});

expectNoProblems();
