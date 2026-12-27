// Flashcards for the reader: FSRS-6 scheduling, storage and merging, .annotations transfer,
// Anki TSV export, and the book/shelf editor and review dialogs.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { readAnnotations, writeAnnotations } from "../assets/js/lib/reader/annotations.ts";
import { loadBook, openOriginals } from "../assets/js/lib/reader/book.ts";
import { exportAnkiText, keepCards, openDeck } from "../assets/js/lib/reader/cards.ts";
import {
  CARD_STATE,
  createCard,
  formatInterval,
  previewCard,
  RATING,
  RATINGS,
  reviewCard,
} from "../assets/js/lib/reader/fsrs.ts";
import { keepMarks } from "../assets/js/lib/reader/marks.ts";
import { openSelectors } from "../assets/js/lib/reader/selectors.ts";
import { readText } from "../assets/js/lib/reader/text.ts";
import { textInZip } from "../assets/js/lib/zip.ts";
import { bookFiles, type TestChapter, zip } from "./test-support/epub.ts";
import { answerFetches } from "./test-support/network.ts";
import { click, expectElement, find, openPage, press, settle, textsOf, type, until } from "./test-support/page.ts";
import { linesOf, openReader, select, type Visit } from "./test-support/reader.ts";

const SITE = "https://example.com";
const DAY_MS = 86_400_000;
const { createObjectURL } = URL;

const CHAPTERS: TestChapter[] = [
  { post: `${SITE}/posts/heat/`, title: "Heat", body: `<p>${linesOf(20)}</p>` },
  { post: `${SITE}/posts/light/`, title: "Light", body: `<p>${linesOf(12)}</p>` },
];

/** Minimal RFC 4180 tab-separated parser to verify Anki export round-trips verbatim. */
function parseTsv(input: string): { headers: string[]; rows: string[][] } {
  const headers: string[] = [];
  let cursor = 0;
  while (cursor < input.length && input[cursor] === "#") {
    const end = input.indexOf("\n", cursor);
    if (end < 0) {
      headers.push(input.slice(cursor));
      cursor = input.length;
    } else {
      headers.push(input.slice(cursor, end));
      cursor = end + 1;
    }
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let atFieldStart = true;

  while (cursor < input.length) {
    const ch = input[cursor] as string;
    cursor += 1;
    if (quoted) {
      if (ch === '"') {
        if (input[cursor] === '"') {
          field += '"';
          cursor += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (atFieldStart && ch === '"') {
      quoted = true;
      atFieldStart = false;
      continue;
    }
    if (ch === "\t") {
      row.push(field);
      field = "";
      atFieldStart = true;
      continue;
    }
    if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      atFieldStart = true;
      continue;
    }
    field += ch;
    atFieldStart = false;
  }
  assert.equal(quoted, false, "unclosed quote in Anki TSV");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return { headers, rows };
}

test("FSRS-6 transitions New -> Learning -> Review -> Relearning with monotonic intervals", () => {
  const t0 = Date.UTC(2026, 11, 1, 9, 0, 0);
  const fresh = createCard(t0);
  assert.equal(fresh.state, CARD_STATE.New);
  assert.equal(fresh.reps, 0);
  assert.equal(fresh.lapses, 0);

  const first = previewCard(fresh, t0);
  assert.equal(first[RATING.Again].card.state, CARD_STATE.Learning);
  assert.equal(first[RATING.Hard].card.state, CARD_STATE.Learning);
  assert.equal(first[RATING.Good].card.state, CARD_STATE.Learning);
  assert.equal(first[RATING.Easy].card.state, CARD_STATE.Review);
  assert.ok(first[RATING.Again].intervalDays < first[RATING.Hard].intervalDays);
  assert.ok(first[RATING.Hard].intervalDays < first[RATING.Good].intervalDays);
  assert.ok(first[RATING.Good].intervalDays < first[RATING.Easy].intervalDays);
  assert.equal(formatInterval(first[RATING.Again].intervalDays), "1 min");
  assert.equal(formatInterval(first[RATING.Hard].intervalDays), "6 min");
  assert.equal(formatInterval(first[RATING.Good].intervalDays), "10 min");

  // Good on step 0 moves to learningStep 1; Good on step 1 graduates to Review.
  const step1 = reviewCard(fresh, RATING.Good, t0);
  assert.equal(step1.state, CARD_STATE.Learning);
  assert.equal(step1.learningStep, 1);
  assert.equal(step1.reps, 1);

  const t1 = step1.dueAt;
  const graduated = reviewCard(step1, RATING.Good, t1);
  assert.equal(graduated.state, CARD_STATE.Review);
  assert.equal(graduated.learningStep, 0);
  assert.ok(graduated.scheduledDays >= 1);
  assert.ok(graduated.stability > 0);
  assert.ok(graduated.difficulty >= 1 && graduated.difficulty <= 10);

  // Subsequent on-time Good reviews grow stability and intervals.
  const t2 = graduated.dueAt;
  const review2 = reviewCard(graduated, RATING.Good, t2);
  assert.equal(review2.state, CARD_STATE.Review);
  assert.ok(review2.scheduledDays > graduated.scheduledDays);
  assert.ok(review2.stability > graduated.stability);

  // Rating Again on a Review card enters Relearning and increments lapses.
  const t3 = review2.dueAt;
  const lapsed = reviewCard(review2, RATING.Again, t3);
  assert.equal(lapsed.state, CARD_STATE.Relearning);
  assert.equal(lapsed.lapses, 1);
  assert.equal(lapsed.scheduledDays, 0);
  assert.ok(lapsed.stability < review2.stability);

  // Rating Good out of Relearning returns to Review.
  const recovered = reviewCard(lapsed, RATING.Good, lapsed.dueAt);
  assert.equal(recovered.state, CARD_STATE.Review);
  assert.ok(recovered.scheduledDays >= 1);

  // Every preview keeps strictly non-decreasing due times across Again <= Hard <= Good <= Easy.
  for (const state of [fresh, step1, graduated, review2, lapsed, recovered]) {
    const view = previewCard(state, (state.lastReviewAt ?? t0) + 2 * DAY_MS);
    for (let index = 1; index < RATINGS.length; index += 1) {
      const prev = RATINGS[index - 1] as keyof typeof view;
      const cur = RATINGS[index] as keyof typeof view;
      assert.ok(view[cur].intervalDays >= view[prev].intervalDays);
    }
  }
});

test("formatInterval formats minutes, hours, days, months, and years", () => {
  assert.equal(formatInterval(0), "now");
  assert.equal(formatInterval(1 / 1440), "1 min");
  assert.equal(formatInterval(10 / 1440), "10 min");
  assert.equal(formatInterval(90 / 1440), "2 hours");
  assert.equal(formatInterval(1), "1 day");
  assert.equal(formatInterval(5), "5 days");
  assert.equal(formatInterval(30), "1 month");
  assert.equal(formatInterval(45), "1.5 months");
  assert.equal(formatInterval(365), "1 year");
  assert.equal(formatInterval(730), "2 years");
});

test("keepCards persists per book, syncs across tabs, tracks filing, and merges cleanly", (t) => {
  openPage(t, "");
  let changes = 0;
  const here = keepCards("physics", () => {
    changes += 1;
  });
  assert.equal(here.areKept(), true);
  assert.equal(here.areFiled(), true);

  const t0 = 1_766_700_000_000;
  const first = here.create({ front: "What rises?", back: "Warm air", chapter: "heat", quote: "Warm air rises." }, t0);
  assert.equal(changes, 1);
  assert.equal(here.areFiled(), false);
  assert.equal(here.due(t0).length, 1);

  // Another tab sees the persisted card and updates it; storage event syncs back.
  let otherChanges = 0;
  const there = keepCards("physics", () => {
    otherChanges += 1;
  });
  assert.equal(there.list().length, 1);
  there.create({ front: "What sinks?", back: "Cold air", chapter: "heat" }, t0 + 1000);
  assert.equal(otherChanges, 1);
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "hf-cards:physics" }));
  assert.equal(here.list().length, 2);

  // Smart merge keeps newer text AND more-progressed FSRS schedule independently.
  const reviewed = reviewCard(first.fsrs, RATING.Easy, t0 + 5000);
  const editedLocally = here.edit(first.id, { front: "What rises in convection?", back: "Warm air" }, t0 + 20_000);
  assert.ok(editedLocally);
  const remoteProgress = {
    ...first,
    front: "Old question",
    back: "Old answer",
    changed: t0 + 6000,
    fsrs: reviewed,
  };
  assert.deepEqual(here.merge([remoteProgress]), { added: 0, changed: 1 });
  const merged = here.list().find((card) => card.id === first.id);
  assert.equal(merged?.front, "What rises in convection?", "newer local text wins");
  assert.equal(merged?.fsrs.reps, 1, "more-progressed remote schedule wins");
  assert.equal(merged?.fsrs.state, CARD_STATE.Review);
  assert.deepEqual(here.merge([remoteProgress]), { added: 0, changed: 0 });

  here.setFiled();
  assert.equal(here.areFiled(), true);
  assert.equal(keepCards("physics", () => {}).areFiled(), true);
});

test("openDeck discovers books across storage, orders due cards before unseen New cards, and exports Anki TSV", (t) => {
  openPage(t, "");
  const deck = openDeck(
    [
      { name: "physics", title: "Physics" },
      { name: "music", title: "Music" },
    ],
    () => {},
  );
  const t0 = 1_766_700_000_000;
  const c1 = deck.create("physics", { front: "Line 1\nLine 2", back: "# Heading\twith \"quotes\" and \\(a < b\\) & more", chapter: "heat" }, t0);
  const c2 = deck.create("music", { front: "Fifth interval", back: "7 semitones", chapter: "harmony & scales" }, t0 + 100);
  const c3 = deck.create("hidden-book", { front: "Extra", back: "Stored key", chapter: "" }, t0 + 200);

  // Review c2 with Again so it becomes Learning (due in 1 min); at t0 + 2 min it should precede New cards.
  deck.review("music", c2.id, RATING.Again, t0 + 500);
  const dueOrder = deck.due(undefined, t0 + 120_000).map((card) => card.id);
  assert.equal(dueOrder[0], c2.id, "Learning card due now comes before unseen New cards");
  assert.deepEqual(dueOrder.slice(1), [c1.id, c3.id]);
  assert.deepEqual(
    deck.books().map((b) => b.name),
    ["physics", "music", "hidden-book"],
  );
  assert.equal(deck.titleOf("physics"), "Physics");
  assert.equal(deck.titleOf("hidden-book"), "hidden-book");

  // Verify Anki TSV export round-trips cleanly through a strict RFC 4180 parser.
  const tsv = exportAnkiText(deck.all());
  const { headers, rows } = parseTsv(tsv);
  assert.deepEqual(headers, [
    "#separator:tab",
    "#html:false",
    "#columns:Front\tBack\tTags",
    "#tags column:3",
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], [
    "Line 1\nLine 2",
    "# Heading\twith \"quotes\" and \\(a < b\\) & more",
    "reader book::physics chapter::heat",
  ]);
  assert.deepEqual(rows[1], ["Fifth interval", "7 semitones", "reader book::music chapter::harmony-scales"]);
  assert.deepEqual(rows[2], ["Extra", "Stored key", "reader book::hidden-book"]);
});

test("annotations JSON carries hf:cards when present and omits it when empty", async (t) => {
  openPage(t, "", `${SITE}/read/?book=physics`);
  answerFetches(t, () => new Response(zip(bookFiles("Physics", CHAPTERS))));
  const book = await loadBook(`${SITE}/epub/series-physics.epub`, "physics", new Set([SITE]));
  const texts = book.chapters.map(({ content }) => readText(content).text);
  const originals = await openOriginals(book);
  const selectors = openSelectors(originals, texts);
  const context = { book, name: "physics", texts, originals, selectors };
  const marks = keepMarks("physics", book.chapters.map((c) => c.name), texts, () => {});
  const cards = keepCards("physics", () => {});

  const withoutCards = JSON.parse(JSON.stringify(writeAnnotations(context, marks.list(), { chapter: 0, from: 0 })));
  assert.equal("hf:cards" in withoutCards, false);

  const created = cards.create({ front: "Front text", back: "Back text", chapter: "heat", quote: "0000 text" }, 1_766_700_000_000);
  cards.review(created.id, RATING.Good, 1_766_700_005_000);
  const withCards = JSON.parse(
    JSON.stringify(writeAnnotations(context, marks.list(), { chapter: 0, from: 0 }, undefined, cards.list())),
  );
  assert.equal(Array.isArray(withCards["hf:cards"]), true);
  assert.equal(withCards["hf:cards"].length, 1);

  const read = readAnnotations(context, withCards);
  assert.equal(read.cards.length, 1);
  assert.equal(read.cards[0]?.id, created.id);
  assert.equal(read.cards[0]?.front, "Front text");
  assert.equal(read.cards[0]?.back, "Back text");
  assert.equal(read.cards[0]?.fsrs.reps, 1);
  assert.equal(read.cards[0]?.fsrs.learningStep, 1);
});

async function openDevice(t: TestContext, visit: Visit = {}) {
  const downloads: { name: string; content: Blob }[] = [];
  const contents = new Map<string, Blob>();
  t.after(() => Object.assign(URL, { createObjectURL }));
  Object.assign(URL, {
    createObjectURL(content: Blob): string {
      const address = `blob:${SITE}/${contents.size}`;
      contents.set(address, content);
      return address;
    },
  });
  const reader = await openReader(t, CHAPTERS, visit);
  Object.assign(window.HTMLAnchorElement.prototype, {
    click(this: HTMLAnchorElement): void {
      downloads.push({ name: this.download, content: contents.get(this.href) ?? new Blob() });
    },
  });
  return { ...reader, downloads };
}

test("creating a card from selection, reviewing by keyboard, editing mid-review, and exporting", async (t) => {
  const { downloads } = await openDevice(t);
  const cardDialog = find<HTMLDialogElement>("#reader-card-dialog");
  const reviewDialog = find<HTMLDialogElement>("#reader-review-dialog");
  const frontField = find<HTMLTextAreaElement>("[data-reader-card-front]");
  const backField = find<HTMLTextAreaElement>("[data-reader-card-back]");

  // Select text and press f to create a card prefilled with the quote on the back.
  select(t, "0000 text");
  press(document.body, "f");
  assert.equal(cardDialog.open, true);
  assert.equal(frontField.value, "");
  assert.equal(backField.value, "0000 text");
  expectElement(document.activeElement, frontField);

  // Submitting without front shows an alert error and keeps the dialog open.
  click(find("[data-reader-card-save]"));
  assert.equal(cardDialog.open, true);
  assert.equal(find("[data-reader-card-error]").hidden, false);

  // Swap puts the quote on the front; enter back text and save via Ctrl+Enter.
  click(find("[data-reader-card-swap]"));
  assert.equal(frontField.value, "0000 text");
  assert.equal(backField.value, "");
  type(backField, "Zero line meaning");
  press(backField, "Enter", { ctrlKey: true });
  assert.equal(cardDialog.open, false);
  await settle();
  assert.equal(find("[data-reader-status]").textContent, "Flashcard saved");

  // Notes panel lists the new card and shows Review + Export controls.
  assert.equal(find("[data-reader-cards-count]").textContent, "1 card · 1 due");
  assert.equal(find("[data-reader-cards-review]").hidden, false);
  assert.equal(find("[data-reader-cards-export]").hidden, false);
  assert.deepEqual(textsOf("[data-reader-cards-list] .reader__card-item"), ["New · due now 0000 text"]);

  // Also create a card directly from a highlight in the Notes panel.
  press(document.body, "ArrowRight");
  select(t, "0002");
  press(document.body, "a");
  const noteField = find<HTMLTextAreaElement>("[data-reader-marks] textarea");
  type(noteField, "About two");
  click(find("[data-reader-marks] .reader__mark-card"));
  assert.equal(cardDialog.open, true);
  assert.equal(frontField.value, "About two");
  assert.equal(backField.value, "0002");
  click(find("[data-reader-card-save]"));
  assert.equal(cardDialog.open, false);
  assert.equal(find("[data-reader-cards-count]").textContent, "2 cards · 2 due");

  // Open review dialog with key v, reveal with Space, edit with e (no stacked modals), save, then rate with 4 (Easy).
  press(find("#reader-notes"), "Escape");
  press(document.body, "v");
  assert.equal(reviewDialog.open, true);
  assert.equal(find("[data-reader-review-front]").textContent, "0000 text");
  assert.equal(find("[data-reader-review-answer]").hidden, true);
  press(reviewDialog, "e");
  assert.equal(reviewDialog.open, false, "review dialog closes before editor opens");
  assert.equal(cardDialog.open, true);
  type(frontField, "Updated 0000 prompt");
  click(find("[data-reader-card-save]"));
  assert.equal(cardDialog.open, false);
  await until(() => reviewDialog.open);
  assert.equal(reviewDialog.open, true, "review dialog reopens after editing");
  assert.equal(find("[data-reader-review-front]").textContent, "Updated 0000 prompt");

  // Reveal with button click (or Space on non-button) and rate 4 (Easy) -> moves to second card.
  click(find("[data-reader-review-show]"));
  assert.equal(find("[data-reader-review-answer]").hidden, false);
  assert.equal(find("[data-reader-review-back]").textContent, "Zero line meaning");
  press(reviewDialog, "4");
  assert.equal(find("[data-reader-review-front]").textContent, "About two");
  assert.equal(find("[data-reader-review-answer]").hidden, true);

  // Rate second card 4 (Easy) -> session complete!
  click(find("[data-reader-review-show]"));
  press(reviewDialog, "4");
  assert.equal(find("[data-reader-review-card]").hidden, true);
  assert.equal(find("[data-reader-review-done]").hidden, false);
  assert.equal(find("[data-reader-review-done-title]").textContent, "Session complete.");

  // Export for Anki downloads a valid .txt file.
  click(find("[data-reader-review-export-done]"));
  const anki = downloads.at(-1);
  assert.equal(anki?.name, "Physics-flashcards.txt");
  const { headers, rows } = parseTsv(await (anki?.content ?? new Blob()).text());
  assert.equal(headers[0], "#separator:tab");
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.[0], "Updated 0000 prompt");

  // Save .annotations file and verify it carries hf:cards and imports onto a fresh device.
  click(find("[data-reader-review-done-close]"));
  assert.equal(reviewDialog.open, false);
  click(find("[data-reader-save]"));
  await until(() => find("[data-reader-filed]").textContent !== "");
  const annoBlob = downloads.at(-1)?.content ?? new Blob();
  const bytes = new Uint8Array(await annoBlob.arrayBuffer());
  const rawJson = await textInZip(bytes, "annotations.json", 200_000);
  assert.equal(JSON.parse(rawJson ?? "")["hf:cards"].length, 2);

  await openDevice(t);
  const fileInput = find<HTMLInputElement>("[data-reader-file]");
  fileInput.click = () => {};
  Object.defineProperty(fileInput, "files", { value: [new Blob([bytes])], configurable: true });
  fileInput.dispatchEvent(new Event("change"));
  await until(() => find("[data-reader-filed]").textContent !== "");
  assert.equal(find("[data-reader-filed]").textContent, "1 mark added, 2 flashcards added.");
  assert.equal(find("[data-reader-cards-count]").textContent, "2 cards · all caught up");
});

test("the /read/ shelf shows cross-book due counts and opens cross-book review", async (t) => {
  const now = Date.now();
  const seedPhysics = JSON.stringify({
    cards: [
      {
        id: "urn:uuid:card-1",
        book: "physics",
        chapter: "heat",
        front: "Physics Q",
        back: "Physics A",
        at: now - 10_000,
        fsrs: createCard(now - 10_000),
      },
    ],
    filed: 0,
  });
  const seedMusic = JSON.stringify({
    cards: [
      {
        id: "urn:uuid:card-2",
        book: "music",
        chapter: "harmony",
        front: "Music Q",
        back: "Music A",
        at: now - 5_000,
        fsrs: createCard(now - 5_000),
      },
    ],
    filed: 0,
  });
  await openDevice(t, {
    query: "",
    prepare: () => {
      localStorage.setItem("hf-cards:physics", seedPhysics);
      localStorage.setItem("hf-cards:music", seedMusic);
    },
  });

  const banner = find("[data-reader-cards-shelf]");
  assert.equal(banner.hidden, false);
  assert.equal(find("[data-reader-cards-shelf-summary]").textContent, "Flashcards: 2 cards across 2 books · 2 due");

  click(find("[data-reader-cards-shelf-review]"));
  const reviewDialog = find<HTMLDialogElement>("#reader-review-dialog");
  assert.equal(reviewDialog.open, true);
  assert.equal(find("[data-reader-review-front]").textContent, "Physics Q");
  click(find("[data-reader-review-show]"));
  press(reviewDialog, "4");
  assert.equal(find("[data-reader-review-front]").textContent, "Music Q");
  click(find("[data-reader-review-show]"));
  press(reviewDialog, "4");
  assert.equal(find("[data-reader-review-done]").hidden, false);
  assert.equal(find("[data-reader-cards-shelf-summary]").textContent, "Flashcards: 2 cards across 2 books · all caught up");
});
