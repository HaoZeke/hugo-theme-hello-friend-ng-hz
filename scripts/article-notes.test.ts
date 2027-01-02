// Standalone blog article highlights, bookmarks, margin notes, PKM exports, and paired sync.

import assert from "node:assert/strict";
import { test } from "node:test";
import { mountArticleNotes, readArticleMeta } from "../assets/js/lib/article-notes.ts";
import { mountArticleSync } from "../assets/js/lib/article-sync.ts";
import { articleScopeKey } from "../assets/js/lib/reader/sync-books.ts";
import { devices, type Local, PAIRED } from "../assets/js/lib/reader/sync-client.ts";
import { readText } from "../assets/js/lib/reader/text.ts";
import { mountSelectionQuote } from "../assets/js/lib/selection-quote.ts";
import { readingData } from "../services/reader-sync/server.ts";
import { choose, click, find, openPage, settle, type, until } from "./test-support/page.ts";
import { addPopovers } from "./test-support/popover.ts";
import { addHighlights } from "./test-support/reader.ts";
import { readerStore } from "./test-support/reader-db.ts";

const ARTICLE_NOTES_MARKUP = `
  <link rel="canonical" href="https://example.org/posts/ice/">
  <meta name="citation_author" content="Ada Lovelace">
  <meta name="citation_publication_date" content="2026/05/12">
  <meta name="citation_doi" content="10.59350/ice-2026">
  <h1 class="post-title">Notes on Ice</h1>
  <div class="byline"><span class="p-author"><span class="p-name">Ada Lovelace</span></span></div>
  <div class="article-reading" data-article-reading-root data-article-sync="/api/reading">
    <div class="article-reading__bar">
      <button type="button" aria-pressed="false" data-article-bookmark>Bookmark</button>
      <button type="button" popovertarget="article-reading-notes" data-article-notes-open>
        Notes <span data-article-notes-count hidden></span>
      </button>
    </div>
    <div id="article-reading-notes" role="dialog" popover data-article-notes-panel>
      <p data-article-notes-hint>Select words to highlight.</p>
      <p data-article-unkept hidden>Unkept warning</p>
      <details>
        <summary>Name colors</summary>
        <input type="text" maxlength="40" data-article-color-name="green">
        <input type="text" maxlength="40" data-article-color-name="yellow">
        <input type="text" maxlength="40" data-article-color-name="blue">
        <input type="text" maxlength="40" data-article-color-name="pink">
      </details>
      <div data-article-filter-bar hidden>
        <select data-article-filter>
          <option value="all">All</option>
          <option value="green">Green</option>
          <option value="yellow">Yellow</option>
          <option value="blue">Blue</option>
          <option value="pink">Pink</option>
          <option value="page">Bookmarks</option>
        </select>
        <input type="search" data-article-notes-search>
      </div>
      <p data-article-filter-empty hidden>No marks in this view.</p>
      <ol data-article-marks></ol>
      <button type="button" data-article-copy data-label-all="Copy all as Markdown" data-label-shown="Copy shown as Markdown" hidden>Copy all as Markdown</button>
      <button type="button" data-article-download-md data-label-all="Download .md" data-label-shown="Download shown .md" hidden>Download .md</button>
      <details data-article-exports hidden>
        <summary>More export formats</summary>
        <button type="button" data-article-export-obsidian>For Obsidian (.md)</button>
        <button type="button" data-article-export-readwise>For Readwise (.csv)</button>
        <button type="button" data-article-export-w3c>W3C Annotations (.jsonld)</button>
      </details>
    </div>
    <span role="status" data-article-status></span>
  </div>
  <article>
    <div class="post-content">
      <p id="p1">Cold ice floats gently on liquid water because its crystal lattice expands.</p>
      <p id="p2">Nucleation rates depend strongly on surface geometry and supercooling.</p>
    </div>
  </article>
`;

function mockProseSelection(node: Node, start: number, end: number): void {
  const real = document.createRange();
  real.setStart(node, start);
  real.setEnd(node, end);
  Object.assign(real, {
    getBoundingClientRect: () => ({ left: 80, top: 200, width: 140, height: 20, right: 220, bottom: 220 }) as DOMRect,
  });
  document.getSelection = () =>
    ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => real,
      toString: () => (node.textContent ?? "").slice(start, end),
      removeAllRanges: () => {
        document.getSelection = () => ({ isCollapsed: true, rangeCount: 0, toString: () => "" }) as unknown as Selection;
      },
    }) as unknown as Selection;
}

test("articleScopeKey normalizes trailing slashes and readArticleMeta extracts citation metadata", (t) => {
  assert.equal(articleScopeKey("/posts/ice/"), "article:/posts/ice");
  assert.equal(articleScopeKey("/posts/ice"), "article:/posts/ice");
  assert.equal(articleScopeKey("/"), "article:/");

  openPage(t, ARTICLE_NOTES_MARKUP, "https://example.org/posts/ice/");
  assert.deepEqual(readArticleMeta(document, location.href), {
    title: "Notes on Ice",
    authors: ["Ada Lovelace"],
    date: "2026-05-12",
    identifier: "https://doi.org/10.59350/ice-2026",
    source: "https://example.org/posts/ice/",
  });
});

test("selection toolbar highlights in four colors, attaches notes, filters, and records deletion tombstones", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  openPage(t, ARTICLE_NOTES_MARKUP, "https://example.org/posts/ice/");
  const openPopover = addPopovers(t);
  const colored = addHighlights(t);

  mountSelectionQuote(document, document.body);
  const handle = mountArticleNotes(find("[data-article-reading-root]"), find(".post-content"));
  assert.ok(handle);
  assert.equal(handle.scope, "article:/posts/ice");

  // Select text in paragraph 1 and open the selection-quote toolbar.
  const p1Text = find("#p1").firstChild!;
  mockProseSelection(p1Text, 5, 22); // "ice floats gently"
  document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  t.mock.timers.tick(50);
  assert.equal(openPopover()?.className, "selection-quote");

  // Highlight in yellow via the injected color swatch button.
  click(find('[data-article-color="yellow"]'));
  await settle();
  assert.deepEqual(colored("reader-mark-yellow"), ["ice floats gently"]);
  assert.equal(find("[data-article-notes-count]").hidden, false);
  assert.equal(find("[data-article-notes-count]").textContent, "1");
  assert.equal(find("[data-article-status]").textContent, "Highlighted in Yellow");

  // Select text in paragraph 2 and click Note: highlights in chosen color (yellow), opens notes popover, focuses textarea.
  const p2Text = find("#p2").firstChild!;
  mockProseSelection(p2Text, 0, 16); // "Nucleation rates"
  document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  t.mock.timers.tick(50);
  click(find("[data-article-quote-note]"));
  await settle();
  assert.equal(openPopover()?.id, "article-reading-notes");
  const noteFields = [...document.querySelectorAll<HTMLTextAreaElement>(".article-reading__mark-note")];
  assert.equal(noteFields.length, 2);
  type(noteFields[1]!, "Verify classical nucleation barrier");
  await settle();
  assert.deepEqual(colored("reader-note-yellow"), ["Nucleation rates"]);
  assert.deepEqual(colored("reader-mark-yellow"), ["ice floats gently"]);

  // Custom color label updates filter option and persists in hf-colors.
  type(find<HTMLInputElement>('[data-article-color-name="yellow"]'), "Key claims");
  await settle();
  assert.equal(find<HTMLOptionElement>('[data-article-filter] option[value="yellow"]').textContent, "Key claims");

  // Bookmark toggles on and off.
  click(find("[data-article-bookmark]"));
  await settle();
  assert.equal(find("[data-article-bookmark]").getAttribute("aria-pressed"), "true");
  assert.equal(find("[data-article-notes-count]").textContent, "3");

  // Filter by bookmarks only, then search by note text.
  choose(find<HTMLSelectElement>("[data-article-filter]"), "page");
  await settle();
  assert.equal(document.querySelectorAll(".article-reading__mark").length, 1);

  choose(find<HTMLSelectElement>("[data-article-filter]"), "all");
  type(find<HTMLInputElement>("[data-article-notes-search]"), "classical nucleation");
  await settle();
  assert.equal(document.querySelectorAll(".article-reading__mark").length, 1);

  // Removing a mark with a note asks for confirmation and records a tombstone when confirmed.
  let confirmed = false;
  window.confirm = () => {
    confirmed = true;
    return true;
  };
  click(find(".article-reading__mark-remove"));
  await settle();
  assert.equal(confirmed, true);
  assert.equal(Object.keys(handle.marks.tombstones()).length, 1);
  assert.equal(find("[data-article-notes-count]").textContent, "2");
});

test("the text in view is looked for only once the article has a bookmark", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  openPage(t, ARTICLE_NOTES_MARKUP, "https://example.org/posts/ice/");
  addPopovers(t);
  addHighlights(t);
  let searches = 0; // Each one asks for the height of the window.
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    get: () => {
      searches += 1;
      return 800;
    },
  });
  const scroll = (): void => {
    window.dispatchEvent(new Event("scroll"));
    t.mock.timers.tick(200);
  };
  mountSelectionQuote(document, document.body);
  mountArticleNotes(find("[data-article-reading-root]"), find(".post-content"));
  scroll();
  assert.equal(searches, 0);

  const button = find("[data-article-bookmark]");
  click(button);
  await settle();
  assert.equal(button.getAttribute("aria-pressed"), "true");
  searches = 0;
  scroll();
  assert.equal(searches, 1);
  assert.equal(button.getAttribute("aria-pressed"), "true");
});

test("words after a formula and in every sentence can be highlighted, although other scripts divide the text", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = openPage(t, ARTICLE_NOTES_MARKUP, "https://example.org/posts/ice/");
  const openPopover = addPopovers(t);
  const colored = addHighlights(t);
  const highlight = async (node: Text, words: string): Promise<void> => {
    const at = node.data.indexOf(words);
    assert.ok(at >= 0, words);
    mockProseSelection(node, at, at + words.length);
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    t.mock.timers.tick(50);
    assert.equal(openPopover()?.className, "selection-quote");
    click(find('[data-article-color="yellow"]'));
    await settle();
  };
  let finish = (): void => {};
  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });
  Object.assign(window, { MathJax: { startup: { promise } } });
  const paragraph = find("#p1");
  paragraph.textContent = String.raw`Cold ice \(H_2O\) floats gently. It expands.`;
  find("[data-article-reading-root]").removeAttribute("data-article-sync");
  mountSelectionQuote(document, document.body);
  await page.run("article-reading.ts");

  // MathJax leaves the words before a formula in their node, and gives those after it another one.
  const tex = (paragraph.firstChild as Text).splitText("Cold ice ".length);
  const after = tex.splitText(tex.data.indexOf(" floats"));
  const drawing = document.createElement("mjx-container");
  drawing.append(document.createElement("math"));
  tex.replaceWith(drawing);
  finish();
  await settle();
  await highlight(after, "floats gently");
  assert.deepEqual(colored("reader-mark-yellow"), ["floats gently"]);

  // So does the script that gives each sentence a line of its own.
  const sentence = after.splitText(after.data.indexOf("It"));
  sentence.before(document.createElement("span"));
  await settle();
  await highlight(sentence, "It expands");
  assert.deepEqual(colored("reader-mark-yellow"), ["floats gently", "It expands"]);
});

test("PKM exports produce valid Obsidian Markdown, Readwise CSV, and W3C Web Annotation JSON-LD", async (t) => {
  openPage(t, ARTICLE_NOTES_MARKUP, "https://example.org/posts/ice/");
  addPopovers(t);
  addHighlights(t);

  const blobs = new Map<string, Blob>();
  const downloads: Array<{ name: string; content: Blob }> = [];
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  Object.assign(URL, {
    createObjectURL: (blob: Blob): string => {
      const href = `blob:article-${blobs.size}`;
      blobs.set(href, blob);
      return href;
    },
    revokeObjectURL: () => {},
  });
  t.after(() => Object.assign(URL, { createObjectURL: origCreate, revokeObjectURL: origRevoke }));
  Object.assign(window.HTMLAnchorElement.prototype, {
    click(this: HTMLAnchorElement): void {
      downloads.push({ name: this.download, content: blobs.get(this.href) ?? new Blob() });
    },
  });

  let copied = "";
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (text: string) => {
        copied = text;
      },
    },
    configurable: true,
  });

  const content = find(".post-content");
  const fullText = readText(content).text;
  const from = fullText.indexOf("ice floats gently");
  const to = from + "ice floats gently".length;
  assert.ok(from >= 0);

  const handle = mountArticleNotes(find("[data-article-reading-root]"), content);
  assert.ok(handle);
  const created = handle.highlight("blue", { from, to });
  assert.ok(created);
  handle.marks.write(created, "Check hydrogen bonding");
  await settle();

  click(find("[data-article-copy]"));
  await settle();
  assert.match(copied, /# Notes on Notes on Ice/);
  assert.match(copied, /ice floats gently/);
  assert.match(copied, /Check hydrogen bonding/);

  click(find("[data-article-export-obsidian]"));
  click(find("[data-article-export-readwise]"));
  click(find("[data-article-export-w3c]"));
  await settle();

  assert.deepEqual(
    downloads.map((d) => d.name),
    ["Notes on Ice-obsidian.md", "Notes on Ice-readwise.csv", "Notes on Ice-annotations.jsonld"],
  );

  const obsidian = await downloads[0]!.content.text();
  assert.match(obsidian, /^---\ntitle: "Notes on Ice"/);
  assert.match(obsidian, /author: "Ada Lovelace"/);
  assert.match(obsidian, /identifier: "https:\/\/doi\.org\/10\.59350\/ice-2026"/);
  assert.match(obsidian, /> \[!quote\] Blue .* #highlight\/blue/);
  assert.match(obsidian, /Check hydrogen bonding/);

  const readwise = await downloads[1]!.content.text();
  assert.match(readwise, /^Highlight,Title,Author,URL,Note,Location,Color,Date\r\n/);
  assert.match(readwise, /ice floats gently,Notes on Ice,Ada Lovelace,https:\/\/example\.org\/posts\/ice\/,Check hydrogen bonding,\d+,blue,/);

  const w3c = JSON.parse(await downloads[2]!.content.text()) as {
    "@context": string;
    type: string;
    items: Array<{
      motivation: string;
      target: { source: string; selector: Array<{ type: string; exact?: string; prefix?: string; suffix?: string; start?: number; end?: number }> };
    }>;
  };
  assert.equal(w3c["@context"], "http://www.w3.org/ns/anno.jsonld");
  assert.equal(w3c.type, "AnnotationPage");
  assert.equal(w3c.items.length, 1);
  assert.equal(w3c.items[0]!.motivation, "commenting");
  const quoteSel = w3c.items[0]!.target.selector.find((s) => s.type === "TextQuoteSelector");
  const posSel = w3c.items[0]!.target.selector.find((s) => s.type === "TextPositionSelector");
  assert.equal(quoteSel?.exact, "ice floats gently");
  assert.match(quoteSel?.prefix ?? "", /Cold/);
  assert.match(quoteSel?.suffix ?? "", /on liquid water/);
  assert.equal(posSel?.start, from);
  assert.equal(posSel?.end, to);
});

test("mountArticleSync makes zero requests while unpaired and syncs article marks once paired", async (t) => {
  const { db, binding } = readerStore();
  t.after(() => db.close());
  let requestCount = 0;
  const serve: typeof fetch = async (address, options) => {
    requestCount += 1;
    return readingData(new Request(address, options), binding, 8);
  };

  openPage(t, ARTICLE_NOTES_MARKUP, "https://example.org/posts/ice/");
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(window, "crypto", { value: globalThis.crypto, configurable: true });
  addPopovers(t);
  addHighlights(t);

  const root = find("[data-article-reading-root]");
  const content = find(".post-content");
  const fullText = readText(content).text;
  const iceFrom = fullText.indexOf("ice floats gently");
  const nucFrom = fullText.indexOf("Nucleation rates");
  const notes = mountArticleNotes(root, content);
  assert.ok(notes);

  // Unpaired browser: zero network traffic even after creating marks.
  const sync = mountArticleSync(root, notes.scope, { request: serve });
  assert.ok(sync);
  notes.highlight("green", { from: iceFrom, to: iceFrom + "ice floats gently".length });
  await settle();
  assert.equal(requestCount, 0);

  // Pair a remote device holding a /read/ book AND an article highlight for this post.
  const remoteValues = new Map<string, string>();
  const remoteStore: Local & Pick<Storage, "length" | "key"> = {
    get length() {
      return remoteValues.size;
    },
    key: (index) => [...remoteValues.keys()][index] ?? null,
    getItem: (name) => remoteValues.get(name) ?? null,
    setItem: (name, value) => {
      remoteValues.set(name, value);
    },
    removeItem: (name) => {
      remoteValues.delete(name);
    },
  };
  remoteStore.setItem(
    "hf-book:geometry",
    JSON.stringify({ chapter: "ch1", offset: 12, share: 0.2, at: 100, words: "euclid" }),
  );
  remoteStore.setItem(
    "hf-marks:article:/posts/ice",
    JSON.stringify({
      marks: [
        {
          at: 500,
          id: "remote-ice-mark",
          kind: "words",
          chapter: "article",
          offset: nucFrom,
          words: "Nucleation rates",
          note: "Synced from tablet",
          color: "pink",
        },
      ],
    }),
  );

  const tablet = devices(new URL("https://example.org/api/reading"), ["geometry"], remoteStore, () => {}, serve);
  await tablet.start();
  const code = tablet.code()!;

  // Simulate pairing completed in /read/ on this browser and trigger sync on the blog article.
  localStorage.setItem(PAIRED, code);
  await sync.syncNow();
  await until(() => notes.marks.list().some(({ mark }) => mark.note === "Synced from tablet"));
  assert.ok(requestCount > 0);
  assert.equal(notes.marks.list().length, 2);

  // Sync tablet again: it receives the local highlight from the blog post AND keeps its /read/ book intact!
  await tablet.exchange();
  const tabletArticle = JSON.parse(remoteStore.getItem("hf-marks:article:/posts/ice")!) as {
    marks: Array<{ words: string }>;
  };
  assert.equal(tabletArticle.marks.length, 2);
  assert.ok(tabletArticle.marks.some((m) => m.words === "ice floats gently"));
  assert.equal(JSON.parse(remoteStore.getItem("hf-book:geometry")!).words, "euclid");
});
