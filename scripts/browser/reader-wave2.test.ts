// Browser verification for wave-2 reader features: column layout, paragraph spacing, focus ruler,
// distraction-free immersion, jump-back chip, and contents asset tabs.

import assert from "node:assert/strict";
import { test } from "node:test";
import { books, expectNoProblems, findPlace, openBook, openTab, settle } from "./reader-page.ts";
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

expectNoProblems();
