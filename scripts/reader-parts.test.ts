// The parts around the text of a book: shelf, contents, search, options, keys, formulas and the line below.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { append } from "../assets/js/lib/dom.ts";
import type { Visit } from "../assets/js/lib/offline-store.ts";
import type { Book } from "../assets/js/lib/reader/book.ts";
import { keepCards } from "../assets/js/lib/reader/cards.ts";
import { mountContents } from "../assets/js/lib/reader/contents.ts";
import { mountFoot } from "../assets/js/lib/reader/foot.ts";
import { colorParts } from "../assets/js/lib/reader/highlight.ts";
import { mountImmersion } from "../assets/js/lib/reader/immersion.ts";
import { type JumpOrigin, mountJumpBack } from "../assets/js/lib/reader/jump-back.ts";
import { mountKeys } from "../assets/js/lib/reader/keys.ts";
import { typesetter } from "../assets/js/lib/reader/math.ts";
import { mountOptions, mountThemeSwitch } from "../assets/js/lib/reader/options.ts";
import { mountPanels } from "../assets/js/lib/reader/panels.ts";
import { applyPrintHighlights, mountPrintBook } from "../assets/js/lib/reader/print-book.ts";
import { asProgress, measureBook, percent, placeIn, saveProgress } from "../assets/js/lib/reader/progress.ts";
import { mountRuler } from "../assets/js/lib/reader/ruler.ts";
import type { Match } from "../assets/js/lib/reader/search.ts";
import { mountSearch } from "../assets/js/lib/reader/search-panel.ts";
import { mountShelf } from "../assets/js/lib/reader/shelf.ts";
import { collectBookAssets } from "../assets/js/lib/reader/shelf-offline.ts";
import type { OpenChapter } from "../assets/js/lib/reader/stage.ts";
import { type Part, readText } from "../assets/js/lib/reader/text.ts";
import { bookFiles, zip } from "./test-support/epub.ts";
import { answerFetches } from "./test-support/network.ts";
import { click, comeBack, expectElement, find, openPage, press, settle, textsOf, type, until } from "./test-support/page.ts";
import { addHighlights, READER_PAGE, showChapter } from "./test-support/reader.ts";
import { openStores } from "./test-support/worker.ts";

const CHAPTERS = [
  {
    name: "heat",
    title: "Heat",
    markup: '<h1>Heat</h1><h2 id="sun">The sun</h2><p>It is warm.</p><h3 id="core">The core</h3><p>It is hot.</p>',
  },
  {
    name: "light",
    title: "Light",
    markup: '<h1>Light</h1><h2 id="sun">The sun</h2><p>It is bright. And warm.</p>',
  },
];

/** A book of two chapters, and their texts. */
function openBook(): { book: Book; texts: string[] } {
  const chapters = CHAPTERS.map(({ name, title, markup }) => {
    const content = document.createElement("article");
    content.innerHTML = markup;
    return { name, file: `OEBPS/${name}.xhtml`, title, content };
  });
  const core = { title: "The core", chapter: 0, id: "core", entries: [] };
  const contents = [
    { title: "Heat", chapter: 0, id: "", entries: [{ title: "The sun", chapter: 0, id: "sun", entries: [core] }] },
    { title: "Light", chapter: 1, id: "", entries: [{ title: "The sun", chapter: 1, id: "sun", entries: [] }] },
  ];
  const book = { title: "Physics", authors: [], identifier: "", chapters, contents, text: new Blob() };
  return { book, texts: chapters.map(({ content }) => readText(content).text) };
}

/** Puts a chapter of the book on the page. */
function show(index: number): OpenChapter {
  const text = showChapter(CHAPTERS[index]?.markup ?? "");
  const article = find("[data-reader-text] > article");
  return { index, article, text, end: append(find("[data-reader-text]"), "p") };
}

test("books that the reader has opened come first, with how much of them is read", (t) => {
  openPage(t, READER_PAGE);
  const keep = (name: string, share: number, at: number): void =>
    saveProgress(name, { chapter: "one", offset: 0, words: "", share, at });
  keep("music", 0.4299, 2000);
  keep("art", 1, 3000);
  mountShelf(find("[data-reader-shelf]"));
  const books = (): (string | undefined)[] =>
    [...document.querySelectorAll<HTMLElement>("[data-reader-book]")].map(({ dataset }) => dataset.readerBook);
  const labels = (): string[] => textsOf("[data-reader-progress]:not([hidden])");
  assert.deepEqual(books(), ["art", "music", "physics"]);
  assert.deepEqual(labels(), ["100 % read", "42 % read"]);
  assert.equal(find('[data-reader-book="music"] [data-reader-progress]').style.getPropertyValue("--share"), "0.4299");

  const link = find('[data-reader-book="physics"] a');
  link.focus();
  keep("physics", 0.1, 4000);
  comeBack();
  assert.deepEqual(books(), ["physics", "art", "music"]);
  expectElement(document.activeElement, link);
});

test("shelf status filters, sort controls, and per-book annotation badges update live", async (t) => {
  openPage(t, READER_PAGE);
  saveProgress("music", { chapter: "one", offset: 0, words: "", share: 0.5, at: 2000 });
  localStorage.setItem(
    "hf-marks:physics",
    JSON.stringify({
      filed: 0,
      marks: [
        { at: 1, kind: "words", chapter: "heat", offset: 0, words: "warm", note: "Key law" },
        { at: 2, kind: "words", chapter: "heat", offset: 10, words: "hot", note: "" },
        { at: 3, kind: "page", chapter: "light", offset: 0, words: "bright", note: "" },
      ],
    }),
  );
  const cards = keepCards("physics", () => {});
  cards.create({ front: "F = ?", back: "ma" }, 100);

  mountShelf(find("[data-reader-shelf]"));
  const visibleBooks = (): (string | undefined)[] =>
    [...document.querySelectorAll<HTMLElement>("[data-reader-book]:not([hidden])")].map(({ dataset }) => dataset.readerBook);

  assert.equal(find("[data-reader-shelf-controls]").hidden, false);
  assert.deepEqual(visibleBooks(), ["music", "physics", "art"]);
  assert.deepEqual(textsOf('[data-reader-book="physics"] [data-reader-badges] li'), [
    "2 highlights",
    "1 note",
    "1 bookmark",
    "1 card",
  ]);
  assert.equal(find('[data-reader-book="art"] [data-reader-badges]').hidden, true);

  // Filter by status.
  click(find('[data-reader-shelf-filter="reading"]'));
  await settle();
  assert.deepEqual(visibleBooks(), ["music"]);
  assert.equal(find('[data-reader-shelf-filter="reading"]').getAttribute("aria-pressed"), "true");
  assert.equal(find("[data-reader-shelf-status]").textContent, "Showing 1 book");

  click(find('[data-reader-shelf-filter="unread"]'));
  await settle();
  assert.deepEqual(visibleBooks(), ["physics", "art"]);

  click(find('[data-reader-shelf-filter="annotated"]'));
  await settle();
  assert.deepEqual(visibleBooks(), ["physics"]);

  // Clearing annotations via storage shows the empty-filter message.
  localStorage.removeItem("hf-marks:physics");
  localStorage.removeItem("hf-cards:physics");
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "hf-marks:physics" }));
  assert.deepEqual(visibleBooks(), []);
  assert.equal(find("[data-reader-shelf-filter-empty]").hidden, false);
  assert.equal(find("[data-reader-shelf-filter-empty]").textContent, "No books match this filter.");

  // Sort by A-Z and by length.
  click(find('[data-reader-shelf-filter="all"]'));
  const sort = find<HTMLSelectElement>("[data-reader-shelf-sort]");
  sort.value = "alpha";
  sort.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
  assert.deepEqual(visibleBooks(), ["art", "music", "physics"]);
  assert.equal(find("[data-reader-shelf-status]").textContent, "Books sorted by Title (A–Z)");

  sort.value = "length";
  sort.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
  assert.deepEqual(visibleBooks(), ["art", "physics", "music"]);
});

test("one-click shelf offline caching stores EPUB, chapter images, cover, and MathJax scripts with progress and remove", async (t) => {
  const mathTemplate = '<template data-reader-math><script src="/math/config.js"></script><script src="https://cdn.other.example/ext.js"></script></template>';
  const pageHtml =
    `${READER_PAGE.replace("<template data-reader-math></template>", mathTemplate)}` +
    '<script data-keeps-books data-worker="/sw.js" data-list-page="/offline/" data-max-pages="60"></script>';
  openPage(t, pageHtml, "https://example.com/read/");
  openStores(t);

  // Add a local cover image to physics.
  const physicsEl = find('[data-reader-book="physics"]');
  const coverWrap = append(physicsEl, "span", "reader-book__cover");
  const coverImg = document.createElement("img");
  coverImg.setAttribute("src", "/images/physics-cover.webp");
  coverWrap.append(coverImg);

  // Direct check on collectBookAssets.
  const sampleChapter = document.createElement("article");
  sampleChapter.innerHTML =
    '<p><img src="/images/fig1.png" srcset="/images/fig1.png 1x, /images/fig1@2x.png 2x"></p>' +
    '<p><img src="https://external.example/skip.png"></p>' +
    '<p><span class="reader-tex">\\(E = mc^2\\)</span></p>';
  const sampleBook: Book = {
    title: "Physics",
    authors: [],
    identifier: "",
    chapters: [{ name: "heat", file: "OEBPS/ch01.xhtml", title: "Heat", content: sampleChapter }],
    contents: [],
    text: new Blob(),
  };
  assert.deepEqual(collectBookAssets(sampleBook, physicsEl), {
    images: [
      "https://example.com/images/physics-cover.webp",
      "https://example.com/images/fig1.png",
      "https://example.com/images/fig1@2x.png",
    ],
    scripts: ["https://example.com/math/config.js"],
  });

  // Serve a real zipped EPUB containing 5 local chapter images (> batch size 4) and a formula.
  const imgMarkup = Array.from({ length: 5 }, (_, i) => `<img data-src="/images/ch-${i + 1}.png" alt="Fig ${i + 1}" />`).join("");
  const epubBytes = zip(
    bookFiles("Physics", [
      { post: "https://example.com/posts/heat/", title: "Heat", body: `<p>${imgMarkup}</p><p>\\(a^2+b^2=c^2\\)</p>` },
    ]),
  );
  answerFetches(t, () => new Response(epubBytes));

  const visits: Visit[] = [];
  const active = {
    postMessage: (visit: Visit, ports?: MessagePort[]) => {
      visits.push(visit);
      ports?.[0]?.postMessage({ ok: true });
    },
  };
  Object.defineProperty(navigator, "serviceWorker", {
    value: { ready: Promise.resolve({ active }) },
    configurable: true,
  });

  mountShelf(find("[data-reader-shelf]"));
  await settle();
  const offlineBtn = find<HTMLButtonElement>('[data-reader-book="physics"] [data-reader-offline-book]');
  assert.equal(offlineBtn.hidden, false);
  assert.equal(offlineBtn.textContent, "Keep offline");
  assert.equal(offlineBtn.getAttribute("aria-label"), "Keep offline: Physics");

  // Click to cache whole book offline.
  click(offlineBtn);
  await until(() => offlineBtn.dataset.offlineState === "kept");
  await settle();
  assert.equal(offlineBtn.textContent, "Remove offline");
  assert.equal(offlineBtn.getAttribute("aria-label"), "Remove offline: Physics");
  assert.deepEqual(textsOf('[data-reader-book="physics"] [data-reader-badges] li'), ["Saved offline"]);
  assert.equal(find("[data-reader-shelf-status]").textContent, "Physics saved offline (6 images).");

  // Initial visit (isNew: true with EPUB + MathJax script) followed by 2 image batches (4 + 2 = 6).
  assert.equal(visits.length, 3);
  assert.equal(visits[0]?.isNew, true);
  assert.equal(visits[0]?.title, "Physics");
  assert.equal(visits[0]?.book?.address, "https://example.com/epub/series-physics.epub");
  assert.deepEqual(visits[0]?.files, ["https://example.com/math/config.js"]);
  assert.equal(visits[1]?.isNew, false);
  assert.equal(visits[1]?.files.length, 4);
  assert.equal(visits[2]?.isNew, false);
  assert.equal(visits[2]?.files.length, 2);

  // Click again to remove from offline storage.
  click(offlineBtn);
  await until(() => offlineBtn.dataset.offlineState === undefined);
  await settle();
  assert.equal(offlineBtn.textContent, "Keep offline");
  assert.equal(find('[data-reader-book="physics"] [data-reader-badges]').hidden, true);
  assert.equal(find("[data-reader-shelf-status]").textContent, "Physics removed from offline storage.");
  assert.equal(visits.at(-1)?.isNew, true);
  assert.equal(visits.at(-1)?.title, undefined);
});

test("a place in a book is kept as a share of it, and leads back to the same place", () => {
  const { shareAt, placeAt } = measureBook(["a".repeat(100), "b".repeat(300), ""]);
  assert.equal(shareAt(0, 0), 0);
  assert.equal(shareAt(1, 100), 0.5);
  assert.deepEqual(placeAt(0.5), { chapter: 1, offset: 100 });
  assert.deepEqual(placeAt(0.25), { chapter: 1, offset: 0 });
  assert.deepEqual(placeAt(0), { chapter: 0, offset: 0 });
  assert.equal(placeAt(1).chapter, 2);
  assert.equal(measureBook([]).shareAt(0, 0), 0);
  assert.deepEqual([0, 0.999, 1].map(percent), ["0 %", "99 %", "100 %"]);
});

test("a place is found again by its words when the chapter has changed", () => {
  const at = (text: string, offset: number, words: string): number => placeIn(text, { offset, words });
  assert.equal(at("New lines. The heat of the sun.", 0, "The heat"), 11);
  assert.equal(at("heat, heat and heat", 7, "heat"), 6, "the nearest one");
  assert.equal(at("heat, heat and heat", 12, "heat"), 15);
  assert.equal(at("Something else", 4, "The heat"), 4);
  assert.equal(at("Short", 400, "The heat"), 5);
  assert.equal(asProgress(null), null);
  assert.equal(asProgress({ offset: 3 }), null);
  assert.deepEqual(asProgress({ chapter: "heat", offset: "x", words: {} }), {
    chapter: "heat",
    offset: 0,
    words: "",
    share: 0,
    at: 0,
  });
});

function openOptions(t: TestContext, kept?: Record<string, string>) {
  const page = openPage(t, READER_PAGE);
  if (kept) localStorage.setItem("hf-reader", JSON.stringify(kept));
  const frame = find("[data-reader]");
  const state = { changes: 0 };
  const options = mountOptions(find<HTMLFormElement>("form[data-reader-form]"), frame, () => (state.changes += 1));
  const look = (): string => ["flow", "hyphens", "size"].map((name) => frame.dataset[name]).join(" ");
  return { ...page, state, options, look, frame };
}

const pick = (selector: string): void => {
  const control = find<HTMLInputElement>(selector);
  control.checked = control.type === "radio" || !control.checked;
  control.dispatchEvent(new Event("input", { bubbles: true }));
};

test("the options say how a book looks, and the browser keeps them", (t) => {
  const { state, options, look, frame } = openOptions(t);
  assert.equal(look(), "pages off 100");
  assert.equal(document.documentElement.dataset.readingFlow, "pages");
  assert.equal(frame.style.getPropertyValue("--reader-size"), "1");
  pick('[name="flow"][value="scroll"]');
  pick('[name="hyphens"]');
  options.resize(1);
  assert.equal(look(), "scroll on 110");
  assert.equal(document.documentElement.dataset.readingFlow, "scroll");
  assert.equal(frame.style.getPropertyValue("--reader-size"), "1.1");
  assert.equal(find("output").textContent, "110 %");
  assert.equal(find("#reader-size").getAttribute("aria-valuetext"), "110 %");
  assert.equal(state.changes, 3);
  assert.deepEqual(JSON.parse(localStorage.getItem("hf-reader") ?? ""), {
    size: "110",
    flow: "scroll",
    columns: "auto",
    paragraphs: "normal",
    hyphens: "on",
    ruler: "off",
  });

  pick('[name="columns"][value="two"]');
  pick('[name="paragraphs"][value="loose"]');
  assert.equal(frame.dataset.columns, "two");
  assert.equal(frame.dataset.paragraphs, "loose");
  assert.equal(options.toggle("ruler"), true);
  assert.equal(frame.dataset.ruler, "on");
  assert.equal(options.toggle("ruler"), false);
  assert.equal(frame.dataset.ruler, "off");

  for (let step = 0; step < 20; step += 1) options.resize(1);
  assert.equal(look(), "scroll on 220");
  for (let step = 0; step < 20; step += 1) options.resize(-1);
  assert.equal(look(), "scroll on 80");
});

test("the reading guide tracks pointer and focus inside the stage, clamps to chrome, and nudges", async (t) => {
  openPage(t, READER_PAGE);
  const frame = find("[data-reader]");
  const bar = find("[data-reader-bar]");
  const stage = find("[data-reader-stage]");
  const text = find("[data-reader-text]");
  const foot = find("[data-reader-foot]");
  const rulerEl = find("[data-reader-ruler]");
  const status = find("[data-reader-status]");
  Object.assign(window, { innerHeight: 600, innerWidth: 1000 });
  bar.getBoundingClientRect = () => ({ top: 0, bottom: 50, left: 0, right: 1000, width: 1000, height: 50 }) as DOMRect;
  foot.getBoundingClientRect = () => ({ top: 540, bottom: 600, left: 0, right: 1000, width: 1000, height: 60 }) as DOMRect;
  stage.getBoundingClientRect = () => ({ top: 50, bottom: 540, left: 200, right: 1000, width: 800, height: 490 }) as DOMRect;

  const options = mountOptions(find<HTMLFormElement>("form[data-reader-form]"), frame, () => {});
  const ruler = mountRuler({ frame, bar, stage, text, foot, ruler: rulerEl, status }, () => options.toggle("ruler"));
  assert.equal(rulerEl.hidden, true);

  ruler.toggle();
  await settle();
  assert.equal(rulerEl.hidden, false);
  assert.equal(frame.dataset.ruler, "on");
  assert.equal(status.textContent, "Reading guide on");
  assert.equal(rulerEl.style.getPropertyValue("--ruler-left"), "200px");
  assert.equal(rulerEl.style.getPropertyValue("--ruler-bar-bottom"), "50px");
  assert.equal(rulerEl.style.getPropertyValue("--ruler-foot-top"), "540px");

  const startTop = Number.parseFloat(rulerEl.style.getPropertyValue("--ruler-top"));
  ruler.nudge(1);
  const nudgedDown = Number.parseFloat(rulerEl.style.getPropertyValue("--ruler-top"));
  assert.ok(nudgedDown > startTop, "nudge(1) moves band downward");
  for (let i = 0; i < 30; i += 1) ruler.nudge(-1);
  assert.equal(rulerEl.style.getPropertyValue("--ruler-top"), "50px", "clamps at bar bottom");

  const paragraph = append(text, "p", "", "Focused line");
  paragraph.tabIndex = -1;
  paragraph.getBoundingClientRect = () => ({ top: 220, bottom: 250, left: 240, right: 700, width: 460, height: 30 }) as DOMRect;
  paragraph.dispatchEvent(new Event("focusin", { bubbles: true }));
  assert.equal(rulerEl.style.getPropertyValue("--ruler-top"), "217px");

  stage.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: 320, pointerType: "mouse" }));
  await settle();
  const afterPointer = Number.parseFloat(rulerEl.style.getPropertyValue("--ruler-top"));
  assert.ok(Math.abs(afterPointer - 301) < 20, `pointermove tracks cursor Y (got ${afterPointer})`);

  ruler.toggle();
  await settle();
  assert.equal(rulerEl.hidden, true);
  assert.equal(frame.dataset.ruler, "off");
  assert.equal(status.textContent, "Reading guide off");
});

test("immersion mode toggles chrome, peeks on edge/focus/panel, exits on Escape after panels, and syncs fullscreen", async (t) => {
  openPage(t, READER_PAGE);
  const frame = find("[data-reader]");
  const bar = find("[data-reader-bar]");
  const stage = find("[data-reader-stage]");
  const foot = find("[data-reader-foot]");
  const status = find("[data-reader-status]");
  const fullscreenBtn = find<HTMLButtonElement>("[data-reader-fullscreen]");
  let fullEl: Element | null = null;
  let fullRequests = 0;
  let fullExits = 0;
  Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
  Object.defineProperty(document, "fullscreenElement", { get: () => fullEl, configurable: true });
  Object.assign(document.documentElement, {
    requestFullscreen: async () => {
      fullRequests += 1;
      fullEl = document.documentElement;
      document.dispatchEvent(new Event("fullscreenchange"));
    },
  });
  Object.assign(document, {
    exitFullscreen: async () => {
      fullExits += 1;
      fullEl = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    },
  });
  Object.assign(window, { innerHeight: 800 });
  stage.getBoundingClientRect = () => ({ left: 0, width: 1000, top: 0, bottom: 800, right: 1000, height: 800 }) as DOMRect;

  let layouts = 0;
  const immersion = mountImmersion({ frame, bar, stage, foot, status }, () => (layouts += 1));
  assert.equal(frame.dataset.immersed, "off");
  assert.equal(fullscreenBtn.hidden, false);

  // Callout <aside> elements inside chapter text must not trigger chrome peek or block Escape exit.
  append(find("[data-reader-text]"), "aside", "alert", "Note callout");

  immersion.toggle();
  await settle();
  assert.equal(immersion.isActive(), true);
  assert.equal(frame.dataset.immersed, "on");
  assert.equal(frame.dataset.chromePeek, undefined);
  assert.equal(status.textContent, "Distraction-free mode on");
  assert.ok(layouts >= 1);
  for (const button of document.querySelectorAll("[data-reader-immerse]")) {
    assert.equal(button.getAttribute("aria-pressed"), "true");
  }

  // Pointer near top or bottom reveals chrome; moving back to center hides it.
  document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: 16, pointerType: "mouse" }));
  assert.equal(frame.dataset.chromePeek, "on");
  document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: 400, pointerType: "mouse" }));
  assert.equal(frame.dataset.chromePeek, undefined);

  // Focusing a toolbar button reveals chrome.
  const bookmark = find("[data-reader-bookmark]");
  bookmark.focus();
  assert.equal(frame.dataset.chromePeek, "on");
  document.body.focus();
  assert.equal(frame.dataset.chromePeek, undefined);

  // Escape closes an open panel before exiting immersion.
  const contents = find("#reader-contents");
  contents.hidden = false;
  immersion.syncPeek();
  assert.equal(frame.dataset.chromePeek, "on");
  press(document.body, "Escape");
  assert.equal(immersion.isActive(), true, "Escape must not exit immersion while a panel is open");
  contents.hidden = true;
  press(document.body, "Escape");
  await settle();
  assert.equal(immersion.isActive(), false);
  assert.equal(frame.dataset.immersed, "off");
  assert.equal(status.textContent, "Distraction-free mode off");

  // Scroll mode center touch tap toggles immersion.
  frame.dataset.flow = "scroll";
  stage.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 500, clientY: 300, pointerId: 7, pointerType: "touch", isPrimary: true }));
  stage.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 502, clientY: 301, pointerId: 7, pointerType: "touch", isPrimary: true }));
  assert.equal(immersion.isActive(), true);

  // Fullscreen toggle updates label and aria-pressed.
  click(fullscreenBtn);
  assert.equal(fullRequests, 1);
  assert.equal(fullscreenBtn.getAttribute("aria-pressed"), "true");
  assert.equal(fullscreenBtn.textContent, "Exit fullscreen");
  click(fullscreenBtn);
  assert.equal(fullExits, 1);
  assert.equal(fullscreenBtn.getAttribute("aria-pressed"), "false");
  assert.equal(fullscreenBtn.textContent, "Fullscreen");
});

test("jump-back chip stacks origins, returns on click, dismisses cleanly, and drops silently on popstate", async (t) => {
  openPage(t, READER_PAGE);
  const box = find("[data-reader-jump-back]");
  const go = find<HTMLButtonElement>("[data-reader-jump-back-go]");
  const dismiss = find<HTMLButtonElement>("[data-reader-jump-back-dismiss]");
  const status = find("[data-reader-status]");
  const returned: JumpOrigin[] = [];
  let dismissed = 0;
  let visChanges = 0;

  const jumpBack = mountJumpBack(
    { box, go, dismiss, status },
    {
      onReturn: (origin) => returned.push(origin),
      onDismiss: () => (dismissed += 1),
      onVisibilityChange: () => (visChanges += 1),
    },
  );
  assert.equal(box.hidden, true);
  assert.equal(jumpBack.depth(), 0);

  jumpBack.push({ chapter: 0, offset: 15, title: "Heat", page: 2 });
  assert.equal(box.hidden, false);
  assert.equal(go.textContent, "Back to Heat, page 2");
  assert.equal(visChanges, 1);

  // Near-duplicate origin at the same spot does not bloat the stack.
  jumpBack.push({ chapter: 0, offset: 18, title: "Heat", page: 2 });
  assert.equal(jumpBack.depth(), 1);

  jumpBack.push({ chapter: 1, offset: 40, title: "Light", page: null });
  assert.equal(jumpBack.depth(), 2);
  assert.equal(go.textContent, "Back to Light");

  click(go);
  await settle();
  assert.equal(returned.length, 1);
  assert.deepEqual(returned[0], { chapter: 1, offset: 40, title: "Light", page: null });
  assert.equal(status.textContent, "Returned to Light");
  assert.equal(jumpBack.depth(), 1);
  assert.equal(go.textContent, "Back to Heat, page 2");

  // drop() removes the top entry silently without overwriting status.
  status.textContent = "Heat, Page 1 of 6";
  jumpBack.drop();
  assert.equal(box.hidden, true);
  assert.equal(status.textContent, "Heat, Page 1 of 6");
  assert.equal(visChanges, 2);

  jumpBack.push({ chapter: 0, offset: 100, title: "Heat", page: 4 });
  click(dismiss);
  await settle();
  assert.equal(box.hidden, true);
  assert.equal(dismissed, 1);
  assert.equal(status.textContent, "Jump back dismissed");
});

test("a book looks as the reader has left it, also after a change in another tab", (t) => {
  const { state, look } = openOptions(t, { flow: "scroll", size: "150", hyphens: "on", font: "gone" });
  assert.equal(look(), "scroll on 150");
  assert.equal(find<HTMLInputElement>('[value="scroll"]').checked, true);
  assert.equal(state.changes, 0);
  localStorage.setItem("hf-reader", JSON.stringify({ flow: "sideways", size: "many" }));
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "hf-reader" }));
  assert.equal(look(), "pages off 100", "what the form does not know has no effect");
  assert.equal(state.changes, 1);
});

test("one button brings the usual look back", async (t) => {
  const { state, look } = openOptions(t, { flow: "scroll", size: "150", hyphens: "on" });
  find<HTMLFormElement>("form[data-reader-form]").reset();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(look(), "pages off 100");
  assert.equal(state.changes, 1);
});

test("the switch for the dark theme is the button of the site", async (t) => {
  openPage(t, READER_PAGE);
  const control = find<HTMLInputElement>("[data-reader-theme]");
  let clicks = 0;
  find("#toggleTheme").addEventListener("click", () => (clicks += 1));
  mountThemeSwitch(control);
  assert.equal(control.checked, false);
  document.documentElement.dataset.theme = "dark";
  await settle();
  assert.equal(control.checked, true);
  control.dispatchEvent(new Event("change"));
  assert.equal(clicks, 1);
  const isSent = control.form?.dispatchEvent(new Event("submit", { cancelable: true }));
  assert.equal(isSent, false, "Enter on the switch does not load the page again");
});

test("the contents lead to every chapter and heading, and mark where the reader is", (t) => {
  openPage(t, READER_PAGE);
  const { book } = openBook();
  const panel = find("#reader-contents");
  const contents = mountContents(panel, "physics", book);
  const links = [...panel.querySelectorAll("a")];
  assert.deepEqual(links.map((link) => [link.textContent, link.getAttribute("href")]), [
    ["Heat", "?book=physics&chapter=heat"],
    ["The sun", "?book=physics&chapter=heat#sun"],
    ["The core", "?book=physics&chapter=heat#core"],
    ["Light", "?book=physics&chapter=light"],
    ["The sun", "?book=physics&chapter=light#sun"],
  ]);
  const marked = (): number[] => links.flatMap((link, at) => (link.getAttribute("aria-current") === "location" ? [at] : []));

  const heat = show(0);
  contents.open(heat);
  for (const [words, line] of [["Heat", 0], ["It is warm", 1], ["It is hot", 2]] as const) {
    contents.follow(heat.text.text.indexOf(words));
    assert.deepEqual(marked(), [line], words);
  }
  const light = show(1);
  contents.open(light);
  contents.follow(light.text.text.indexOf("bright"));
  assert.deepEqual(marked(), [4], "the heading with the same ID in this chapter");
  assert.equal(find("[data-reader-contents-tabs]").hidden, true, "books without assets keep the tab strip hidden");
});

test("contents tabs list figures, tables, code, and display equations with keyboard navigation", (t) => {
  openPage(t, READER_PAGE);
  const first = document.createElement("article");
  first.innerHTML = `
    <h1>Mechanics</h1>
    <figure><img alt="Falling apple" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><figcaption>Free-fall trajectory</figcaption></figure>
    <figure><img alt="Spring diagram" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></figure>
    <p class="table-caption">Constants</p>
    <div class="table-scroll"><table><thead><tr><th>Symbol</th><th>Value</th></tr></thead><tbody><tr><td>g</td><td>9.81</td></tr></tbody></table></div>
    <p>Inline <span class="reader-tex" data-tex="\\(F = ma\\)">\\(F = ma\\)</span> stays out of equations.</p>
    <p><span class="reader-tex" data-tex="\\[E = mc^2 \\tag{1}\\]">\\[E = mc^2 \\tag{1}\\]</span></p>
  `;
  const second = document.createElement("article");
  second.innerHTML = `
    <h1>Numerics</h1>
    <div class="code-block" data-lang="python"><div class="code-block__header"><span class="code-block__title">integrate.py</span> <span class="code-block__lang">python</span></div><div class="highlight"><pre><code>def step(x): return x</code></pre></div></div>
    <div class="code-block" data-lang="rust"><div class="code-block__header"><span class="code-block__lang">rust</span></div><div class="highlight"><pre><code><span class="ln">1</span>fn main() {}</code></pre></div></div>
  `;
  const book: Book = {
    title: "Physics",
    authors: [],
    identifier: "",
    chapters: [
      { name: "mechanics", file: "OEBPS/mechanics.xhtml", title: "Mechanics", content: first },
      { name: "numerics", file: "OEBPS/numerics.xhtml", title: "Numerics", content: second },
    ],
    contents: [
      { title: "Mechanics", chapter: 0, id: "", entries: [] },
      { title: "Numerics", chapter: 1, id: "", entries: [] },
    ],
    text: new Blob(),
  };
  const panel = find("#reader-contents");
  const jumps: [number, string][] = [];
  mountContents(panel, "physics", book, (chapter, target) => jumps.push([chapter, target]));
  const panels = mountPanels(find("[data-reader]"), [find("[data-reader-stage]")], {
    onChange: () => {},
    goesOnAt: () => undefined,
  });
  panels.open("reader-contents");
  assert.equal(find("#reader-contents-panel-toc").hidden, false, "opening contents panel keeps the TOC tab visible");

  const tabsBar = find("[data-reader-contents-tabs]");
  assert.equal(tabsBar.hidden, false);
  const tabs = [...tabsBar.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  assert.deepEqual(
    tabs.map((tab) => tab.textContent),
    ["Contents", "Figures (2)", "Tables (1)", "Code (2)", "Equations (1)"],
  );
  assert.equal(tabs[0]?.getAttribute("aria-selected"), "true");
  assert.equal(tabs[0]?.tabIndex, 0);
  assert.equal(tabs[1]?.tabIndex, -1);

  // Roving keyboard navigation across tabs.
  tabs[0]?.focus();
  press(tabs[0]!, "ArrowRight");
  assert.equal(document.activeElement, tabs[1]);
  assert.equal(tabs[1]?.getAttribute("aria-selected"), "true");
  assert.equal(find("#reader-contents-panel-toc").hidden, true);
  assert.equal(find("#reader-contents-panel-figures").hidden, false);
  assert.deepEqual(textsOf("#reader-contents-panel-figures .reader__asset"), ["Free-fall trajectory", "Spring diagram"]);

  press(tabs[1]!, "End");
  assert.equal(document.activeElement, tabs[4]);
  assert.deepEqual(textsOf("#reader-contents-panel-equations .reader__asset"), ["(1) E = mc^2"]);

  press(tabs[4]!, "ArrowLeft");
  assert.equal(document.activeElement, tabs[3]);
  assert.deepEqual(textsOf("#reader-contents-panel-code .reader__asset"), ["integrate.py", "rust: fn main() {}"]);

  const codeBtn = find<HTMLButtonElement>('#reader-contents-panel-code [data-reader-asset-target="code-1"]');
  click(codeBtn);
  assert.deepEqual(jumps, [[1, "code-1"]]);
  assert.equal(codeBtn.getAttribute("aria-current"), "true");
  assert.equal(second.querySelector('[data-reader-target="code-1"]')?.classList.contains("code-block"), true);

  press(tabs[3]!, "Home");
  assert.equal(document.activeElement, tabs[0]);
  assert.equal(find("#reader-contents-panel-toc").hidden, false);
});

function openPanels(t: TestContext) {
  const page = openPage(t, READER_PAGE);
  const covered = [find("[data-reader-stage]"), find("[data-reader-line]")];
  const changes: string[] = [];
  /** Where the reader goes on in the text. The panel no longer takes room from it when he is asked. */
  const place: { block?: HTMLElement } = {};
  const goesOnAt = (): HTMLElement | undefined => {
    assert.deepEqual([open(), changes.at(-1)], [[], ""]);
    return place.block;
  };
  const panels = mountPanels(find("[data-reader]"), covered, { onChange: (id) => changes.push(id), goesOnAt });
  /** The panels that are open, which their buttons have to say too. */
  const open = (): string[] =>
    ["reader-contents", "reader-search", "reader-notes"].filter((id) => {
      const isOpen = !find(`#${id}`).hidden;
      assert.equal(find(`[aria-controls="${id}"]`).getAttribute("aria-expanded"), String(isOpen));
      return isOpen;
    });
  return { ...page, panels, changes, place, open, isCovered: () => covered.map(({ inert }) => inert) };
}

test("one panel is open at a time, and has the focus", (t) => {
  const { open, changes, isCovered } = openPanels(t);
  const [contents, search] = [find('[aria-controls="reader-contents"]'), find('[aria-controls="reader-search"]')];
  click(contents);
  assert.deepEqual(open(), ["reader-contents"]);
  expectElement(document.activeElement, find("#reader-contents"));
  click(search);
  assert.deepEqual(open(), ["reader-search"]);
  expectElement(document.activeElement, find("[data-reader-query]"));
  assert.deepEqual(isCovered(), [false, false], "a wide window has room for both");
  click(find("#reader-search [data-reader-close]"));
  assert.deepEqual(open(), []);
  expectElement(document.activeElement, search);
  click(contents);
  click(contents);
  assert.deepEqual(open(), []);
  assert.deepEqual(changes, ["reader-contents", "reader-search", "", "reader-contents", ""]);
});

test("Escape closes a panel, but not what lies above it", (t) => {
  const { panels, open } = openPanels(t);
  panels.open("reader-contents");
  document.body.insertAdjacentHTML("beforeend", "<dialog open>Search the site</dialog>");
  press(document.body, "Escape");
  assert.deepEqual(open(), ["reader-contents"]);
  find("dialog[open]").remove();
  press(document.body, "Escape");
  assert.deepEqual(open(), []);
});

test("a panel that is closed gives the focus back, or passes it on into the text", (t) => {
  const { panels, place } = openPanels(t);
  showChapter("<p>Text</p>");
  const bookmark = find("[data-reader-bookmark]");
  bookmark.focus();
  panels.open("reader-contents");
  panels.open("reader-search"); // From the one to the other.
  panels.toggle("reader-search");
  expectElement(document.activeElement, bookmark);

  panels.open("reader-contents");
  find("[data-reader-view]").focus();
  press(document.body, "Escape");
  expectElement(document.activeElement, find("[data-reader-view]")); // The reader has gone there himself.

  place.block = find("[data-reader-text] p");
  panels.open("reader-notes");
  press(document.body, "Escape");
  expectElement(document.activeElement, place.block);

  delete place.block;
  bookmark.focus();
  panels.open("reader-notes");
  bookmark.style.display = "none";
  press(document.body, "Escape");
  expectElement(document.activeElement, find('[aria-controls="reader-notes"]'));
});

test("in a narrow window, a panel lies over the text until the reader goes on", (t) => {
  const { panels, open, changes, isCovered, change } = openPanels(t);
  panels.open("reader-contents");
  assert.equal(panels.uncover(), false);
  change({ width: 500 });
  assert.deepEqual(isCovered(), [true, true]);
  assert.equal(panels.uncover(), true);
  assert.deepEqual(open(), []);
  assert.deepEqual(isCovered(), [false, false]);
  assert.deepEqual(changes, ["reader-contents"], "the colors of a search stay");

  panels.open("reader-search");
  click(find("#reader-search form"));
  assert.deepEqual(open(), ["reader-search"]);
  click(find(".reader__body"));
  assert.deepEqual(open(), [], "a click beside the panel closes it");
});

test("in a narrow window, an open panel fits within the visual viewport above an on-screen keyboard", (t) => {
  const { panels, change } = openPanels(t);
  const frame = find("[data-reader]");
  const bar = find("[data-reader-bar]");
  bar.getBoundingClientRect = () => ({ bottom: 60 }) as DOMRect;
  Object.defineProperty(window, "innerHeight", { value: 780, configurable: true });
  const vv = new window.EventTarget() as EventTarget & { height: number; offsetTop: number; scale: number };
  Object.assign(vv, { height: 780, offsetTop: 0, scale: 1 });
  Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
  // Remount panels after attaching visualViewport so its resize/scroll listeners bind to it.
  const mounted = mountPanels(frame, [find("[data-reader-stage]")], { onChange: () => {}, goesOnAt: () => undefined });
  change({ width: 412 });
  mounted.open("reader-search");
  assert.equal("panelKeyboard" in frame.dataset, false);

  vv.height = 470;
  vv.dispatchEvent(new Event("resize"));
  assert.equal("panelKeyboard" in frame.dataset, true);
  assert.equal(frame.style.getPropertyValue("--reader-panel-top"), "60px");
  assert.equal(frame.style.getPropertyValue("--reader-panel-height"), "410px");

  vv.offsetTop = 200;
  vv.dispatchEvent(new Event("scroll"));
  assert.equal(frame.style.getPropertyValue("--reader-panel-top"), "200px");
  assert.equal(frame.style.getPropertyValue("--reader-panel-height"), "470px");

  // iOS Safari can pan the visual viewport down while keeping vv.height close to window.innerHeight.
  Object.defineProperty(window, "innerHeight", { value: 470, configurable: true });
  vv.height = 460;
  vv.offsetTop = 290;
  vv.dispatchEvent(new Event("scroll"));
  assert.equal("panelKeyboard" in frame.dataset, true);
  assert.equal(frame.style.getPropertyValue("--reader-panel-top"), "290px");
  assert.equal(frame.style.getPropertyValue("--reader-panel-height"), "460px");

  Object.defineProperty(window, "innerHeight", { value: 780, configurable: true });
  vv.height = 780;
  vv.offsetTop = 0;
  vv.dispatchEvent(new Event("resize"));
  assert.equal("panelKeyboard" in frame.dataset, false);
  assert.equal(frame.style.getPropertyValue("--reader-panel-height"), "");
  panels.uncover();
});

function openSearch(t: TestContext, place = { chapter: 0, offset: 0 }) {
  openPage(t, READER_PAGE);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { book, texts } = openBook();
  const visits: [chapter: number, words: string, isFirst: boolean][] = [];
  const panel = find("#reader-search");
  const search = mountSearch(panel, book, texts, {
    goTo: ({ chapter, from }: Match, isFirst) => visits.push([chapter, texts[chapter]?.slice(from, from + 4) ?? "", isFirst]),
    place: () => place,
  });
  const field = find<HTMLInputElement>("[data-reader-query]");
  /** How many matches there are, or at which one the reader is. This comes when he pauses. */
  const count = (): string => {
    t.mock.timers.tick(250);
    return find("[data-reader-count]").textContent ?? "";
  };
  const look = (query: string): string => {
    type(field, query);
    t.mock.timers.tick(150);
    return count();
  };
  return { search, field, look, count, visits, texts };
}

test("the search lists what it finds, chapter by chapter", (t) => {
  const { look } = openSearch(t);
  assert.equal(look("warm"), "2 matches");
  assert.deepEqual(textsOf("[data-reader-matches] > li > span"), ["Heat", "Light"]);
  assert.deepEqual(textsOf("[data-reader-matches] button"), [
    "Heat The sun It is warm. The core It is hot.",
    "Light The sun It is bright. And warm.",
  ]);
  assert.deepEqual(textsOf("[data-reader-matches] mark"), ["warm", "warm"]);
  assert.equal(look("bright"), "1 match");
  assert.equal(look("cold"), "No matches");
  assert.equal(look("c"), "");
  assert.deepEqual(textsOf("[data-reader-matches] button"), []);
});

test("Enter goes from match to match, starting where the reader is", (t) => {
  const place = { chapter: 0, offset: 20 };
  const { look, count, field, visits, texts } = openSearch(t, place);
  assert.equal(look("it is"), "3 matches");
  assert.deepEqual(["It is warm", "It is hot"].map((words) => (texts[0] ?? "").indexOf(words) < place.offset), [true, false]);
  const current = (): number =>
    [...document.querySelectorAll("[data-reader-matches] button")].findIndex((button) => button.hasAttribute("aria-current"));
  press(field, "Enter");
  assert.equal(current(), 1);
  assert.equal(count(), "Match 2 of 3");
  press(field, "Enter");
  press(field, "Enter");
  assert.equal(current(), 0, "the first match follows the last one");
  assert.equal(count(), "Match 1 of 3");
  press(field, "Enter", { shiftKey: true });
  assert.equal(current(), 2);
  assert.deepEqual(visits.map(([chapter, , isFirst]) => [chapter, isFirst]), [[0, true], [1, false], [0, false], [1, false]]);

  type(field, "warm");
  press(field, "Enter", { shiftKey: true });
  assert.deepEqual(visits.at(-1), [0, "warm", true], "the last one before the reader, and no wait for the list");
  field.form?.dispatchEvent(new Event("submit", { cancelable: true }));
  assert.deepEqual(visits.at(-1), [1, "warm", false]);
  click(document.querySelectorAll("[data-reader-matches] button")[0]!);
  assert.deepEqual(visits.at(-1), [0, "warm", false]);
});

test("the search colors its matches in the chapter on the page, while its panel is open", (t) => {
  const { search, field, look } = openSearch(t);
  const colored = addHighlights(t);
  search.open(show(0));
  look("warm");
  assert.deepEqual(colored("reader-match"), []);
  search.showMatches(true);
  assert.deepEqual(colored("reader-match"), ["warm"]);
  assert.deepEqual(colored("reader-match-current"), []);
  press(field, "Enter");
  assert.deepEqual(colored("reader-match-current"), ["warm"]);
  search.open(show(1));
  assert.deepEqual(colored("reader-match"), ["warm"]);
  assert.deepEqual(colored("reader-match-current"), [], "that one is in the other chapter");
  search.showMatches(false);
  assert.deepEqual(colored("reader-match"), []);
});

test("a formula in a colored part has a class, since the browser colors no drawing", (t) => {
  openPage(t, READER_PAGE);
  const colored = addHighlights(t);
  const formula = (tex: string): string => `<span class="reader-tex" data-tex="${tex}">${tex}</span>`;
  const text = showChapter(`<p>The mass ${formula("m")} of ${formula("n")} atoms</p>`);
  const place = (words: string): number => text.text.indexOf(words);
  colorParts("reader-match", text, [{ from: place("mass"), to: place(" of") }]);
  assert.deepEqual(colored("reader-match"), ["mass m"]);
  assert.deepEqual(textsOf(".reader-tex.reader-match"), ["m"]);
  colorParts("reader-match", text, [{ from: place("of"), to: place("atoms") }]);
  assert.deepEqual(textsOf(".reader-tex.reader-match"), ["n"]);
  colorParts("reader-match", text, []);
  assert.deepEqual(textsOf(".reader-tex.reader-match"), []);
});

test("the page has a mark for the styles from the first color on", (t) => {
  openPage(t, READER_PAGE);
  addHighlights(t);
  const text = showChapter("<p>warm air</p>");
  const isMarked = (): boolean => document.body.hasAttribute("data-highlights");
  colorParts("reader-match", text, []);
  assert.equal(isMarked(), false, "nothing has a color");
  colorParts("reader-match", text, [{ from: 0, to: 4 }]);
  assert.equal(isMarked(), true);
});

test("words that are folded away have no color, which Safari would give to the next line", (t) => {
  openPage(t, READER_PAGE);
  const colored = addHighlights(t);
  const text = showChapter(
    "<p>warm air</p><details><summary>warm title</summary><p>warm note</p></details><p>cold air</p>",
  );
  const partsWith = (words: RegExp): Part[] =>
    [...text.text.matchAll(words)].map(({ 0: found, index }) => ({ from: index, to: index + found.length }));
  const fold = find<HTMLDetailsElement>("[data-reader-text] details");
  colorParts("reader-match", text, partsWith(/warm \w+/g));
  assert.deepEqual(colored("reader-match"), ["warm air", "warm title"]);
  fold.open = true;
  assert.deepEqual(colored("reader-match"), ["warm air", "warm title", "warm note"]);
  fold.open = false;
  assert.deepEqual(colored("reader-match"), ["warm air", "warm title"]);

  colorParts("reader-match", text, partsWith(/cold/g));
  fold.open = true;
  assert.deepEqual(colored("reader-match"), ["cold"], "the words before have lost their color");
  fold.open = false;
  colorParts("reader-match", text, partsWith(/note\s+cold/g));
  assert.equal(colored("reader-match").length, 1, "the end of this one is in view");
});

test("a search with very many matches lists the first ones", (t) => {
  openPage(t, READER_PAGE);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { book } = openBook();
  const visits: Match[] = [];
  mountSearch(find("#reader-search"), book, ["warm ".repeat(600)], {
    goTo: (match) => visits.push(match),
    place: () => ({ chapter: 0, offset: 5 * 550 }),
  });
  const field = find<HTMLInputElement>("[data-reader-query]");
  type(field, "warm");
  t.mock.timers.tick(150);
  t.mock.timers.tick(250);
  assert.equal(find("[data-reader-count]").textContent, "600 matches, the first 500 are listed");
  assert.equal(document.querySelectorAll("[data-reader-matches] button").length, 500);
  press(field, "Enter");
  assert.equal(visits[0]?.from, 5 * 550, "the keys lead to the others as well");
  t.mock.timers.tick(250);
  assert.equal(find("[data-reader-count]").textContent, "Match 551 of 600, the first 500 are listed");
});

function openFoot(t: TestContext) {
  openPage(t, READER_PAGE);
  const calls: unknown[][] = [];
  const showPosition = mountFoot(find("[data-reader-foot]"), ["Heat", "Light", "Sound"], {
    turn: (by) => calls.push(["turn", by]),
    goTo: (share, isFirst) => calls.push(["goTo", share, isFirst]),
    titleAt: (share) => (share < 0.5 ? "Heat" : "Light"),
  });
  const slider = find<HTMLInputElement>("[data-reader-slider]");
  const place = (): string[] => textsOf("[data-reader-place] span:not(.screen-reader-text)");
  /** The same as a screen reader says it. */
  const whole = (): string => find("[data-reader-place]").textContent ?? "";
  const buttons = (): (string | null)[][] =>
    ["back", "next"].map((name) => {
      const button = find(`[data-reader-${name}]`);
      return [button.getAttribute("aria-label"), button.getAttribute("aria-disabled")];
    });
  return { calls, showPosition, slider, place, whole, buttons };
}

test("the line below the text says where the reader is, and how he can go on", (t) => {
  const { calls, showPosition, slider, place, whole, buttons } = openFoot(t);
  showPosition({ chapter: 0, page: { at: 0, count: 9 }, share: 0 });
  assert.deepEqual(place(), ["Chapter 1 of 3", "Page 1 of 9", "0 %"]);
  assert.equal(whole(), "Chapter 1 of 3, Page 1 of 9, 0 %");
  assert.deepEqual(buttons(), [["Previous page", "true"], ["Next page", "false"]]);
  showPosition({ chapter: 2, page: { at: 8, count: 9 }, share: 1 });
  assert.deepEqual(place(), ["Chapter 3 of 3", "Page 9 of 9", "100 %"]);
  assert.deepEqual(buttons(), [["Previous page", "false"], ["Next page", "true"]]);
  assert.equal(slider.value, "1000");
  assert.equal(slider.getAttribute("aria-valuetext"), "100 %, Light");
  const chapters = [["Previous chapter: Heat", "false"], ["Next chapter: Sound", "false"]];
  showPosition({ chapter: 1, page: { at: 0, count: 1 }, share: 0.25 });
  assert.deepEqual(buttons(), chapters, "no page is left in this one");
  showPosition({ chapter: 1, page: null, share: 0.25 });
  assert.deepEqual(place(), ["Chapter 2 of 3", "", "25 %"]);
  assert.equal(whole(), "Chapter 2 of 3, 25 %");
  assert.deepEqual(buttons(), chapters);
  showPosition({ chapter: 2, page: null, share: 1 });
  assert.deepEqual(buttons(), [["Previous chapter: Light", "false"], ["Next chapter", "true"]]);
  click(find("[data-reader-back]"));
  click(find("[data-reader-next]"));
  assert.deepEqual(calls, [["turn", -1], ["turn", 1]]);
});

test("the slider shows where it leads, and goes there when it is let go", (t) => {
  const { calls, showPosition, slider, place } = openFoot(t);
  showPosition({ chapter: 0, page: { at: 0, count: 9 }, share: 0 });
  slider.focus();
  type(slider, "750");
  assert.deepEqual(place(), ["Light", "", "75 %"]);
  assert.deepEqual(calls, []);
  slider.dispatchEvent(new Event("change"));
  type(slider, "250");
  slider.dispatchEvent(new Event("change"));
  slider.blur();
  slider.focus();
  slider.dispatchEvent(new Event("change"));
  assert.deepEqual(calls, [["goTo", 0.75, true], ["goTo", 0.25, false], ["goTo", 0.25, true]]);
});

test("the line below the text shows time left in the chapter and book, and previews it on the slider", (t) => {
  openPage(t, READER_PAGE);
  const showPosition = mountFoot(find("[data-reader-foot]"), ["Heat", "Light", "Sound"], {
    turn: () => {},
    goTo: () => {},
    titleAt: (share) => (share < 0.5 ? "Heat" : "Light"),
    timeAt: (share) => ({
      chapter: share < 0.5 ? "8 min left in chapter" : "4 min left in chapter",
      book: share < 0.5 ? "24 min in book" : "10 min in book",
      bookSpoken: share < 0.5 ? "24 min left in book" : "10 min left in book",
    }),
  });
  const slider = find<HTMLInputElement>("[data-reader-slider]");
  const whole = (): string => find("[data-reader-place]").textContent ?? "";

  showPosition({
    chapter: 0,
    page: { at: 0, count: 9 },
    share: 0,
    timeLeft: { chapter: "8 min left in chapter", book: "24 min in book", bookSpoken: "24 min left in book" },
  });
  assert.equal(find("[data-reader-time]").textContent, "8 min left in chapter · 24 min in book");
  assert.equal(whole(), "Chapter 1 of 3, Page 1 of 9, 8 min left in chapter · 24 min in book, 0 %");

  showPosition({
    chapter: 2,
    page: { at: 3, count: 9 },
    share: 0.85,
    timeLeft: { chapter: "3 min left in chapter", book: "", bookSpoken: "" },
  });
  assert.equal(find("[data-reader-time]").textContent, "3 min left in chapter");
  assert.equal(whole(), "Chapter 3 of 3, Page 4 of 9, 3 min left in chapter, 85 %");

  slider.focus();
  type(slider, "750");
  assert.equal(find("[data-reader-time]").textContent, "4 min left in chapter · 10 min in book");
});

test("mountFoot snaps fractional shares to the slider step to avoid redundant value writes", (t) => {
  const { showPosition, slider } = openFoot(t);
  const proto = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(slider), "value");
  assert.ok(proto?.get && proto.set);
  let writes = 0;
  Object.defineProperty(slider, "value", {
    configurable: true,
    get() {
      return proto.get?.call(this) as string;
    },
    set(next: string) {
      writes += 1;
      proto.set?.call(this, next);
    },
  });

  showPosition({ chapter: 0, page: { at: 0, count: 9 }, share: 0.1234 });
  assert.equal(slider.value, "123");
  assert.equal(writes, 1);

  showPosition({ chapter: 0, page: { at: 0, count: 9 }, share: 0.12348 });
  showPosition({ chapter: 0, page: { at: 0, count: 9 }, share: 0.12349 });
  assert.equal(slider.value, "123");
  assert.equal(writes, 1);

  showPosition({ chapter: 0, page: { at: 0, count: 9 }, share: 0.1246 });
  assert.equal(slider.value, "125");
  assert.equal(writes, 2);
});

test("a key of a book does not reach the site, and none is taken from a reader who writes", (t) => {
  openPage(t, READER_PAGE);
  const keys: string[] = [];
  mountKeys({ "/": () => keys.push("search"), n: () => keys.push("next") });
  const heard: string[] = [];
  document.addEventListener("keydown", ({ key }) => heard.push(key));
  assert.equal(press(document.body, "/").defaultPrevented, true);
  press(document.body, "n");
  assert.deepEqual(keys.splice(0), ["search", "next"]);
  assert.deepEqual(heard, []);

  press(document.body, "x");
  press(find("[data-reader-query]"), "n");
  press(document.body, "n", { ctrlKey: true });
  localStorage.setItem("hf-shortcuts", "off");
  press(document.body, "n");
  localStorage.removeItem("hf-shortcuts");
  document.body.insertAdjacentHTML("beforeend", "<dialog open></dialog>");
  press(document.body, "n");
  assert.deepEqual(keys, []);
  assert.deepEqual(heard, ["x", "n", "n", "n", "n"]);
});

/** MathJax, which tells what it has drawn. */
function openMath(t: TestContext) {
  const template = "<template data-reader-math>";
  openPage(t, READER_PAGE.replace(template, `${template}<script src="/config.js"></script><script src="/tex.js"></script>`));
  const files: HTMLScriptElement[] = [];
  Object.assign(document.head, { append: (file: HTMLScriptElement) => files.push(file) });
  const log: string[] = [];
  document.addEventListener("mathjax:typeset", () => log.push("told"));
  Object.assign(window, {
    MathJax: {
      startup: { promise: Promise.resolve() },
      typesetClear: () => log.push("clear"),
      texReset: () => log.push("reset"),
      typesetPromise: async (formulas: Element[]) => log.push(formulas.map(({ textContent }) => textContent).join()),
    },
  });
  const chapter = (...formulas: string[]): Element => {
    showChapter(`<p>${formulas.map((tex) => `<span class="reader-tex">${tex}</span>`).join(" and ")}</p>`);
    return find("[data-reader-text] > article");
  };
  const answer = (type: "load" | "error"): void => {
    for (const file of files.splice(0)) file.dispatchEvent(new Event(type));
  };
  return { files, log, chapter, answer, typeset: typesetter(find<HTMLTemplateElement>("template")) };
}

test("MathJax comes with the first chapter that has formulas", async (t) => {
  const { files, log, chapter, answer, typeset } = openMath(t);
  const { signal } = new AbortController();
  await typeset(chapter(), signal);
  assert.equal(files.length, 0);
  const drawn = typeset(chapter("x", "y"), signal);
  await settle();
  assert.deepEqual(files.map((file) => [file.getAttribute("src"), file.async]), [["/config.js", false], ["/tex.js", false]]);
  answer("load");
  await drawn;
  await typeset(chapter("z"), signal);
  assert.equal(files.length, 0, "it loads once");
  assert.deepEqual(log, ["clear", "reset", "x,y", "told", "clear", "reset", "z", "told"]);
});

test("a chapter that is gone is not drawn, and MathJax gets another chance", async (t) => {
  const { files, log, chapter, answer, typeset } = openMath(t);
  const gone = new AbortController();
  const first = typeset(chapter("x"), gone.signal);
  await settle();
  gone.abort();
  answer("error");
  await first;
  const { signal } = new AbortController();
  const second = typeset(chapter("y"), signal);
  await settle();
  assert.equal(files.length, 2);
  answer("load");
  await second;
  assert.deepEqual(log, ["clear", "reset", "y", "told"]);
  await typesetter(null)(chapter("z"), signal);
  assert.equal(log.length, 4, "a page without MathJax keeps the TeX");
});

test("switching chapters mid-typeset drops stale events and recovers failed dynamic fonts", async (t) => {
  const { log, chapter, answer, typeset } = openMath(t);
  let releaseFirst: (() => void) | undefined;
  let calls = 0;
  Object.assign(window.MathJax?.startup ?? {}, {
    recoverDynamicFiles: async () => {
      log.push("recover");
    },
  });
  Object.assign(window.MathJax ?? {}, {
    typesetPromise: async (formulas: Element[]) => {
      calls += 1;
      const text = formulas.map(({ textContent }) => textContent).join();
      log.push(`start:${text}`);
      if (calls === 1) await new Promise<void>((resolve) => void (releaseFirst = resolve));
      log.push(`done:${text}`);
    },
  });

  const firstController = new AbortController();
  const firstChapter = chapter("a");
  const first = typeset(firstChapter, firstController.signal);
  await settle();
  answer("load");
  await settle();

  // Rapidly switch to the next chapter while the first chapter is still awaiting typesetPromise.
  firstController.abort();
  const secondController = new AbortController();
  const secondChapter = chapter("b");
  const second = typeset(secondChapter, secondController.signal);
  releaseFirst?.();
  await Promise.all([first, second]);

  assert.deepEqual(log, ["recover", "clear", "reset", "start:a", "done:a", "recover", "clear", "reset", "start:b", "done:b", "told"]);
});

test("typesetter marks display formula wrappers with data-display without touching inline formulas", async (t) => {
  const { chapter, answer, typeset } = openMath(t);
  Object.assign(window.MathJax ?? {}, {
    typesetPromise: async (formulas: Element[]) => {
      for (const formula of formulas) {
        const container = document.createElement("mjx-container");
        if (formula.textContent === "display") container.setAttribute("display", "true");
        formula.replaceChildren(container);
      }
    },
  });
  const article = chapter("inline", "display");
  const drawn = typeset(article, new AbortController().signal);
  await settle();
  answer("load");
  await drawn;
  const wrappers = [...article.querySelectorAll<HTMLElement>(".reader-tex")];
  assert.deepEqual(
    wrappers.map((el) => el.getAttribute("data-display")),
    [null, "true"],
  );
});

test("typesetter renders paged chapters in an off-flow strict sandbox and moves nodes into place", async (t) => {
  const { chapter, answer, typeset } = openMath(t);
  find("[data-reader]").dataset.flow = "pages";
  const box = find<HTMLElement>("[data-reader-text]");
  box.style.setProperty("column-count", "2");
  box.style.setProperty("column-gap", "40px");
  box.style.fontSize = "18px";
  box.getBoundingClientRect = () => ({ width: 840, height: 600, top: 0, left: 0, right: 840, bottom: 600 }) as DOMRect;

  const article = chapter("inline", "display");
  const liveWrappers = [...article.querySelectorAll<HTMLElement>(".reader-tex")];
  liveWrappers[0]?.classList.add("reader-spoken");

  const created: Element[] = [];
  let sawSandbox = false;
  Object.assign(window.MathJax ?? {}, {
    typesetPromise: async (passed: Element[]) => {
      const sandbox = passed[0]?.parentElement?.parentElement as HTMLElement | null;
      assert.ok(sandbox);
      assert.equal(sandbox.parentElement, document.body);
      assert.equal(box.contains(sandbox), false);
      assert.equal(sandbox.getAttribute("aria-hidden"), "true");
      assert.equal(sandbox.style.getPropertyValue("contain"), "strict");
      assert.equal(sandbox.style.getPropertyValue("inline-size"), "400px");
      assert.equal(liveWrappers.every((el) => el.querySelector("mjx-container") === null), true);
      sawSandbox = true;
      for (const clone of passed) {
        const container = document.createElement("mjx-container");
        if (clone.textContent === "display") container.setAttribute("display", "true");
        clone.replaceChildren(container);
        created.push(container);
      }
    },
  });

  const drawn = typeset(article, new AbortController().signal);
  await settle();
  answer("load");
  await drawn;

  assert.equal(sawSandbox, true);
  assert.equal(document.querySelector('[aria-hidden="true"][style*="contain"]'), null);
  assert.equal(liveWrappers[0]?.firstElementChild, created[0]);
  assert.equal(liveWrappers[1]?.firstElementChild, created[1]);
  assert.equal(liveWrappers[0]?.classList.contains("reader-spoken"), true);
  assert.deepEqual(
    liveWrappers.map((el) => el.getAttribute("data-display")),
    [null, "true"],
  );
});

test("typesetter removes the paged sandbox cleanly when aborted mid-typeset", async (t) => {
  const { log, chapter, answer, typeset } = openMath(t);
  find("[data-reader]").dataset.flow = "pages";
  const box = find<HTMLElement>("[data-reader-text]");
  box.getBoundingClientRect = () => ({ width: 500, height: 600, top: 0, left: 0, right: 500, bottom: 600 }) as DOMRect;

  let release: (() => void) | undefined;
  const seen: { sandbox: HTMLElement | null } = { sandbox: null };
  Object.assign(window.MathJax ?? {}, {
    typesetPromise: async (passed: Element[]) => {
      seen.sandbox = passed[0]?.parentElement?.parentElement as HTMLElement | null;
      await new Promise<void>((resolve) => void (release = resolve));
      for (const clone of passed) clone.replaceChildren(document.createElement("mjx-container"));
    },
  });

  const controller = new AbortController();
  const article = chapter("alpha");
  const pending = typeset(article, controller.signal);
  await settle();
  answer("load");
  await settle();
  assert.equal(seen.sandbox?.isConnected, true);

  controller.abort();
  release?.();
  await pending;

  assert.equal(seen.sandbox?.isConnected, false);
  assert.equal(article.querySelector("mjx-container"), null);
  assert.equal(log.includes("told"), false);
});

test("whole-book print view builds title page, TOC, unique anchors, highlights, and math, then cleans up", async (t) => {
  openPage(t, READER_PAGE, "https://example.com/read/?book=physics");
  const frame = find("[data-reader]");
  const first = document.createElement("article");
  first.innerHTML =
    '<h1>Heat</h1><h2 id="sun">The sun</h2>' +
    '<p>It is warm and <span class="reader-tex" data-tex="\\(E=mc^2\\)">\\(E=mc^2\\)</span> here.</p>' +
    '<p><a href="#sun">Local</a> <a href="?book=physics&amp;chapter=light#sun">Cross</a></p>' +
    '<img src="/images/sun.png" loading="lazy" alt="Sun">';
  const second = document.createElement("article");
  second.innerHTML = '<h1>Light</h1><h2 id="sun">The sun</h2><p>It is bright.</p>';
  const book: Book = {
    title: "Physics",
    authors: ["Ada Lovelace", "Emmy Noether"],
    date: "2026-04-01",
    identifier: "urn:uuid:physics",
    chapters: [
      { name: "heat", file: "OEBPS/heat.xhtml", title: "Heat", content: first },
      { name: "light", file: "OEBPS/light.xhtml", title: "Light", content: second },
    ],
    contents: [
      { title: "Heat", chapter: 0, id: "", entries: [{ title: "The sun", chapter: 0, id: "sun", entries: [] }] },
      { title: "Light", chapter: 1, id: "", entries: [{ title: "The sun", chapter: 1, id: "sun", entries: [] }] },
    ],
    text: new Blob(),
  };

  const firstText = readText(first).text;
  const warmAt = firstText.indexOf("warm");
  const formulaAt = firstText.indexOf("\\(E=mc^2\\)");
  const typesetChapters: string[] = [];
  let printCalls = 0;

  // Also test direct highlight wrapping across element boundaries.
  const scratch = document.createElement("article");
  scratch.innerHTML = "<p>Alpha <em>beta</em> gamma</p>";
  const scratchText = readText(scratch).text;
  applyPrintHighlights(scratch, [
    { from: scratchText.indexOf("Alpha"), to: scratchText.indexOf("gamma") + 5, color: "yellow", hasNote: true },
  ]);
  assert.deepEqual(
    [...scratch.querySelectorAll("mark.reader-print-mark")].map((el) => [
      el.textContent,
      (el as HTMLElement).dataset.color,
      (el as HTMLElement).dataset.hasNote,
    ]),
    [
      ["Alpha ", "yellow", "true"],
      ["beta", "yellow", "true"],
      [" gamma", "yellow", "true"],
    ],
  );

  const printBook = mountPrintBook(frame, {
    book,
    name: "physics",
    cover: "/covers/physics.webp",
    highlights: () => [
      {
        chapter: 0,
        from: warmAt,
        to: warmAt + 4,
        quote: "warm",
        isThere: true,
        mark: { at: 1, kind: "words", chapter: "heat", offset: warmAt, words: "warm", color: "blue", note: "Key" },
      },
      {
        chapter: 0,
        from: formulaAt,
        to: formulaAt + "\\(E=mc^2\\)".length,
        quote: "\\(E=mc^2\\)",
        isThere: true,
        mark: { at: 2, kind: "words", chapter: "heat", offset: formulaAt, words: "\\(E=mc^2\\)", color: "pink", note: "" },
      },
    ],
    typeset: async (section) => {
      typesetChapters.push(section.id);
    },
    print: () => {
      printCalls += 1;
    },
  });

  await printBook.print();
  const root = find("[data-reader-print-root]");
  assert.equal(printCalls, 1);
  assert.equal(frame.dataset.printingBook, "on");
  assert.equal(root.hidden, false);
  assert.equal(find(".reader-print__title", root).textContent, "Physics");
  assert.equal(find(".reader-print__authors", root).textContent, "Ada Lovelace, Emmy Noether");
  assert.equal(find(".reader-print__date", root).textContent, "2026-04-01");
  assert.equal(find<HTMLImageElement>(".reader-print__cover", root).getAttribute("src"), "/covers/physics.webp");
  assert.deepEqual(
    [...root.querySelectorAll(".reader-print__toc a")].map((a) => [a.textContent, a.getAttribute("href")]),
    [
      ["Heat", "#reader-print-ch-0"],
      ["The sun", "#reader-print-ch-0-sun"],
      ["Light", "#reader-print-ch-1"],
      ["The sun", "#reader-print-ch-1-sun"],
    ],
  );
  assert.deepEqual(typesetChapters, ["reader-print-ch-0", "reader-print-ch-1"]);

  // Intra-chapter and cross-chapter anchors are uniquely prefixed, and lazy images turn eager.
  assert.equal(root.querySelector("#reader-print-ch-0-sun")?.textContent, "The sun");
  assert.equal(root.querySelector("#reader-print-ch-1-sun")?.textContent, "The sun");
  const links = [...root.querySelectorAll("#reader-print-ch-0 a")].map((a) => a.getAttribute("href"));
  assert.deepEqual(links, ["#reader-print-ch-0-sun", "#reader-print-ch-1-sun"]);
  assert.equal(find<HTMLImageElement>("#reader-print-ch-0 img", root).loading, "eager");

  // Text highlight becomes <mark> while formula span keeps raw TeX with highlight class.
  const wordMark = find("mark.reader-print-mark", root);
  assert.equal(wordMark.textContent, "warm");
  assert.equal(wordMark.dataset.color, "blue");
  assert.equal(wordMark.dataset.hasNote, "true");
  const texMark = find(".reader-tex.reader-print-mark", root);
  assert.equal(texMark.textContent, "\\(E=mc^2\\)");
  assert.equal(texMark.dataset.color, "pink");
  assert.equal(texMark.querySelector("mark"), null);

  // afterprint cleans up the print root and attribute.
  window.dispatchEvent(new Event("afterprint"));
  assert.equal(frame.dataset.printingBook, undefined);
  assert.equal(root.hidden, true);
  assert.equal(root.childElementCount, 0);
});
