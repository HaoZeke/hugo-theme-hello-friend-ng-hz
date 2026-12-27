// Flashcards and FSRS-6 spaced-repetition review in the browser: creating cards from text and notes,
// cross-book review on the shelf by keyboard, .annotations transfer, and Anki TSV export.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  books,
  expectNoProblems,
  findChapter,
  isShown,
  openBook,
  openTab,
  selectWords,
  settle,
} from "./reader-page.ts";
import { skip } from "./site.ts";

const isDialogClosed = (): boolean => document.querySelector("dialog[open]") === null;

test("flashcards can be created from selected words and notes, reviewed across books by keyboard, transferred, and exported for Anki", async (t) => {
  const here = await openTab(t);
  const firstBook = await findChapter(here, ({ pages }) => pages > 2);
  if (!firstBook) return skip(t, "book with several pages");

  // 1. Select words and create a flashcard via the marker Card button.
  await here.press("ArrowRight");
  const words = await selectWords(here);
  await here.click("[data-reader-make-card]");
  await here.until(isShown, "#reader-card-dialog");
  assert.equal(
    await here.run(() => document.querySelector<HTMLTextAreaElement>("[data-reader-card-back]")?.value),
    words,
  );
  await here.click("[data-reader-card-front]");
  await here.type("Prompt for first card");
  await here.click("[data-reader-card-save]");
  await here.until(isDialogClosed);

  // 2. Create a second card from a bookmark note in the Notes panel.
  await here.press("a");
  await here.type("Bookmark question");
  await here.click("[data-reader-marks] .reader__mark-card");
  await here.until(isShown, "#reader-card-dialog");
  assert.equal(
    await here.run(() => document.querySelector<HTMLTextAreaElement>("[data-reader-card-front]")?.value),
    "Bookmark question",
  );
  // Front is already filled and back is empty, so focus starts in Back.
  await here.type("Bookmark answer");
  await here.click("[data-reader-card-save]");
  await here.until(isDialogClosed);
  await here.press("Escape");

  // 3. If the site has a second book, add a card there too to exercise cross-book shelf review.
  const secondBook = books.find((each) => each.name !== firstBook.name);
  if (secondBook) {
    await openBook(here, secondBook.name);
    await here.press("m");
    await here.click("[data-reader-cards-new]");
    await here.until(isShown, "#reader-card-dialog");
    await here.click("[data-reader-card-front]");
    await here.type("Second book question");
    await here.click("[data-reader-card-back]");
    await here.type("Second book answer");
    await here.click("[data-reader-card-save]");
    await here.until(isDialogClosed);
  }

  // 4. Open /read/ shelf and verify the cross-book flashcard banner and keyboard-only review.
  await here.go("/read/");
  await here.until(isShown, "[data-reader-cards-shelf]");
  const expectedTotal = secondBook ? 3 : 2;
  const shelfSummary = await here.run(
    () => document.querySelector("[data-reader-cards-shelf-summary]")?.textContent ?? "",
  );
  assert.ok(shelfSummary.includes(`${expectedTotal} due`), shelfSummary);

  // Export all cards for Anki from the shelf and validate TSV headers & rows.
  const ankiDownload = await here.download("[data-reader-cards-shelf-export]");
  assert.match(ankiDownload.name, /\.txt$/);
  const ankiText = await readFile(ankiDownload.path, "utf8");
  const ankiLines = ankiText.trimEnd().split("\n");
  assert.equal(ankiLines[0], "#separator:tab");
  assert.equal(ankiLines[1], "#html:false");
  assert.equal(ankiLines[2], "#columns:Front\tBack\tTags");
  assert.equal(ankiLines[3], "#tags column:3");
  assert.equal(ankiLines.length, 4 + expectedTotal);
  assert.ok(ankiText.includes("Prompt for first card\t"));
  assert.ok(ankiText.includes(`book::${firstBook.name}`));

  // Review every due card by keyboard (Enter on Show answer -> e edit -> Save -> Enter -> 4 Easy).
  await here.click("[data-reader-cards-shelf-review]");
  await here.until(isShown, "#reader-review-dialog");
  assert.equal(
    await here.run(() => document.querySelector("[data-reader-review-front]")?.textContent),
    "Prompt for first card",
  );
  // Edit mid-review with key 'e' and verify no stacked dialogs and clean return to review.
  await here.press("e");
  await here.until(isShown, "#reader-card-dialog");
  assert.equal(await here.run(isShown, "#reader-review-dialog"), false);
  await here.click("[data-reader-card-save]");
  await here.until(isShown, "#reader-review-dialog");
  assert.equal(await here.run(isShown, "#reader-card-dialog"), false);

  for (let count = 0; count < expectedTotal; count += 1) {
    await here.until(isShown, "[data-reader-review-show]");
    await here.press("Enter");
    await here.until(isShown, "[data-reader-review-answer]");
    await here.until(() =>
      (document.querySelector("[data-reader-review-status]")?.textContent ?? "").startsWith("Answer:"),
    );
    await here.press("4");
  }

  await here.until(isShown, "[data-reader-review-done]");
  assert.equal(
    await here.run(() => document.querySelector("[data-reader-review-done-title]")?.textContent),
    "Session complete.",
  );
  await here.press("Escape");
  await here.until(isDialogClosed);

  const caughtUp = await here.run(
    () => document.querySelector("[data-reader-cards-shelf-summary]")?.textContent ?? "",
  );
  assert.ok(caughtUp.includes("all caught up"), caughtUp);

  // 5. Export .annotations from firstBook and import into a fresh tab to confirm FSRS state transfers.
  await openBook(here, firstBook.name);
  await here.press("m");
  await here.click(".reader__transfer summary");
  const anno = await here.download("[data-reader-save]");

  const there = await openTab(t);
  await openBook(there, firstBook.name);
  await there.press("m");
  await there.click(".reader__transfer summary");
  await there.chooseFile("[data-reader-open]", anno.path);
  await there.until(() => Boolean(document.querySelector("[data-reader-filed]")?.textContent));
  const filedMessage = await there.run(() => document.querySelector("[data-reader-filed]")?.textContent ?? "");
  assert.ok(filedMessage.includes("2 flashcards added"), filedMessage);
  await there.run(settle);
  assert.equal(
    await there.run(() => document.querySelector("[data-reader-cards-count]")?.textContent),
    "2 cards · all caught up",
  );
});

expectNoProblems();
