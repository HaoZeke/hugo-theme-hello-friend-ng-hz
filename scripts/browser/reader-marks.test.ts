// What has a color in the text of a book: the words that the reader marks, with the file that takes his notes to
// another device, and those that a voice says.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Tab } from "./playwright.ts";
import {
  ENGINE,
  addVoices,
  books,
  expectNoProblems,
  findChapter,
  findPlace,
  findWords,
  focusBefore,
  hasFocus,
  isShown,
  keepLetter,
  openBook,
  openTab,
  scrollText,
  selectWords,
  settle,
  waitForBook,
} from "./reader-page.ts";
import { lookAtRings } from "./rings.ts";
import { skip } from "./site.ts";

/** Whether the buttons beside the selected words are whole in the window, and leave the words free. */
const areButtonsFree = (): boolean => {
  const buttons = document.querySelector("[data-reader-marker]")?.getBoundingClientRect();
  const words = getSelection()?.getRangeAt(0).getBoundingClientRect();
  if (!buttons || !words) return false;
  const isInWindow =
    buttons.left >= 0 && buttons.top >= 0 && buttons.right <= innerWidth && buttons.bottom <= innerHeight;
  return isInWindow && (buttons.top >= words.bottom || buttons.bottom <= words.top);
};

/** The highlighted words of a chapter that have this color, and whether the first of them are in view. */
const findHighlights = (name: string): { words: string[]; isInView: boolean } => {
  const ranges = [...(CSS.highlights.get(name) ?? [])] as Range[];
  return { words: ranges.map(String), isInView: window.isInView(ranges[0]) };
};

test("selected words can be highlighted, and have their color at the next visit", async (t) => {
  for (const isScrolled of [false, true]) {
    const tab = await openTab(t);
    const book = await findChapter(tab, ({ pages }) => pages > 3);
    if (!book) return skip(t, "chapter of several pages");
    if (isScrolled) await scrollText(tab);
    else await tab.press("ArrowRight");
    const words = await selectWords(tab);
    assert.equal(await tab.run(areButtonsFree), true);
    await tab.click("[data-reader-highlight]");
    const wanted = { words: [words], isInView: true };
    assert.deepEqual(await tab.run(findHighlights, "reader-mark"), wanted);
    assert.equal(await tab.run(() => document.querySelector("[data-reader-marker]")?.checkVisibility()), false);

    await openBook(tab, book.name);
    assert.deepEqual(await tab.run(findHighlights, "reader-mark"), wanted);
  }
});

/** One word in view, and the points of the window where it begins and ends. */
const findSingleWord = (): { word: string; from: { x: number; y: number }; to: { x: number; y: number } } => {
  const texts = document.createTreeWalker(
    document.querySelector("[data-reader-text] .chapter-body") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  const range = document.createRange();
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    if (!text.parentElement?.matches("p, li, dd")) continue;
    for (const { 0: word, index } of text.data.matchAll(/\b[A-Za-z]{5,}\b/g)) {
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      const [box, ...others] = range.getClientRects();
      if (!box || others.length || !window.isInView(range)) continue;
      const y = (box.top + box.bottom) / 2;
      return { word, from: { x: box.left + 1, y }, to: { x: box.right - 1, y } };
    }
  }
  throw new Error("No single word stands in view");
};

test("one selected word shows a Wiktionary link in the book language without asking the network first", async (t) => {
  const tab = await openTab(t);
  const book = await findChapter(tab, ({ pages }) => pages > 3);
  if (!book) return skip(t, "chapter of several pages");
  await tab.press("ArrowRight");

  const { word, from, to } = await tab.run(findSingleWord);
  await tab.drag(from, to);
  await tab.until(isShown, "[data-reader-marker]");
  assert.equal(await tab.run(areButtonsFree), true);

  const single = await tab.run(() => {
    const link = document.querySelector<HTMLAnchorElement>("[data-reader-lookup]");
    const articleLang = document.querySelector("[data-reader-text] article")?.getAttribute("lang") || document.documentElement.lang || "en";
    const externalHits = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => name.includes("wiktionary.org"));
    return {
      shown: link?.checkVisibility() ?? false,
      href: link?.getAttribute("href"),
      hreflang: link?.getAttribute("hreflang"),
      target: link?.getAttribute("target"),
      rel: link?.getAttribute("rel"),
      ariaLabel: link?.getAttribute("aria-label"),
      articleLang,
      externalHits,
    };
  });
  const expectedLang = single.articleLang.toLowerCase().split(/[-_]/)[0] || "en";
  assert.equal(single.shown, true);
  assert.equal(
    single.href,
    `https://${expectedLang}.wiktionary.org/w/index.php?search=${encodeURIComponent(word)}&go=Go`,
  );
  assert.equal(single.hreflang, expectedLang);
  assert.equal(single.target, "_blank");
  assert.equal(single.rel, "noopener noreferrer");
  assert.equal(single.ariaLabel, `Look up "${word}" in Wiktionary`);
  assert.deepEqual(single.externalHits, []);

  // Verify focus ring around the lookup link is whole when the single-word highlight is active.
  await tab.click("[data-reader-highlight]");
  await tab.drag(from, from);
  await tab.until(isShown, "[data-reader-marker]");
  assert.equal(await tab.run(isShown, "[data-reader-lookup]"), true);
  await tab.run(focusBefore, "[data-reader-marker] button");
  await tab.press("Tab");
  assert.equal(await tab.run(hasFocus), true, "The Tab key does not lead to the buttons beside a highlight");
  const rings = await tab.run(lookAtRings, "[data-reader-marker]", {
    frames: ENGINE === "webkit" ? 3 : 1,
    leavesParts: ENGINE === "firefox",
  });
  assert.ok(rings.count > 0);
  assert.deepEqual(rings.flaws, []);
  await tab.press("Escape");

  // Multiple selected words hide the lookup link.
  await selectWords(tab);
  const multi = await tab.run(() => {
    const link = document.querySelector<HTMLAnchorElement>("[data-reader-lookup]");
    return { shown: link?.checkVisibility() ?? false, href: link?.getAttribute("href") };
  });
  assert.equal(multi.shown, false);
  assert.equal(multi.href, null);
});

test("highlights in several colors can be recolored, renamed, filtered, and transferred", async (t) => {
  const here = await openTab(t);
  const book = await findChapter(here, ({ pages }) => pages > 3);
  if (!book) return skip(t, "chapter of several pages");
  await here.press("ArrowRight");
  const first = await selectWords(here);
  await here.click('[data-reader-color="yellow"]');
  assert.deepEqual(await here.run(findHighlights, "reader-mark-yellow"), { words: [first], isInView: true });

  // Clicking the highlighted words lets the reader recolor them to blue.
  const { from } = await here.run(findWords);
  await here.drag(from, from);
  await here.until(isShown, "[data-reader-marker]");
  await here.click('[data-reader-color="blue"]');
  assert.deepEqual((await here.run(findHighlights, "reader-mark-yellow")).words, []);
  assert.deepEqual(await here.run(findHighlights, "reader-mark-blue"), { words: [first], isInView: true });

  // A second highlight on the next page in pink via key 4.
  await here.press("ArrowRight");
  const second = await selectWords(here);
  await here.press("4");
  assert.deepEqual(await here.run(findHighlights, "reader-mark-pink"), { words: [second], isInView: true });

  // Rename blue to "Key idea", filter to blue, verify only the blue highlight is shown, then save.
  await here.press("m");
  await here.click(".reader__color-names summary");
  await here.click('[data-reader-color-name="blue"]');
  await here.type("Key idea");
  await here.run((value) => {
    const filter = document.querySelector<HTMLSelectElement>("[data-reader-filter]");
    if (!filter) return;
    filter.value = value;
    filter.dispatchEvent(new Event("change"));
  }, "blue");
  const shown = await here.run(() => ({
    places: [...document.querySelectorAll("[data-reader-marks] .reader__mark-place")].map((el) => el.textContent),
    copy: document.querySelector("[data-reader-copy]")?.textContent,
  }));
  assert.equal(shown.places.length, 1);
  assert.match(shown.places[0] ?? "", /^Highlight · Key idea · /);
  assert.equal(shown.copy, "Copy shown as Markdown");

  await here.click(".reader__transfer summary");
  const { path } = await here.download("[data-reader-save]");

  // Import into a fresh tab and confirm both colors and the custom name transferred.
  const there = await openTab(t);
  await openBook(there, book.name);
  assert.equal(await openNotesFile(there, path), "2 marks added.");
  const imported = await there.run(() => ({
    blueName: document.querySelector<HTMLInputElement>('[data-reader-color-name="blue"]')?.value,
    places: [...document.querySelectorAll("[data-reader-marks] .reader__mark-place")].map((el) => el.textContent),
  }));
  assert.equal(imported.blueName, "Key idea");
  assert.equal(imported.places.length, 2);
  assert.match(imported.places[0] ?? "", /^Highlight · Key idea · /);
  assert.match(imported.places[1] ?? "", /^Highlight · Pink · /);
  await there.click("[data-reader-marks] .reader__match");
  await there.run(settle);
  assert.deepEqual((await there.run(findHighlights, "reader-mark-blue")).words, [first]);
});

/** Captures what copy buttons pass to the clipboard without needing OS clipboard permissions. */
const catchCopies = (): void => {
  const copied: string[] = [];
  Object.assign(window, { __copied: copied });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string): Promise<void> => {
        copied.push(text);
      },
    },
  });
};

const readCopied = (): string[] => (window as unknown as { __copied?: string[] }).__copied ?? [];

test("selected words can be shared as a direct link or a quotation with source", async (t) => {
  const here = await openTab(t);
  const book = await findChapter(here, ({ pages }) => pages > 3);
  if (!book) return skip(t, "chapter of several pages");
  await here.run(catchCopies);
  await here.press("ArrowRight");
  const words = await selectWords(here);

  await here.click("[data-reader-copy-link]");
  await here.until(() => ((window as unknown as { __copied?: string[] }).__copied?.length ?? 0) >= 1);
  await here.click("[data-reader-copy-source]");
  await here.until(() => ((window as unknown as { __copied?: string[] }).__copied?.length ?? 0) >= 2);
  const [link = "", quoted = ""] = await here.run(readCopied);
  assert.match(link, /#quote=[A-Za-z0-9_-]+$/);
  assert.ok(quoted.includes(words), quoted);
  assert.ok(quoted.includes(book.title), quoted);
  assert.ok(quoted.includes(link), quoted);

  const parsed = new URL(link);
  const there = await openTab(t);
  await there.go(`${parsed.pathname}${parsed.search}${parsed.hash}`);
  await waitForBook(there);
  assert.deepEqual(await there.run(findHighlights, "reader-linked"), { words: [words], isInView: true });
});

test("all highlights and notes of a book can be shared in a link after #, viewed separately, and added", async (t) => {
  const here = await openTab(t);
  const book = await findChapter(here, ({ pages }) => pages > 3);
  if (!book) return skip(t, "chapter of several pages");
  await here.run(catchCopies);

  await here.press("ArrowRight");
  const first = await selectWords(here);
  await here.click('[data-reader-color="yellow"]');
  await here.press("ArrowRight");
  const second = await selectWords(here);
  await here.press("4");
  await here.press("a");
  await here.type("Shared bookmark note");
  await here.press("Escape");

  await here.press("m");
  await here.click(".reader__color-names summary");
  await here.click('[data-reader-color-name="yellow"]');
  await here.type("Evidence");
  await here.run(settle);
  await here.click("[data-reader-share]");
  await here.until(() => ((window as unknown as { __copied?: string[] }).__copied?.length ?? 0) >= 1);
  const [sharedUrl = ""] = await here.run(readCopied);
  assert.match(sharedUrl, /#notes=[A-Za-z0-9_-]+$/);

  const parsed = new URL(sharedUrl);
  const there = await openTab(t);
  await there.go(`${parsed.pathname}${parsed.search}${parsed.hash}`);
  await waitForBook(there);
  await there.until(isShown, "[data-reader-shared]");

  const beforeAdd = await there.run((name) => ({
    shared: document.querySelectorAll("[data-reader-shared-list] .reader__shared-mark").length,
    own: document.querySelectorAll("[data-reader-marks] .reader__mark").length,
    stored: localStorage.getItem(`hf-marks:${name}`),
    notes: [...document.querySelectorAll("[data-reader-shared-list] .reader__shared-note")].map((el) => el.textContent),
  }), book.name);
  assert.equal(beforeAdd.shared, 3);
  assert.equal(beforeAdd.own, 0);
  assert.equal(beforeAdd.stored, null);
  assert.deepEqual(beforeAdd.notes, ["Shared bookmark note"]);

  await there.click("[data-reader-shared-list] .reader__match");
  await there.run(settle);
  assert.equal((await there.run(findHighlights, "reader-shared")).words.includes(first), true);
  assert.equal((await there.run(findHighlights, "reader-shared")).isInView, true);

  await there.click("[data-reader-shared-list] .reader__shared-one");
  await there.run(settle);
  assert.equal(await there.run(() => document.querySelectorAll("[data-reader-marks] .reader__mark").length), 1);
  assert.equal(await there.run(() => document.querySelectorAll("[data-reader-shared-list] .reader__shared-mark").length), 2);
  assert.deepEqual((await there.run(findHighlights, "reader-mark-yellow")).words, [first]);

  await there.click("[data-reader-shared-add]");
  await there.until((selector) => !(document.querySelector(selector)?.checkVisibility() ?? false), "[data-reader-shared]");
  const afterAdd = await there.run(() => ({
    own: document.querySelectorAll("[data-reader-marks] .reader__mark").length,
    yellowName: document.querySelector<HTMLInputElement>('[data-reader-color-name="yellow"]')?.value,
    hash: location.hash,
  }));
  assert.equal(afterAdd.own, 3);
  assert.equal(afterAdd.yellowName, "Evidence");
  assert.equal(afterAdd.hash, "");
  assert.equal((await there.run(findHighlights, "reader-shared")).words.length, 0);
  assert.ok(second.length > 0);
});

test("the words stay in view while the reader writes about them, and the list leads back to them", async (t) => {
  for (const width of [1280, 390]) {
    const tab = await openTab(t, width);
    const book = await findChapter(tab, ({ chapter, chapters, pages }) => chapter < chapters && pages > 3);
    if (!book) return skip(t, "book with several chapters");
    await tab.press("ArrowRight");
    await tab.press("ArrowRight");
    const words = await selectWords(tab);
    await tab.press("a");
    await tab.type("I have read this.");
    await tab.run(settle);
    const wanted = { words: [words], isInView: true };
    assert.deepEqual(await tab.run(findHighlights, "reader-note"), wanted, `${width} px, beside or below the notes`);
    await tab.press("Escape");
    await tab.run(settle);
    assert.deepEqual(await tab.run(findHighlights, "reader-note"), wanted, `${width} px, without them`);
    assert.equal(await tab.run(() => document.querySelector("#reader-notes")?.checkVisibility()), false);

    await tab.press("n");
    assert.equal((await tab.run(findPlace)).chapter, book.chapter + 1);
    const next = await tab.run(() => document.querySelector("[data-reader-chapter]")?.textContent ?? "");
    await tab.press("m");
    const notes = await tab.run(() =>
      [...document.querySelectorAll<HTMLTextAreaElement>("[data-reader-marks] textarea")].map(({ value }) => value),
    );
    assert.deepEqual(notes, ["I have read this."]);
    await tab.click(".reader__mark .reader__match");
    await tab.run(settle);
    assert.deepEqual(await tab.run(findHighlights, "reader-note"), wanted, `${width} px, from the list`);
    await tab.back();
    await tab.until((title) => document.querySelector("[data-reader-chapter]")?.textContent === title, next);
  }
});

test("a bookmark belongs to its page, and leads back to it", async (t) => {
  const tab = await openTab(t);
  if (!(await findChapter(tab, ({ pages }) => pages > 3))) return skip(t, "chapter of several pages");
  const isBookmarked = (): boolean =>
    document.querySelector("[data-reader-bookmark]")?.getAttribute("aria-pressed") === "true";
  await tab.press("ArrowRight");
  const words = await tab.run(keepLetter);
  assert.equal(await tab.run(isBookmarked), false);
  await tab.press("b");
  assert.equal(await tab.run(isBookmarked), true);
  await tab.press("ArrowRight");
  assert.equal(await tab.run(isBookmarked), false);

  await tab.press("m");
  await tab.click(".reader__mark .reader__match");
  await tab.run(settle);
  assert.equal(await tab.run(() => window.isInView(window.letter)), true, `"${words}" beside the notes`);
  assert.equal(await tab.run(isBookmarked), true);
  await tab.press("m");
  await tab.run(settle);
  assert.equal(await tab.run(() => window.isInView(window.letter)), true, `"${words}" without them`);
  assert.equal(await tab.run(isBookmarked), true);
});

/** Opens the notes, and what takes them to another device. */
async function openTransfer(tab: Tab): Promise<void> {
  await tab.press("m");
  await tab.click(".reader__transfer summary");
}

/** Opens a file with notes, and waits until the page says what has come of it. */
async function openNotesFile(tab: Tab, path: string): Promise<string> {
  await openTransfer(tab);
  await tab.chooseFile("[data-reader-open]", path);
  await tab.until(() => Boolean(document.querySelector("[data-reader-filed]")?.textContent));
  return tab.run(() => document.querySelector("[data-reader-filed]")?.textContent ?? "");
}

/** Whether an element is in the part of the notes that can be seen. */
const isInNotes = (selector: string): boolean => {
  const box = document.querySelector(selector)?.getBoundingClientRect();
  const notes = document.querySelector("#reader-notes")?.getBoundingClientRect();
  return Boolean(box?.height && notes && box.top >= notes.top && box.bottom <= notes.bottom);
};

/** Whether these words begin in view, at one of the places where the chapter has them. */
const areInView = (words: string): boolean => {
  const texts = document.createTreeWalker(
    document.querySelector("[data-reader-text]") ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  const letter = document.createRange();
  while (texts.nextNode()) {
    const { data } = texts.currentNode as Text;
    for (let at = data.indexOf(words); at >= 0; at = data.indexOf(words, at + 1)) {
      letter.setStart(texts.currentNode, at);
      letter.setEnd(texts.currentNode, at + 1);
      if (window.isInView(letter)) return true;
    }
  }
  return false;
};

/** Whether the notes say that the browser can delete them. */
const isWarned = (wanted: boolean): boolean =>
  document.querySelector("[data-reader-passing]")?.checkVisibility() === wanted;

test("the notes and the place in a book go to another device in a file", async (t) => {
  const here = await openTab(t);
  const book = await findChapter(here, ({ pages }) => pages > 3);
  if (!book) return skip(t, "chapter of several pages");
  await here.press("ArrowRight");
  const words = await selectWords(here);
  await here.press("a");
  await here.type("I have read this.");
  await here.press("Escape");
  await here.press("ArrowRight");
  await here.press("b");
  const place = await here.run(keepLetter);
  await openTransfer(here);
  await here.until(isWarned, ENGINE === "webkit");
  const { name, path } = await here.download("[data-reader-save]");
  assert.match(name, /\.annotations$/);
  await here.until(isWarned, false);

  for (const [width, height] of [[1280, 800], [667, 375]] as const) {
    const there = await openTab(t, width, height);
    await openBook(there, book.name);
    assert.equal(await openNotesFile(there, path), "2 marks added.");
    await there.until(isInNotes, "[data-reader-there]");
    const notes = await there.run(() =>
      [...document.querySelectorAll<HTMLTextAreaElement>("[data-reader-marks] textarea")].map(({ value }) => value),
    );
    assert.deepEqual(notes, ["I have read this.", ""]);
    assert.equal(await there.run(isWarned, false), true, "all of them are in this file");
    await there.click("[data-reader-there]");
    await there.run(settle);
    assert.equal((await there.run(findPlace)).chapter, book.chapter);
    assert.equal(await there.run(areInView, place), true, `"${place}" at ${width} px`);
    assert.deepEqual((await there.run(findHighlights, "reader-note")).words, [words]);
    assert.deepEqual(there.questions, []);
  }

  const other = books.find((each) => each.name !== book.name);
  if (!other) return;
  const elsewhere = await openTab(t);
  await openBook(elsewhere, other.name);
  assert.match(await openNotesFile(elsewhere, path), /^2 marks added\./);
  assert.equal(elsewhere.questions.length, 1);
  assert.ok(elsewhere.questions[0]?.includes(book.title), elsewhere.questions[0]);
});

/**
 * Lets a voice say everything from the page in view to the end of the book, as fast as the page can
 * follow. Returns how many sentences that are, and which of them began or ended out of view.
 */
const sayAll = async (): Promise<{ count: number; hidden: string[] }> => {
  const spoken: SpeechSynthesisUtterance[] = [];
  SpeechSynthesis.prototype.speak = (utterance) => void spoken.push(utterance);
  document.querySelector<HTMLElement>("[data-reader-aloud]")?.click();
  const view = document.querySelector("[data-reader-view]");
  const placeOfView = (): string => `${view?.scrollLeft} ${window.scrollY}`;
  const isShown = (name: string): boolean => {
    const [part] = [...(CSS.highlights.get(name) ?? [])] as Range[];
    return window.isInView(part);
  };
  /**
   * Waits until the browser is about to draw the page. What a frame calls runs before that: formulas can
   * have moved the text then, and the reader puts it back when the page has its new size.
   */
  const drawn = (): Promise<void> =>
    new Promise((resolve) => {
      const sizes = new ResizeObserver(() => {
        sizes.disconnect();
        resolve();
      });
      sizes.observe(document.body);
    });

  const hidden: string[] = [];
  let place = placeOfView();
  const finish = async (utterance: SpeechSynthesisUtterance): Promise<void> => {
    const { text } = utterance;
    const say = (type: string, more: Partial<SpeechSynthesisEventInit> = {}): void =>
      void utterance.dispatchEvent(new SpeechSynthesisEvent(type, { utterance, ...more }));
    say("start");
    if (!isShown("reader-spoken")) hidden.push(`the start of "${text}"`);
    const lastWord = text.search(/\S+$/);
    say("boundary", { name: "word", charIndex: lastWord, charLength: text.length - lastWord });
    if (place !== placeOfView()) {
      place = placeOfView();
      // The browser tells the page that it has moved with the next frame.
      for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
      await drawn();
    }
    if (!isShown("reader-spoken-word")) hidden.push(`the end of "${text}"`);
    say("end");
  };
  let count = 0;
  for (let next = spoken.shift(); next; next = spoken.shift()) {
    count += 1;
    await finish(next);
  }
  return { count, hidden };
};

if (!books.length) {
  test("a voice reads every book to its end, and the page shows what it says", (t) => skip(t, "book to read"));
} else {
  for (const { name, title } of books) {
    test(`a voice reads "${title}" to its end, and the page shows what it says`, async (t) => {
      const listen = async (width: number, flow: "pages" | "scroll"): Promise<string[]> => {
        const tab = await openTab(t, width);
        await tab.go("/read/");
        await tab.run((choices) => localStorage.setItem("hf-reader", choices), JSON.stringify({ flow }));
        await openBook(tab, name);
        await tab.run(addVoices);
        const { count, hidden } = await tab.run(sayAll);
        const { chapter, chapters } = await tab.run(findPlace);
        if (chapter !== chapters || count <= chapters) {
          hidden.push(`the end is chapter ${chapter} after ${count} sentences`);
        }
        t.diagnostic(`${width} px, ${flow}, ${title}: ${count} sentences`);
        return hidden.map((words) => `${width} px, ${flow}, ${title}: ${words}`);
      };
      const findings = await Promise.all([listen(1280, "pages"), listen(390, "pages"), listen(390, "scroll")]);
      assert.deepEqual(findings.flat(), []);
    });
  }
}

test("on a phone, the menu opens the controls of the voice, and the sentence stays in view above them", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t, 390, 844);
  await openBook(tab, book.name);
  await tab.run(addVoices);
  await tab.press("ArrowRight");
  await tab.click('[popovertarget="reader-menu"]');
  await tab.click("#reader-menu [data-reader-aloud]");
  assert.equal(await tab.run(() => document.activeElement?.matches("[data-reader-play]")), true);
  await tab.run(settle);
  assert.equal((await tab.run(findHighlights, "reader-spoken")).isInView, true);
  await tab.click("[data-reader-stop]");
  assert.equal(await tab.run(() => document.querySelector("[data-reader-voice]")?.checkVisibility()), false);
  assert.deepEqual((await tab.run(findHighlights, "reader-spoken")).words, []);
});

expectNoProblems();
