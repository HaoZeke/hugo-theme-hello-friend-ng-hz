// The browser must reach the intended place even when speech is slow. Only the native runner checks what it heard.
import assert from "node:assert/strict";

export const names = [
  "Choose a book", "Open the first chapter", "Read a heading", "Turn a page", "Reading options",
  "More menu", "Place a bookmark", "Notes list", "Write a note", "Search the book", "Search results",
  "Next chapter", "Footnote number", "Read a footnote", "Return from the footnote",
];

export async function readExample(page, origin, check, navigate, heading, open = () => page.keyboard.press("Enter")) {
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const el = (selector) => page.locator(selector).first();
  const press = (key) => page.keyboard.press(key);
  const visible = (selector) => el(selector).waitFor({ state: "visible" });
  const closed = (selector) => el(selector).waitFor({ state: "hidden" });
  const book = '[data-reader-book="hugo-101"] .reader-book__open';
  const opened = '[data-reader][data-state="open"]';
  const said = "[data-reader-status]";
  const place = ".reader__place-page";
  const text = (selector) => el(selector).innerText();
  const chosen = (selector) => el(selector).evaluate((n) => n === document.activeElement || n.contains(document.activeElement));
  const number = "[data-reader-text] article .footnote-popover__btn";
  const order = [];
  const hear = async (name, expected, act) => {
    assert.equal(names[order.length], name);
    order.push(name);
    await check(name, expected, act);
  };
  await page.goto(origin + "/read/");
  await visible(book);
  await navigate();
  await hear("Choose a book", /hugo (?:101|one (?:oh|hundred and) one)\b/i, () => el(book).focus());
  assert.ok(await chosen(book));
  await hear("Open the first chapter", /migrate to hugo from jekyll/i, async () => {
    await open();
    await visible(opened);
    assert.equal(await text("[data-reader-chapter]"), "Migrate to Hugo from Jekyll");
  });
  await navigate();
  await hear("Read a heading", /move static content to static/i, async () => {
    const target = el("[data-reader-text] article h2");
    assert.match(await target.innerText(), /move static content to static/i);
    await heading(target, /move static content to static/i);
  });
  await hear("Turn a page", /page (?:2|two) of\b/i, async () => {
    await press("Home");
    await page.locator(place).filter({ hasText: /^Page 1 of/ }).waitFor();
    await press("ArrowRight");
    await page.locator(place).filter({ hasText: /^Page 2 of/ }).waitFor();
    await page.locator(said).filter({ hasText: /Page 2 of/ }).waitFor({ state: "attached" });
  });
  const chapterUrl = page.url();
  const returnToPage = async (panel) => {
    await press("Escape");
    await closed(panel);
    assert.match(await text(place), /^Page 2 of/);
    assert.equal(page.url(), chapterUrl);
  };
  await hear("Reading options", /reading options/i, async () => {
    await press("o");
    await visible("#reader-options");
    assert.ok(await chosen("#reader-options"));
  });
  await returnToPage("#reader-options");
  const more = '[popovertarget="reader-menu"]';
  await el(more).focus();
  await hear("More menu", /\bmore\b.*\b(dialog|menu)\b|\b(dialog|menu)\b.*\bmore\b/i, async () => {
    await press("Enter");
    await visible("#reader-menu");
    assert.ok(await chosen("#reader-menu"));
  });
  await returnToPage("#reader-menu");
  await hear("Place a bookmark", /bookmark set/i, async () => {
    await press("b");
    await page.locator('[data-reader-bookmark][aria-pressed="true"]').waitFor();
  });
  await hear("Notes list", /\bnotes\b/i, async () => {
    await press("m");
    await visible("#reader-notes");
    await visible("[data-reader-marks] li");
    assert.ok(await chosen("#reader-notes"));
  });
  await returnToPage("#reader-notes");
  await hear("Write a note", /\bnote\b/i, async () => {
    await press("a");
    await visible("#reader-notes textarea");
    assert.ok(await chosen("#reader-notes textarea"));
  });
  await page.keyboard.insertText("Keep the site layout");
  await returnToPage("#reader-notes");
  await hear("Search the book", /search this book/i, async () => {
    await press("/");
    await visible("[data-reader-query]");
    assert.ok(await chosen("[data-reader-query]"));
  });
  await hear("Search results", /\b(?:138|one hundred (?:and )?thirty[ -]eight) matches\b/i, async () => {
    await page.keyboard.insertText("Hugo");
    await visible("#reader-search li");
    await page.locator("[data-reader-count]").filter({ hasText: /\d/ }).waitFor();
    assert.equal(await text("[data-reader-count]"), "138 matches");
  });
  await returnToPage("#reader-search");
  const title = await el(".reader__next a").textContent();
  assert.ok(title);
  const next = new RegExp(title.replace(/[^a-zA-Z ]/g, " ").trim().split(/\s+/).join(".*"), "i");
  await hear("Next chapter", next, async () => {
    await press("n");
    await page.locator("[data-reader-chapter]").filter({ hasText: title }).waitFor();
    assert.equal(await text("[data-reader-chapter]"), title);
    assert.match(await text(place), /^Page 1 of/);
  });
  await page.goto(origin + "/read/?book=getting-started");
  await visible(opened);
  await navigate();
  await hear("Footnote number", /footnote (?:1|one)\b/i, () => el(number).focus());
  await hear("Read a footnote", /every interactive enhancement/i, async () => {
    await press("Enter");
    await visible(".footnote-popover:popover-open");
    assert.match(await text(".footnote-popover:popover-open"), /every interactive enhancement/i);
  });
  await hear("Return from the footnote", /footnote (?:1|one)\b/i, async () => {
    await press("Escape");
    await closed(".footnote-popover:popover-open");
    assert.ok(await chosen(number));
  });
  assert.deepEqual(order, names);
}
