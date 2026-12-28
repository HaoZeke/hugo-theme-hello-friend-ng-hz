// Browser verification for wave-2 reader features: column layout, paragraph spacing, focus ruler,
// distraction-free immersion, jump-back chip, and contents asset tabs.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addVoices,
  books,
  expectNoProblems,
  findPlace,
  isShown,
  openBook,
  openTab,
  selectWords,
  settle,
  turnToWords,
} from "./reader-page.ts";
import { skip } from "./site.ts";

test("column layout, paragraph spacing, and focus ruler work and hide on print", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t, 1280, 800);
  await openBook(tab, book.name);

  await tab.press("o");
  await tab.click('[data-reader-form] [name="columns"][value="one"]');
  await tab.press("Escape");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader]")?.dataset.columns),
    "one",
  );
  assert.equal(
    await tab.run(() => getComputedStyle(document.querySelector("[data-reader-text]")!).columnCount),
    "1",
  );

  await tab.press("o");
  await tab.click('[data-reader-form] [name="columns"][value="two"]');
  await tab.click('[data-reader-form] [name="paragraphs"][value="loose"]');
  await tab.press("Escape");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => getComputedStyle(document.querySelector("[data-reader-text]")!).columnCount),
    "2",
  );
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader]")?.dataset.paragraphs),
    "loose",
  );

  await tab.press("g");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader]")?.dataset.ruler),
    "on",
  );
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader-ruler]")?.hidden),
    false,
  );
  const topBefore = await tab.run(() =>
    document.querySelector<HTMLElement>("[data-reader-ruler]")?.style.getPropertyValue("--ruler-top"),
  );
  await tab.press("]");
  await tab.run(settle);
  const topAfter = await tab.run(() =>
    document.querySelector<HTMLElement>("[data-reader-ruler]")?.style.getPropertyValue("--ruler-top"),
  );
  assert.notEqual(topAfter, topBefore, "pressing ] nudges the focus ruler down");

  await tab.showAsPrinted(true);
  assert.equal(
    await tab.run(() => getComputedStyle(document.querySelector("[data-reader-ruler]")!).display),
    "none",
  );
  await tab.showAsPrinted(false);

  await tab.press("g");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader-ruler]")?.hidden),
    true,
  );
});

test("distraction-free immersion hides chrome without reflow, peeks on panel open, and exits on Escape", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t, 1280, 800);
  await openBook(tab, book.name);

  const colsBefore = await tab.run(() => getComputedStyle(document.querySelector("[data-reader-text]")!).columnCount);
  await tab.press("z");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader]")?.dataset.immersed),
    "on",
  );
  assert.equal(
    await tab.run(() => getComputedStyle(document.querySelector("[data-reader-bar]")!).pointerEvents),
    "none",
  );
  assert.equal(
    await tab.run(() => getComputedStyle(document.querySelector("[data-reader-text]")!).columnCount),
    colsBefore,
    "immersion does not reflow the columns",
  );

  // Opening a panel peeks chrome; first Escape closes the panel, second exits immersion.
  await tab.press("c");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader]")?.dataset.chromePeek),
    "on",
  );
  await tab.press("Escape");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("#reader-contents")?.hidden),
    true,
  );
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader]")?.dataset.immersed),
    "on",
  );

  await tab.press("Escape");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader]")?.dataset.immersed),
    "off",
  );

  // On a narrow phone, the bar toggle hides and the menu toggle takes over.
  await tab.resize(390, 844);
  await tab.run(settle);
  assert.equal(
    await tab.run(() => getComputedStyle(document.querySelector(".reader__immerse-bar")!).display),
    "none",
  );
});

test("jump-back chip returns to the exact prior page after a chapter jump and hides on print", async (t) => {
  if (!books.length) return skip(t, "book to read");
  const tab = await openTab(t, 1280, 800);
  let multiBook = "";
  for (const book of books) {
    await openBook(tab, book.name);
    const place = await tab.run(findPlace);
    if (place.chapters >= 2) {
      multiBook = book.name;
      break;
    }
  }
  if (!multiBook) return skip(t, "book with at least two chapters");

  const start = await tab.run(findPlace);
  if (start.pages > 1) {
    await tab.press("ArrowRight");
    await tab.run(settle);
  }
  const origin = await tab.run(findPlace);

  await tab.press("n");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader-jump-back]")?.hidden),
    false,
  );

  await tab.showAsPrinted(true);
  assert.equal(
    await tab.run(() => getComputedStyle(document.querySelector("[data-reader-jump-back]")!).display),
    "none",
  );
  await tab.showAsPrinted(false);

  await tab.click("[data-reader-jump-back-go]");
  await tab.run(settle);
  const back = await tab.run(findPlace);
  assert.equal(back.chapter, origin.chapter);
  assert.equal(back.page, origin.page);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader-jump-back]")?.hidden),
    true,
  );

  await tab.press("n");
  await tab.run(settle);
  await tab.click("[data-reader-jump-back-dismiss]");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader-jump-back]")?.hidden),
    true,
  );
});

test("contents asset tabs switch via keyboard and jump to figures, tables, code, or equations", async (t) => {
  if (!books.length) return skip(t, "book to read");
  const tab = await openTab(t, 1280, 800);
  let foundBook = false;
  for (const book of books) {
    await openBook(tab, book.name);
    const hasTabs = await tab.run(() => {
      const bar = document.querySelector<HTMLElement>("[data-reader-contents-tabs]");
      return Boolean(bar && !bar.hidden && bar.querySelectorAll('[role="tab"]').length > 1);
    });
    if (hasTabs) {
      foundBook = true;
      break;
    }
  }
  if (!foundBook) return skip(t, "book with figures, tables, code, or equations");

  await tab.press("c");
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector("#reader-contents-tab-toc")?.getAttribute("aria-selected")),
    "true",
  );

  await tab.run(() => document.querySelector<HTMLElement>("#reader-contents-tab-toc")?.focus());
  await tab.press("ArrowRight");
  await tab.run(settle);
  const activeTabId = await tab.run(() => document.activeElement?.id ?? "");
  assert.notEqual(activeTabId, "reader-contents-tab-toc");
  assert.equal(
    await tab.run((id: string) => document.getElementById(id)?.getAttribute("aria-selected"), activeTabId),
    "true",
  );

  const target = await tab.run(() => {
    const btn = document.querySelector<HTMLButtonElement>(
      '#reader-contents [role="tabpanel"]:not([hidden]) [data-reader-asset-target]',
    );
    if (!btn) return "";
    btn.click();
    return btn.dataset.readerAssetTarget ?? "";
  });
  assert.ok(target, "asset tab has at least one item");
  await tab.run(settle);
  assert.equal(
    await tab.run((id: string) => document.querySelector(`[data-reader-target="${id}"]`) !== null, target),
    true,
    "jumping from an asset tab loads the chapter containing the target element",
  );
});

test("notes search filters highlights and bookmarks and downloads shown Markdown", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t, 1280, 800);
  await openBook(tab, book.name);
  await turnToWords(tab);
  await selectWords(tab);
  await tab.click("[data-reader-highlight]");
  await tab.press("b");
  await tab.press("m");
  await tab.run(settle);

  assert.equal(await tab.run(isShown, "[data-reader-notes-search]"), true);
  assert.equal(await tab.run(isShown, "[data-reader-download-md]"), true);
  assert.equal(await tab.run(() => document.querySelectorAll("[data-reader-marks] .reader__mark").length), 2);

  await tab.click("[data-reader-marks] textarea");
  await tab.type("quantum-marker");
  await tab.click("[data-reader-notes-search]");
  await tab.type("quantum-marker");
  await tab.run(settle);

  assert.equal(await tab.run(() => document.querySelectorAll("[data-reader-marks] .reader__mark").length), 1);
  assert.equal(
    await tab.run(() => {
      const btn = document.querySelector<HTMLButtonElement>("[data-reader-download-md]");
      return btn?.textContent === btn?.dataset.labelShown;
    }),
    true,
  );

  const downloaded = await tab.run(() => {
    let filename = "";
    const original = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
      if (this.download) {
        filename = this.download;
        return;
      }
      original.call(this);
    };
    try {
      document.querySelector<HTMLButtonElement>("[data-reader-download-md]")?.click();
    } finally {
      HTMLAnchorElement.prototype.click = original;
    }
    return filename;
  });
  assert.match(downloaded, /-notes\.md$/);
});

test("shelf controls filter by annotation status, sort alphabetically, and display badges", async (t) => {
  if (books.length < 2) return skip(t, "at least two books");
  const [first] = books;
  if (!first) return skip(t, "book to read");
  const tab = await openTab(t, 1280, 800);
  await openBook(tab, first.name);
  await tab.press("b");
  await tab.run(settle);

  await tab.go("/read/");
  await tab.run(settle);
  assert.equal(await tab.run(isShown, "[data-reader-shelf-controls]"), true);
  assert.equal(
    await tab.run((name: string) => {
      const badges = document.querySelector<HTMLElement>(`[data-reader-book="${name}"] [data-reader-badges]`);
      return Boolean(badges && !badges.hidden && badges.querySelectorAll("li").length >= 1);
    }, first.name),
    true,
  );

  await tab.click('[data-reader-shelf-filter="annotated"]');
  await tab.run(settle);
  assert.deepEqual(
    await tab.run(() =>
      [...document.querySelectorAll<HTMLElement>("[data-reader-book]:not([hidden])")].map(
        ({ dataset }) => dataset.readerBook,
      ),
    ),
    [first.name],
  );

  await tab.click('[data-reader-shelf-filter="all"]');
  await tab.run(() => {
    const sort = document.querySelector<HTMLSelectElement>("[data-reader-shelf-sort]");
    if (!sort) throw new Error("missing shelf sort select");
    sort.value = "alpha";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await tab.run(settle);
  const { titles, lang } = await tab.run(() => ({
    lang: document.documentElement.lang || "en",
    titles: [...document.querySelectorAll<HTMLElement>("[data-reader-book]:not([hidden])")].map(
      ({ dataset }) => dataset.title ?? "",
    ),
  }));
  const expected = [...titles].sort((a, b) => a.localeCompare(b, lang, { sensitivity: "base" }));
  assert.deepEqual(titles, expected);
});

test("read aloud exposes sleep timer in voice bar on desktop and phone and updates Media Session", async (t) => {
  const [book] = books;
  if (!book) return skip(t, "book to read");
  const tab = await openTab(t, 1280, 800);
  await openBook(tab, book.name);
  await tab.run(addVoices);
  await tab.click("[data-reader-aloud]");
  await tab.until(isShown, "[data-reader-voice]");

  assert.equal(await tab.run(isShown, "[data-reader-sleep]"), true);
  await tab.run(() => {
    const sleep = document.querySelector<HTMLSelectElement>("[data-reader-sleep]");
    if (!sleep) throw new Error("missing sleep select");
    sleep.value = "chapter";
    sleep.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await tab.run(settle);

  const sessionState = await tab.run(() => {
    if (!("mediaSession" in navigator)) return null;
    return {
      playbackState: navigator.mediaSession.playbackState,
      title: navigator.mediaSession.metadata?.title ?? "",
      hasMetadataCtor: typeof MediaMetadata === "function",
    };
  });
  if (sessionState) {
    assert.equal(sessionState.playbackState, "playing");
    if (sessionState.hasMetadataCtor) assert.ok(sessionState.title.length > 0);
  }

  await tab.resize(390, 844);
  await tab.run(settle);
  assert.equal(
    await tab.run(() => {
      const box = document.querySelector("[data-reader-sleep]")?.getBoundingClientRect();
      return Boolean(box && box.width > 0 && box.left >= 0 && box.right <= innerWidth);
    }),
    true,
    "sleep timer stays within phone viewport",
  );
});

test("print whole book assembles title page, TOC, and chapters for print media and cleans up on afterprint", async (t) => {
  if (!books.length) return skip(t, "book to read");
  const tab = await openTab(t, 1280, 800);
  await tab.go("/read/");
  const shortest = await tab.run(() => {
    const all = [...document.querySelectorAll<HTMLElement>("[data-reader-book]")];
    all.sort((a, b) => Number(a.dataset.minutes || 9999) - Number(b.dataset.minutes || 9999));
    return all[0]?.dataset.readerBook ?? "";
  });
  await openBook(tab, shortest || books[0]!.name);
  const { chapters } = await tab.run(findPlace);

  await tab.run(() => {
    const win = window as unknown as { __printCalls?: number };
    win.__printCalls = 0;
    window.print = () => {
      win.__printCalls = (win.__printCalls ?? 0) + 1;
    };
  });

  await tab.click('[popovertarget="reader-menu"]');
  await tab.click("[data-reader-print-book]");
  await tab.until(() => (window as unknown as { __printCalls?: number }).__printCalls === 1);

  const assembled = await tab.run(() => {
    const root = document.querySelector<HTMLElement>("[data-reader-print-root]");
    return {
      printingAttr: document.querySelector<HTMLElement>("[data-reader]")?.dataset.printingBook ?? "",
      rootHidden: root?.hidden ?? true,
      hasTitle: Boolean(root?.querySelector(".reader-print__title")?.textContent?.trim()),
      tocLinks: root?.querySelectorAll(".reader-print__toc a").length ?? 0,
      chapters: root?.querySelectorAll(".reader-print__chapter").length ?? 0,
    };
  });
  assert.equal(assembled.printingAttr, "on");
  assert.equal(assembled.rootHidden, false);
  assert.equal(assembled.hasTitle, true);
  assert.ok(assembled.tocLinks >= 1);
  assert.equal(assembled.chapters, chapters);

  await tab.showAsPrinted(true);
  assert.equal(
    await tab.run(() => getComputedStyle(document.querySelector("[data-reader-print-root]")!).display),
    "block",
  );
  assert.equal(
    await tab.run(() => getComputedStyle(document.querySelector(".reader__body")!).display),
    "none",
  );
  await tab.showAsPrinted(false);

  await tab.run(() => window.dispatchEvent(new Event("afterprint")));
  await tab.run(settle);
  assert.equal(
    await tab.run(() => document.querySelector<HTMLElement>("[data-reader]")?.dataset.printingBook),
    undefined,
  );
  assert.equal(
    await tab.run(() => {
      const root = document.querySelector<HTMLElement>("[data-reader-print-root]");
      return Boolean(root?.hidden && root.childElementCount === 0);
    }),
    true,
  );
});

expectNoProblems();
