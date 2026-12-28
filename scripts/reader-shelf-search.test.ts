// Global search on the reader shelf: zero network work before two characters, minimal first-result
// streaming, text-only ZIP cutoff before images, shelf-order priority, caching, cancellation,
// exact parity with in-book search, and #quote= round-trip navigation.

import assert from "node:assert/strict";
import { test } from "node:test";
import { readAddress } from "../assets/js/lib/reader/address.ts";
import { loadBook } from "../assets/js/lib/reader/book.ts";
import { findInBook, hasSearchPattern, inContext } from "../assets/js/lib/reader/search.ts";
import { decodeQuoteHash, findQuoteInBook } from "../assets/js/lib/reader/share.ts";
import { readText } from "../assets/js/lib/reader/text.ts";
import { bookFiles, type TestChapter, zip } from "./test-support/epub.ts";
import { click, expectElement, find, press, settle, textsOf, type, until } from "./test-support/page.ts";
import { openReader } from "./test-support/reader.ts";

const SITE = "https://example.com";

const BOOKS: Record<"physics" | "music" | "art", { title: string; chapters: TestChapter[]; images?: string[] }> = {
  physics: {
    title: "Physics",
    chapters: [
      {
        post: `${SITE}/posts/heat/`,
        title: "Heat",
        body: "<p>Entropy governs every reversible engine. Don’t ignore thermal drift.</p><p>Another line about quartz crystals.</p>",
      },
      {
        post: `${SITE}/posts/light/`,
        title: "Light",
        body: "<p>Diffraction bends light around edges and splits spectra into bands. 热传导 occurs in solids.</p>",
      },
    ],
    images: ["giant-diagram.png"],
  },
  music: {
    title: "Music",
    chapters: [
      {
        post: `${SITE}/posts/harmony/`,
        title: "Harmony",
        body: Array.from(
          { length: 8 },
          (_, i) => `<p>Voice ${i + 1} resolves the cadence into an open octave with clean entropy balance.</p>`,
        ).join(""),
      },
    ],
  },
  art: {
    title: "Art",
    chapters: [
      {
        post: `${SITE}/posts/pigment/`,
        title: "Pigment",
        body: "<p>Ultramarine pigment was ground from lapis lazuli. Don't mix oil with wet plaster.</p>",
      },
    ],
  },
};

/** Deterministic incompressible bytes so deflate keeps image payloads large in streaming tests. */
function incompressibleBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let state = 0x12345678;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[i] = state >>> 24;
  }
  return bytes;
}

function bookBytes(name: keyof typeof BOOKS, padImageBytes = 0): Uint8Array<ArrayBuffer> {
  const entry = BOOKS[name];
  assert.ok(entry, `Unknown book ${name}`);
  const files: Record<string, string | Uint8Array> = bookFiles(entry.title, entry.chapters, entry.images ?? []);
  if (padImageBytes > 0) {
    files["OEBPS/images/giant-diagram.png"] = incompressibleBytes(padImageBytes);
  }
  return zip(files);
}

/** Streams bytes in small chunks while counting how many bytes the reader actually consumes before cancelling. */
function meteredResponse(bytes: Uint8Array<ArrayBuffer>, chunkSize: number, onChunk: (n: number) => void): Response {
  let offset = 0;
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      const end = Math.min(offset + chunkSize, bytes.length);
      const slice = bytes.slice(offset, end);
      offset = end;
      onChunk(slice.byteLength);
      controller.enqueue(slice);
    },
  });
  return new Response(stream);
}

test("hasSearchPattern matches findInBook length rules for ASCII and CJK", () => {
  assert.equal(hasSearchPattern(""), false);
  assert.equal(hasSearchPattern("   "), false);
  assert.equal(hasSearchPattern("a"), false);
  assert.equal(hasSearchPattern("ab"), true);
  assert.equal(hasSearchPattern("a b"), true);
  assert.equal(hasSearchPattern("热"), true);
});

test("first ASCII letter loads zero books and zero bytes; CJK single sign searches", async (t) => {
  let bytesRead = 0;
  const physicsFull = bookBytes("physics");
  const { requests } = await openReader(t, BOOKS.physics.chapters, {
    query: "",
    answer: () => meteredResponse(physicsFull, 512, (n) => (bytesRead += n)),
  });
  assert.equal(find("[data-reader-shelf-search]").hidden, false);
  const field = find<HTMLInputElement>("[data-reader-shelf-query]");
  type(field, "e");
  t.mock.timers.tick(500);
  await settle();
  assert.deepEqual(requests, []);
  assert.equal(bytesRead, 0);
  assert.equal(find("[data-reader-shelf-results]").hidden, true);
  assert.equal(find("[data-reader-shelf-clear]").hidden, false);
  assert.equal(find("[data-reader-shelf-count]").textContent, "");

  type(field, "热");
  t.mock.timers.tick(200);
  await until(() => find("[data-reader-shelf-count]").textContent === "3 matches in 3 books");
  assert.ok(requests.length > 0);
  assert.ok(bytesRead > 0);
  assert.deepEqual(textsOf(".reader-shelf__match mark"), ["热", "热", "热"]);
});

test("first result loads only the first matching book prefix and stops before images", async (t) => {
  const bytesByBook: Record<string, number> = {};
  const physicsFull = bookBytes("physics", 64 * 1024);
  const musicFull = bookBytes("music");
  const artFull = bookBytes("art");

  // Gate music/art so we can inspect exact state the moment the first result appears!
  let releaseOthers!: () => void;
  const othersGate = new Promise<void>((resolve) => {
    releaseOthers = resolve;
  });
  const requested: string[] = [];

  await openReader(t, BOOKS.physics.chapters, {
    query: "",
    prepare: () => {
      t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        const name = /series-([^/.]+)\.epub$/.exec(url.pathname)?.[1] ?? "";
        requested.push(name);
        init.signal?.throwIfAborted();
        if (name === "physics") {
          return meteredResponse(physicsFull, 512, (n) => {
            bytesByBook[name] = (bytesByBook[name] ?? 0) + n;
          });
        }
        await othersGate;
        init.signal?.throwIfAborted();
        const raw = name === "music" ? musicFull : artFull;
        return meteredResponse(raw, 512, (n) => {
          bytesByBook[name] = (bytesByBook[name] ?? 0) + n;
        });
      });
    },
  });

  const field = find<HTMLInputElement>("[data-reader-shelf-query]");
  type(field, "entropy");
  t.mock.timers.tick(200);
  await until(() => document.querySelector('[data-search-book="physics"] .reader-shelf__match') !== null);

  // At the moment the first result renders, physics is loaded up to text only (far smaller than full EPUB with image).
  assert.ok(physicsFull.byteLength > 65_000, `Expected padded EPUB > 65 KB, got ${physicsFull.byteLength}`);
  assert.ok((bytesByBook.physics ?? 0) > 0);
  assert.ok(
    (bytesByBook.physics ?? 0) < 8192,
    `Expected text-only prefix < 8192 bytes (of ${physicsFull.byteLength}), got ${bytesByBook.physics}`,
  );
  // First book was fetched first!
  assert.equal(requested[0], "physics");

  releaseOthers();
  await until(() => find("[data-reader-shelf-count]").textContent === "9 matches in 2 books");
  assert.deepEqual(
    [...document.querySelectorAll<HTMLElement>(".reader-shelf__book-group")].map((el) => el.dataset.searchBook),
    ["physics", "music"],
  );

  // Second query uses in-memory cache: 0 additional network fetches!
  const requestsAfterFirst = requested.length;
  type(field, "ultramarine");
  t.mock.timers.tick(200);
  await until(() => find("[data-reader-shelf-count]").textContent === "1 match in 1 book");
  assert.equal(requested.length, requestsAfterFirst);
  assert.deepEqual(
    [...document.querySelectorAll<HTMLElement>(".reader-shelf__book-group")].map((el) => el.dataset.searchBook),
    ["art"],
  );
});

test("recently opened book is searched first, and matches preserve exact parity and #quote round-trips", async (t) => {
  const fetchOrder: string[] = [];
  const rawBooks: Record<string, Uint8Array<ArrayBuffer>> = {
    physics: bookBytes("physics"),
    music: bookBytes("music"),
    art: bookBytes("art"),
  };

  await openReader(t, BOOKS.physics.chapters, {
    query: "",
    prepare: () => {
      // Mark "art" as most recently opened so mountShelf moves it to index 0!
      localStorage.setItem(
        "hf-book:art",
        JSON.stringify({ chapter: "pigment", offset: 10, words: "pigment", share: 0.5, at: 9999 }),
      );
      t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        const name = /series-([^/.]+)\.epub$/.exec(url.pathname)?.[1] ?? "";
        fetchOrder.push(name);
        init.signal?.throwIfAborted();
        return new Response(rawBooks[name] ?? new Uint8Array());
      });
    },
  });

  const field = find<HTMLInputElement>("[data-reader-shelf-query]");
  // Smart apostrophe parity ("don't" matches "Don’t" in physics and "Don't" in art).
  type(field, "don't");
  press(field, "Enter"); // Immediate submit without waiting for typing debounce.
  await until(() => find("[data-reader-shelf-count]").textContent === "2 matches in 2 books");

  assert.equal(fetchOrder[0], "art");
  assert.deepEqual(
    [...document.querySelectorAll<HTMLElement>(".reader-shelf__book-group")].map((el) => el.dataset.searchBook),
    ["art", "physics"],
  );

  // Verify exact parity with in-book search (loadBook + readText + findInBook + inContext) and #quote round-trip.
  const origins = new Set([SITE]);
  for (const name of ["art", "physics"]) {
    const loaded = await loadBook(`${SITE}/epub/series-${name}.epub`, name, origins);
    const texts = loaded.chapters.map(({ content }) => readText(content).text);
    const expected = findInBook(texts, "don't");
    const rendered = [...document.querySelectorAll<HTMLAnchorElement>(`[data-search-book="${name}"] .reader-shelf__match`)];
    assert.equal(rendered.length, expected.length);

    for (let i = 0; i < expected.length; i += 1) {
      const match = expected[i]!;
      const link = rendered[i]!;
      const ctx = inContext(texts[match.chapter] ?? "", match);
      assert.equal(link.querySelector("mark")?.textContent, ctx.found);
      assert.equal(link.querySelector(".reader-shelf__match-snippet")?.textContent, `${ctx.before}${ctx.found}${ctx.after}`);

      const addr = readAddress(new URL(link.getAttribute("href") ?? "", `${SITE}/read/`).href);
      assert.ok(addr);
      assert.equal(addr.book, name);
      assert.equal(addr.chapter, loaded.chapters[match.chapter]?.name);
      const anchor = decodeQuoteHash(addr.id);
      assert.ok(anchor);
      const placed = findQuoteInBook(texts, match.chapter, anchor);
      assert.deepEqual(placed, { chapter: match.chapter, from: match.from, to: match.to });
    }
  }
});

test("preview cap expands per book with focus moved to the first newly revealed match", async (t) => {
  const rawBooks: Record<string, Uint8Array<ArrayBuffer>> = {
    physics: bookBytes("physics"),
    music: bookBytes("music"),
    art: bookBytes("art"),
  };

  await openReader(t, BOOKS.physics.chapters, {
    query: "",
    prepare: () => {
      t.mock.method(globalThis, "fetch", async (input: string | URL) => {
        const name = /series-([^/.]+)\.epub$/.exec(new URL(String(input)).pathname)?.[1] ?? "";
        return new Response(rawBooks[name] ?? new Uint8Array());
      });
    },
  });

  const field = find<HTMLInputElement>("[data-reader-shelf-query]");
  type(field, "entropy");
  t.mock.timers.tick(200);
  await until(() => find("[data-reader-shelf-count]").textContent === "9 matches in 2 books");

  const musicGroup = find('[data-search-book="music"]');
  assert.equal(musicGroup.querySelectorAll(".reader-shelf__match").length, 5);
  const more = find<HTMLButtonElement>("[data-reader-shelf-more]", musicGroup);
  assert.equal(more.textContent, "Show all 8 matches in Music");

  click(more);
  const expanded = [...musicGroup.querySelectorAll<HTMLAnchorElement>(".reader-shelf__match")];
  assert.equal(expanded.length, 8);
  assert.equal(musicGroup.querySelector("[data-reader-shelf-more]"), null);
  expectElement(document.activeElement, expanded[5]);
});

test("ArrowDown focuses first result, Escape and Clear reset, and partial failures do not block other books", async (t) => {
  const rawBooks: Record<string, Uint8Array<ArrayBuffer>> = {
    physics: bookBytes("physics"),
    art: bookBytes("art"),
  };

  await openReader(t, BOOKS.physics.chapters, {
    query: "",
    prepare: () => {
      t.mock.method(globalThis, "fetch", async (input: string | URL) => {
        const name = /series-([^/.]+)\.epub$/.exec(new URL(String(input)).pathname)?.[1] ?? "";
        if (name === "music") return new Response("", { status: 503 });
        return new Response(rawBooks[name] ?? new Uint8Array());
      });
    },
  });

  const field = find<HTMLInputElement>("[data-reader-shelf-query]");
  type(field, "quartz");
  t.mock.timers.tick(200);
  await until(
    () => find("[data-reader-shelf-count]").textContent === "1 match in 1 book (1 book could not be searched)",
  );

  field.focus();
  press(field, "ArrowDown");
  expectElement(document.activeElement, find(".reader-shelf__match"));

  field.focus();
  press(field, "Escape");
  assert.equal(field.value, "");
  assert.equal(find("[data-reader-shelf-results]").hidden, true);
  assert.equal(find("[data-reader-shelf-clear]").hidden, true);
  assert.equal(find("[data-reader-shelf-count]").textContent, "");

  type(field, "quartz");
  t.mock.timers.tick(200);
  await until(() => document.querySelectorAll(".reader-shelf__match").length === 1);
  click(find("[data-reader-shelf-clear]"));
  assert.equal(field.value, "");
  assert.equal(find("[data-reader-shelf-results]").hidden, true);
  expectElement(document.activeElement, field);
});

test("changing the query mid-flight aborts the earlier run and never mixes stale results", async (t) => {
  let rejectAborted = 0;
  let releasePhysics!: () => void;
  const slowPhysics = new Promise<void>((resolve) => {
    releasePhysics = resolve;
  });
  let physicsCalls = 0;
  const rawBooks: Record<string, Uint8Array<ArrayBuffer>> = {
    physics: bookBytes("physics"),
    music: bookBytes("music"),
    art: bookBytes("art"),
  };

  await openReader(t, BOOKS.physics.chapters, {
    query: "",
    prepare: () => {
      t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit = {}) => {
        const name = /series-([^/.]+)\.epub$/.exec(new URL(String(input)).pathname)?.[1] ?? "";
        if (name === "physics") {
          physicsCalls += 1;
          if (physicsCalls === 1) {
            await new Promise<void>((resolve, reject) => {
              init.signal?.addEventListener("abort", () => {
                rejectAborted += 1;
                reject(new DOMException("Aborted", "AbortError"));
              });
              void slowPhysics.then(resolve);
            });
          }
        }
        return new Response(rawBooks[name] ?? new Uint8Array());
      });
    },
  });

  const field = find<HTMLInputElement>("[data-reader-shelf-query]");
  type(field, "quartz");
  t.mock.timers.tick(200);
  await settle();
  // Change query before first fetch resolves.
  type(field, "ultramarine");
  t.mock.timers.tick(200);
  releasePhysics();
  await until(() => find("[data-reader-shelf-count]").textContent === "1 match in 1 book");

  assert.equal(rejectAborted, 1);
  assert.deepEqual(textsOf(".reader-shelf__match mark"), ["Ultramarine"]);
});
