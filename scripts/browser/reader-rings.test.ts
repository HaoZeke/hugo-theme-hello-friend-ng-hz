// The ring around what has the focus. It shows a reader with a keyboard where that is, so it has to be whole in every
// part of the reader, in a wide, a narrow and a low window.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ENGINE,
  NUMBER,
  addVoices,
  chooseValue,
  expectNoProblems,
  findChapter,
  findCommonWord,
  findWords,
  focusBefore,
  focusButton,
  hasFocus,
  isShown,
  isThere,
  openFolds,
  openTab,
  selectWords,
  settle,
  turnToWords,
} from "./reader-page.ts";
import { type Look, lookAtRings } from "./rings.ts";
import { skip } from "./site.ts";

/** How the browser scrolls to what has the focus. Safari does it a little later. */
const LOOK: Look = { frames: ENGINE === "webkit" ? 3 : 1, leavesParts: ENGINE === "firefox" };
/** A text has many controls, and the reader brings the page of each one into view. */
const IN_TEXT: Look = { most: 12, frames: 5 };

/** A wide window, a phone, a phone on its side, and a window of 1280 x 1024 in which a reader zooms in to 400 %. */
const WINDOWS = [[1280, 800], [390, 844], [844, 390], [320, 256]] as const;

const isClosed = (): boolean => document.querySelector("dialog[open]") === null;
/** How far down the pages and the window are. */
const findDepths = (): number[] => [document.querySelector("[data-reader-view]")?.scrollTop ?? 0, scrollY];

for (const [width, height] of WINDOWS) {
  test(`the ring of the focus is whole everywhere in a window of ${width} x ${height}`, async (t) => {
    const tab = await openTab(t, width, height);
    await tab.reduceMotion(); // Lists scroll at once then.
    const broken: string[] = [];
    const look = async (state: string, parts: string, how: Look = {}): Promise<void> => {
      await tab.run(settle);
      const { count, flaws } = await tab.run(lookAtRings, parts, { ...LOOK, ...how });
      assert.ok(count, `${state}: nothing got the focus`);
      broken.push(...flaws.map((flaw) => `${state}: ${flaw}`));
    };
    /** Uses the keyboard for a button. After a click, there is no ring. */
    const pressOn = async (button: string): Promise<void> => {
      await tab.run(focusButton, button);
      assert.equal(await tab.run(hasFocus), true, button);
      await tab.press("Enter");
    };

    await tab.go("/read/");
    await look("shelf", "body");

    const hasNumber = async ({ pages }: { pages: number }): Promise<boolean> =>
      pages > 3 && (await tab.run(isThere, NUMBER));
    const book = await findChapter(tab, hasNumber);
    if (!book) return skip(t, "chapter with a footnote");
    await look("bar and foot", ".reader__bar, .reader__foot");
    await look("pages", "[data-reader-text]", IN_TEXT);
    assert.deepEqual(await tab.run(findDepths), [0, 0], "The pages have moved down");

    await pressOn(NUMBER);
    await look("footnote", ".footnote-popover:popover-open");
    await tab.press("Escape");

    await tab.press("c");
    await look("contents", "#reader-contents, .reader__bar");
    await tab.press("Escape");

    // In Safari, words are not selected any more when something else gets the focus. A highlight stays.
    await turnToWords(tab);
    await selectWords(tab);
    await tab.click("[data-reader-highlight]");
    const { from } = await tab.run(findWords);
    await tab.drag(from, from);
    await tab.until(isShown, "[data-reader-marker]");
    await tab.run(focusBefore, "[data-reader-marker] button");
    await tab.press("Tab");
    assert.equal(await tab.run(hasFocus), true, "The Tab key does not lead to the buttons beside a highlight");
    await look("buttons beside a highlight", "[data-reader-marker]");
    await tab.press("Escape");

    const word = await tab.run(findCommonWord);
    await tab.press("/");
    await tab.type(word);
    await tab.until(isThere, ".reader__match");
    await look("search", "#reader-search, .reader__bar");
    await tab.press("/");
    await tab.press("Enter");
    if (!(await tab.run(isShown, "#reader-search"))) await tab.press("/"); // It has made way for the match.
    await tab.until(isThere, ".reader__match[aria-current]");
    await look("search with a match", "#reader-search");
    await tab.press("Escape");

    // Create a flashcard, then check the editor, review states, and notes panel with flashcards populated.
    await tab.press("f");
    await tab.until(isShown, "#reader-card-dialog");
    await look("flashcard editor", "#reader-card-dialog");
    await tab.click("[data-reader-card-front]");
    await tab.type("Ring check prompt");
    await tab.click("[data-reader-card-back]");
    await tab.type("Ring check answer");
    await tab.click("[data-reader-card-save]");
    await tab.until(isClosed);

    await tab.press("v");
    await tab.until(isShown, "#reader-review-dialog");
    await look("flashcard review front", "#reader-review-dialog");
    await pressOn("[data-reader-review-show]");
    await tab.until(isShown, "[data-reader-review-answer]");
    await look("flashcard review answer", "#reader-review-dialog");
    await tab.press("4");
    await tab.until(isShown, "[data-reader-review-done]");
    await look("flashcard review done", "#reader-review-dialog");
    await tab.press("Escape");
    await tab.until(isClosed);

    // Two bookmarks, in two chapters if there is a next one.
    await tab.press("b");
    await tab.press("n");
    await tab.run(settle);
    await tab.press("ArrowRight");
    await tab.press("b");
    await tab.press("m");
    await tab.run(openFolds);
    await look("notes", "#reader-notes, .reader__bar");
    await tab.press("Escape");

    await tab.press("o");
    await look("options", "#reader-options");
    await tab.press("Escape");

    await pressOn('[popovertarget="reader-menu"]');
    await look("menu", "#reader-menu");
    if (await tab.run(isThere, "[data-reader-cite]")) {
      await pressOn("[data-reader-cite-open]");
      await tab.until(isShown, "#reader-cite .cite-this-page__copy");
      await look("citation", "#reader-cite");
    }
    await tab.press("Escape");

    await tab.until(isClosed); // An open dialog keeps the keys for itself.
    await tab.press("?");
    await tab.until(isThere, "dialog[open]");
    await look("list of keys", "dialog[open]");
    await tab.press("Escape");
    await tab.until(isClosed);

    await tab.run(addVoices);
    await tab.press("r");
    await tab.until(isShown, "[data-reader-voice]");
    await look("voice", ".reader__foot");
    await pressOn("[data-reader-stop]");

    await tab.run(chooseValue, "flow", "scroll");
    await look("text that scrolls", "[data-reader-text]", IN_TEXT);

    await tab.go("/read/");
    await tab.click("[data-reader-shelf-query]");
    await tab.type(word);
    await tab.until(isThere, ".reader-shelf__match");
    await tab.until(
      () => document.querySelector<HTMLElement>("[data-reader-shelf-search]")?.dataset.searchState === "done",
    );
    await tab.press("Tab");
    await look("shelf with search results", "[data-reader-shelf-search]");

    await tab.block(["*.epub"]);
    await tab.go(`/read/?book=${encodeURIComponent(book.name)}`);
    await tab.until(isShown, ".reader__failure");
    await look("book that has not come", "[data-reader]");

    assert.deepEqual(broken, []);
  });
}

expectNoProblems();
