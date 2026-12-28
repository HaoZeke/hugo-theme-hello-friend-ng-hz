// Three independent browser profiles use the same first-party endpoint and the actual shelf and book scripts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { chromium, firefox, webkit, type Page } from "playwright";
import decodeQR from "qr/decode.js";
import { readingData } from "../../services/reader-sync/server.ts";
import { readerStore } from "../test-support/reader-db.ts";
import { openSite } from "../browser/site.ts";

const engine = process.env.ENGINE || "chromium";
const type = { chromium, firefox, webkit }[engine];
assert.ok(type, "Use chromium, firefox or webkit");
assert.ok(!/^https?:/.test(process.env.SITE || ""), "Pairing tests only run on the local example site");
const path = "/api/reading";
const note = "The three silver vessels";
const question = "Which vessel is hot?";
const answer = "The one on the left.";

// Poll in the test process. The book's CSP excludes string evaluation in the browser.
async function until(ready: () => Promise<boolean>, description: string): Promise<void> {
  const until = Date.now() + 15_000;
  while (!(await ready())) {
    assert.ok(Date.now() < until, description);
    await pause(25);
  }
}

const state = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
const open = async (page: Page) => {
  await page.locator("[data-pair] summary").click();
  await page.locator("[data-pair][open]").waitFor();
};
const updated = async (page: Page, name = "ok") => {
  await until(() => page.evaluate((key) => {
    const status = document.querySelector<HTMLElement>("[data-pair-status]")!;
    return !!status.dataset[key] && status.textContent === status.dataset[key] && !document.querySelector("[data-pair] button:disabled");
  }, name), "Expected sync status " + name);
};
const poll = async (page: Page, name = "ok") => {
  await page.locator("[data-pair-now]").click();
  await updated(page, name);
};

test("scan, combine, read offline and disconnect in " + engine, async (t) => {
  const { db, binding } = readerStore();
  t.after(() => db.close());
  const observed: string[] = [];
  const methods: string[] = [];
  const results: number[] = [];
  const problems: string[] = [];
  const site = await openSite({
    path,
    async send(request) {
      methods.push(request.method);
      observed.push(request.url, JSON.stringify(Object.fromEntries(request.headers)), await request.clone().text());
      if (request.headers.has("referer") || request.headers.has("cookie")) problems.push("reading request disclosed its page");
      const response = await readingData(request, binding);
      results.push(response.status);
      return response;
    },
  });
  t.after(() => site.close());
  const browser = await type.launch(engine === "chromium" && process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  t.after(() => browser.close());
  const shelf = site.origin + "/read/";
  const device = async (width: number) => {
    const context = await browser.newContext({ viewport: { width, height: 820 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("request", (request) => {
      observed.push(request.url(), JSON.stringify(request.headers()));
    });
    return page;
  };
  const desk = await device(1200);
  const phone = await device(320);
  const tablet = await device(750);
  await desk.goto(shelf);
  await open(desk);
  assert.equal(await state(desk, "hf-reader-pair"), null);
  const book = await desk.locator("[data-reader-book]").first().getAttribute("data-reader-book");
  assert.ok(book);
  const title = await desk.locator("[data-reader-book]").first().getAttribute("data-title");
  assert.ok(title);
  const marks = "hf-marks:" + book;
  const cards = "hf-cards:" + book;
  const place = "hf-book:" + book;
  const read = shelf + "?book=" + encodeURIComponent(book);
  await desk.goto(read);
  await desk.locator('[data-reader][data-state="open"]').waitFor();
  await desk.keyboard.press("a");
  await desk.keyboard.insertText(note);
  await desk.keyboard.press("Escape");
  await desk.keyboard.press("m");
  await desk.locator("[data-reader-cards-new]").click();
  await desk.locator("[data-reader-card-front]").fill(question);
  await desk.locator("[data-reader-card-back]").fill(answer);
  await desk.locator("[data-reader-card-save]").click();
  await desk.locator("[data-reader-card-dialog]").waitFor({ state: "hidden" });
  await desk.keyboard.press("Escape");
  await desk.keyboard.press("ArrowRight");
  await until(async () => !!(await state(desk, place)), "Keep the current page");
  assert.ok((await state(desk, cards))?.includes(question));
  assert.ok((await state(desk, marks))?.includes(note));
  await desk.goto(shelf);
  await open(desk);
  assert.deepEqual([...methods], []);
  await desk.locator("[data-pair-start]").click();
  await updated(desk);
  assert.deepEqual([...methods], ["POST"]);
  await desk.locator("[data-pair-reveal]").click();
  const link = await desk.locator("[data-pair-link]").inputValue();
  const code = await desk.locator("[data-pair-code]").inputValue();
  assert.ok(/^[\w-]{43}$/.test(code) && link === shelf + "#device=" + code);
  const pixels = await desk.locator("[data-pair-qr]").evaluate((node: HTMLCanvasElement) => {
    const { width, height } = node;
    return { width, height, data: Array.from(node.getContext("2d")!.getImageData(0, 0, width, height).data) };
  });
  assert.ok(decodeQR({ ...pixels, data: Uint8Array.from(pixels.data) }) === link, "The image encodes the full private link");
  await desk.locator("[data-pair] summary").click();
  assert.ok(!(await desk.locator("[data-pair-code]").inputValue()));
  await open(desk);
  await phone.goto(link);
  assert.ok(phone.url() === shelf, "Remove the fragment before mounting the bookshelf");
  assert.ok((await phone.locator("[data-pair-input]").inputValue()) === code);
  assert.equal(await state(phone, "hf-reader-pair"), null);
  assert.deepEqual([...methods], ["POST"]);
  await phone.locator("[data-pair-join]").click();
  await updated(phone);
  await phone.locator("[data-reader-cards-shelf]").waitFor();
  await phone.locator("[data-reader-progress]").first().waitFor();
  assert.equal(await state(phone, place), await state(desk, place));
  assert.ok((await state(phone, marks))?.includes(note));
  assert.ok((await state(phone, cards))?.includes(answer));
  await phone.locator("[data-pair-reveal]").click();
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "Fit a 320 px screen");
  await tablet.goto(shelf);
  await open(tablet);
  await tablet.locator("[data-pair-input]").fill(code);
  await tablet.locator("[data-pair-join]").click();
  await updated(tablet);

  // Disconnect the actual HTTP server. Changes to different parts of the same mark must survive.
  site.close();
  const edited = "The first vessel has a narrow neck.";
  await desk.evaluate(({ key, edited }) => {
    const record = JSON.parse(localStorage.getItem(key)!);
    Object.assign(record.marks[0], { note: edited, changed: Date.now() });
    localStorage.setItem(key, JSON.stringify(record));
    window.dispatchEvent(new Event("hf-reading-change"));
  }, { key: marks, edited });
  await phone.evaluate((key) => {
    const record = JSON.parse(localStorage.getItem(key)!);
    Object.assign(record.marks[0], { color: "green", changed: Date.now() });
    localStorage.setItem(key, JSON.stringify(record));
    window.dispatchEvent(new Event("hf-reading-change"));
  }, marks);
  await Promise.all([updated(phone, "offline"), updated(desk, "offline")]);
  await site.reopen();
  await Promise.all([poll(desk), poll(phone)]);
  await Promise.all([poll(desk), poll(phone), poll(tablet)]);
  for (const page of [desk, phone, tablet]) {
    const mark = JSON.parse((await state(page, marks))!).marks[0];
    assert.equal(mark.color, "green");
    assert.equal(mark.note, edited);
    assert.ok((await state(page, cards))?.includes(question));
  }
  const row = db.prepare("SELECT * FROM reading").get()!;
  const storage = JSON.stringify(row) + Buffer.from(row.content as Uint8Array).toString("utf8");
  for (const value of [code, note, question, answer, edited, book, title, "hf-book:", "hf-marks:", "chapter"]) {
    assert.ok(!storage.includes(value), "The database only holds encrypted reading data");
  }
  assert.ok(observed.every((value) => !value.includes(code) && !value.includes(note) && !value.includes(edited)));
  assert.ok(methods.includes("GET") && methods.includes("PUT"));

  await tablet.locator("[data-pair-leave]").click();
  await updated(tablet, "left");
  assert.equal(await state(tablet, "hf-reader-pair"), null);
  assert.equal(await state(tablet, "hf-reader-journal"), null);
  assert.ok((await state(tablet, marks))?.includes(edited));
  assert.ok(!methods.includes("DELETE"));
  await desk.locator("[data-pair-forget]").click();
  await desk.locator("[data-pair-cancel]").click();
  assert.ok(!methods.includes("DELETE"));
  await desk.locator("[data-pair-forget]").click();
  await desk.locator("[data-pair-remove]").click();
  await updated(desk, "removed");
  assert.equal(methods.filter((m) => m === "DELETE").length, 1);
  assert.equal(db.prepare("SELECT * FROM reading").get(), undefined);
  await poll(phone, "gone");
  assert.equal(results.at(-1), 404);
  assert.ok((await state(phone, marks))?.includes(edited));
  assert.ok((await state(desk, marks))?.includes(edited));
  assert.deepEqual(problems, []);
});


test("leaving an idle page keeps the place reached in another tab", async (t) => {
  const site = await openSite();
  t.after(() => site.close());
  const browser = await type.launch(engine === "chromium" && process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 850, height: 620 } });
  const idle = await context.newPage();
  const active = await context.newPage();
  const shelf = site.origin + "/read/";
  const read = shelf + "?book=hugo-101";
  const key = "hf-book:hugo-101";
  const here = async (page: Page) => {
    const value = JSON.parse((await state(page, key))!);
    return [value.chapter, value.offset].join("/");
  };
  await idle.goto(read);
  await idle.locator('[data-reader][data-state="open"]').waitFor();
  await until(async () => !!(await state(idle, key)), "The book has a saved place");
  await idle.evaluate((key) => {
    window.addEventListener("storage", (event) => {
      if (event.key === key) document.body.dataset.received = event.newValue ?? "";
    });
  }, key);
  await active.goto(read);
  await active.locator('[data-reader][data-state="open"]').waitFor();
  const start = await here(idle);
  await active.keyboard.press("ArrowRight");
  await until(async () => (await here(active)) !== start, "Turning the page must save a different place");
  const latest = await here(active);
  await until(async () => {
    const received = await idle.locator("body").getAttribute("data-received");
    if (!received) return false;
    const value = JSON.parse(received);
    return [value.chapter, value.offset].join("/") === latest;
  }, "The idle tab observed the new place");
  await idle.goto(shelf);
  assert.equal(await here(idle), latest, "Leaving the old tab must not rewind the book");
  await active.keyboard.press("ArrowRight");
  await until(async () => (await here(active)) !== latest, "Turning another page still saves the new place");
});
