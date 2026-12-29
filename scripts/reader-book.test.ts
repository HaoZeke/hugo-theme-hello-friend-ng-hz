// The books that the reader opens: how they are unpacked, and what becomes of their chapters.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { crc32 } from "node:zlib";
import { type Book, loadBook } from "../assets/js/lib/reader/book.ts";
import { mountPlotDownloads, preparePlotPrinting, showPlots } from "../assets/js/lib/reader/plots.ts";
import { collectBookAssets } from "../assets/js/lib/reader/shelf-offline.ts";
import { type Bytes, canUnzip, filesInZip, textInZip, zipWith } from "../assets/js/lib/zip.ts";
import { bookFiles, SIZE_FOLLOWS, type TestChapter, zip } from "./test-support/epub.ts";
import { answerFetches } from "./test-support/network.ts";
import { find, openPage, textsOf, until } from "./test-support/page.ts";

const SITE = "https://example.com";

/** Hands out bytes in small parts, as a slow connection does. Tells how many parts were left. */
function trickle(bytes: Uint8Array<ArrayBuffer>, size = 11) {
  const state = { sent: 0, isCancelled: false };
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>(
    {
      pull(controller) {
        if (state.sent >= bytes.length) return controller.close();
        controller.enqueue(bytes.slice(state.sent, state.sent + size));
        state.sent += size;
      },
      cancel() {
        state.isCancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { state, stream };
}

async function unzip(bytes: Uint8Array<ArrayBuffer>): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for await (const file of filesInZip(trickle(bytes).stream)) files[file.name] = await file.text();
  return files;
}

/** Opens the page of the reader and loads a book with these chapters. */
async function load(t: TestContext, chapters: TestChapter[]): Promise<Book> {
  openPage(t, "", `${SITE}/read/?book=physics`);
  answerFetches(t, () => new Response(zip(bookFiles("Physics &amp; more", chapters))));
  return loadBook(`${SITE}/epub/series-physics.epub`, "physics", new Set([SITE, "https://www.example.org"]));
}

/** The content of a chapter with this text. */
async function chapterWith(t: TestContext, body: string): Promise<Element> {
  const { chapters } = await load(t, [{ post: `${SITE}/posts/heat/`, title: "Heat", body }]);
  const content = chapters[0]?.content.querySelector(".chapter-body");
  assert.ok(content);
  return content;
}

test("an archive is read in the order of its files", async () => {
  const files = { mimetype: "stored as it is", "text/ä.txt": "Grüße ".repeat(100), empty: "" };
  assert.deepEqual(await unzip(zip(files)), files);
  assert.deepEqual(await unzip(zip({})), {});
});

test("whoever has the files that he needs can stop the download", async () => {
  const { state, stream } = trickle(zip({ a: "first", b: "second", c: "third" }));
  for await (const file of filesInZip(stream)) {
    if (file.name === "a") break;
  }
  assert.ok(state.sent < 60, `${state.sent} bytes`);
  assert.equal(state.isCancelled, true);
});

test("an archive that cannot be read says so", async () => {
  const bytes = zip({ a: "first", b: "second" });
  await assert.rejects(unzip(bytes.slice(0, 50)), /ends too early/);
  await assert.rejects(unzip(zip({ a: "first" }, { flags: SIZE_FOLLOWS })), /cannot be read/);
  await assert.rejects(unzip(zip({ a: "first" }, { method: 12 })), /cannot be read/);
});

test("one file of a whole archive can be read, also when a stream has written it", async () => {
  const files = { mimetype: "stored as it is", "text/ä.txt": "Grüße ".repeat(100), empty: "" };
  for (const options of [{}, { flags: SIZE_FOLLOWS }, { comment: "From another program" }]) {
    const archive = zip(files, options);
    for (const [name, text] of Object.entries(files)) assert.equal(await textInZip(archive, name, 1000), text);
    assert.equal(await textInZip(archive, "other", 1000), undefined);
  }
  assert.equal(await textInZip(zip({}), "a", 1000), undefined);
  await assert.rejects(textInZip(new TextEncoder().encode("Not an archive, but long enough for one"), "a", 9));
});

test("a file of an archive that is larger than it may be is not unpacked to its end", async () => {
  const text = "a".repeat(5_000_000);
  const archive = zip({ a: text });
  assert.ok(archive.length < 10_000);
  assert.equal(await textInZip(archive, "a", text.length), text);
  await assert.rejects(textInZip(archive, "a", text.length - 1), /too large/);
});

test("an archive with one file has all that other programs look for", async () => {
  const bytes: Bytes = new Uint8Array(await zipWith("notes.json", "Grüße").arrayBuffer());
  assert.deepEqual(await unzip(bytes), { "notes.json": "Grüße" });
  assert.equal(await textInZip(bytes, "notes.json", 7), "Grüße");
  const view = new DataView(bytes.buffer);
  const list = bytes.length - 22 - 46 - "notes.json".length;
  const numbersAt = (...places: number[]): number[] => places.map((at) => view.getUint32(at, true));
  assert.deepEqual(numbersAt(list + 46, list + 42, bytes.length - 6), [0x65746f6e, 0, list], "note, start and list");
  assert.deepEqual(numbersAt(14, list + 16), [crc32("Grüße"), crc32("Grüße")]);
});

test("an old browser is known by what it cannot unpack", (t) => {
  assert.equal(canUnzip(), true);
  const { DecompressionStream } = globalThis;
  t.after(() => Object.assign(globalThis, { DecompressionStream }));
  Object.assign(globalThis, {
    DecompressionStream: class {
      constructor(format: string) {
        if (format === "deflate-raw") throw new TypeError("Unsupported format");
      }
    },
  });
  assert.equal(canUnzip(), false);
  Object.assign(globalThis, { DecompressionStream: undefined });
  assert.equal(canUnzip(), false);
});

test("a book has a title, authors, chapters and contents", async (t) => {
  const book = await load(t, [
    { post: `${SITE}/posts/heat/`, title: "Heat", body: "<p>Warm.</p>", headings: { "a%20b": "Boil", freeze: "Freeze" } },
    { post: `${SITE}/posts/light/`, title: "Light", body: "<p>Bright.</p>" },
  ]);
  assert.equal(book.title, "Physics & more");
  assert.deepEqual(book.authors, ["Ada Example", "Ben Example"]);
  assert.equal(book.identifier, "urn:example:18");
  assert.equal(book.language, "en-us");
  assert.deepEqual(book.chapters.map(({ name, file, title }) => [name, file, title]), [
    ["heat", "OEBPS/ch01.xhtml", "Heat"],
    ["light", "OEBPS/ch02.xhtml", "Light"],
  ]);
  assert.deepEqual(book.contents, [
    {
      title: "Heat",
      chapter: 0,
      id: "",
      entries: [
        { title: "Boil", chapter: 0, id: "a b", entries: [] },
        { title: "Freeze", chapter: 0, id: "freeze", entries: [] },
      ],
    },
    { title: "Light", chapter: 1, id: "", entries: [] },
  ]);
  assert.equal(book.chapters[0]?.content.getAttribute("lang"), "en-us");
});

test("the download of a book ends before its images", async (t) => {
  openPage(t, "", `${SITE}/read/`);
  const chapters = [{ post: `${SITE}/posts/heat/`, title: "Heat", body: "<p>Warm.</p>" }];
  const images = Array.from({ length: 200 }, (_, index) => `image-${index}.png`);
  const bytes = zip(bookFiles("Physics", chapters, images));
  const { state, stream } = trickle(bytes);
  const requests = answerFetches(t, () => new Response(stream));
  const book = await loadBook(`${SITE}/epub/physics.epub`, "physics", new Set());
  assert.equal(book.chapters.length, 1);
  assert.equal(state.isCancelled, true);
  assert.ok(state.sent < bytes.length / 2, `${state.sent} of ${bytes.length} bytes`);
  assert.equal(requests[0]?.init.cache, "no-cache");
});

test("what has come of a book is enough to open it again", async (t) => {
  openPage(t, "", `${SITE}/read/`);
  const chapters = [
    { post: `${SITE}/posts/heat/`, title: "Heat", body: "<p>Warm.</p>" },
    { post: `${SITE}/posts/light/`, title: "Light", body: "<p>Bright.</p>" },
  ];
  const images = Array.from({ length: 200 }, (_, index) => `image-${index}.png`);
  const bytes = zip(bookFiles("Physics", chapters, images));
  const answers = [new Response(trickle(bytes).stream)];
  answerFetches(t, () => answers.shift() ?? new Response(null, { status: 404 }));
  const open = (): Promise<Book> => loadBook(`${SITE}/epub/physics.epub`, "physics", new Set());
  const first = await open();
  assert.ok(first.text.size < bytes.length / 2, `${first.text.size} of ${bytes.length} bytes`);
  answers.push(new Response(first.text));
  const second = await open();
  const textsIn = ({ chapters }: Book): string[] => chapters.map(({ content }) => content.textContent ?? "");
  assert.deepEqual([second.title, second.contents, textsIn(second)], [first.title, first.contents, textsIn(first)]);
  assert.equal(second.text.size, first.text.size);
});

test("two posts with the same name in different sections are two chapters", async (t) => {
  const { chapters } = await load(t, [
    { post: `${SITE}/posts/heat/`, title: "Heat", body: "" },
    { post: `${SITE}/notes/heat/`, title: "Heat, again", body: '<p><a href="ch01.xhtml">Before</a></p>' },
    { post: `${SITE}/posts/w%C3%A4rme/?a=1#b`, title: "Wärme", body: "" },
  ]);
  assert.deepEqual(chapters.map(({ name }) => name), ["heat", "ch02", "wärme"]);
});

test("a link leads to the page of the reader, to the site or away from it", async (t) => {
  const { chapters } = await load(t, [
    {
      post: `${SITE}/posts/heat/`,
      title: "Heat",
      body: `<p><a href="ch02.xhtml">The next one</a> <a href="ch02.xhtml#a%20b">A part of it</a>
        <a href="#fn:1">1</a> <a href="https://www.example.org/about/?a=1#me">The site</a>
        <a href="https://other.example/">Another site</a> <a href="mailto:ada@example.com">Mail</a>
        <a href="nav.xhtml">Contents</a> <a href="ftp://example.com/">Files</a> <a href="javascript:alert(1)">Script</a></p>`,
    },
    { post: `${SITE}/posts/light/`, title: "Light", body: "" },
  ]);
  const links = [...(chapters[0]?.content.querySelectorAll("a") ?? [])];
  assert.deepEqual(links.map((link) => [link.textContent, link.getAttribute("href")]), [
    ["Open the post", `${SITE}/posts/heat/`],
    ["The next one", "?book=physics&chapter=light"],
    ["A part of it", "?book=physics&chapter=light#a%20b"],
    ["1", "#fn:1"],
    ["The site", `${SITE}/about/?a=1#me`],
    ["Another site", "https://other.example/"],
    ["Mail", "mailto:ada@example.com"],
    ["Contents", null],
    ["Files", null],
    ["Script", null],
  ]);
});

test("the images come from the site, when the reader gets to them", async (t) => {
  const content = await chapterWith(
    t,
    `<img src="images/a.png" data-src="/img/a.png" alt="A" width="4" height="3" />
     <img src="data:image/gif;base64,R0lGODlh" alt="B" /><img src="images/c.png" alt="C" /><img src="images/d.png" />`,
  );
  assert.deepEqual([...content.querySelectorAll("img")].map((image) => image.outerHTML), [
    '<img src="/img/a.png" alt="A" width="4" height="3" loading="lazy" decoding="async">',
    '<img src="data:image/gif;base64,R0lGODlh" alt="B">',
  ]);
  assert.equal(content.textContent?.trim(), "C");
});

test("keeping one book saves the home logo, but no other cover or external image", async (t) => {
  const book = await load(t, [{ post: `${SITE}/posts/heat/`, title: "Heat", body: "<p>Heat.</p>" }]);
  const home = document.createElement("header");
  home.className = "header";
  home.innerHTML = '<a class="logo" href="/"><img src="/home.png" alt="Home"></a>';
  const cover = (name: string): HTMLElement => {
    const item = document.createElement("article");
    item.innerHTML = `<a class="reader-book__cover"><img src="/${name}.png"></a>`;
    return item;
  };
  const chosen = cover("heat");
  document.body.append(home, chosen, cover("light"));
  assert.deepEqual(collectBookAssets(book, chosen).images.sort(), [`${SITE}/heat.png`, `${SITE}/home.png`]);
  home.querySelector("img")?.setAttribute("src", "https://other.example/home.png");
  assert.deepEqual(collectBookAssets(book, chosen).images, [`${SITE}/heat.png`]);
});

test("the plot, its link and the offline shelf use both drawings of a chapter", async (t) => {
  const plot = '<img src="images/day.png" data-src="/day.png" alt="Exchange" />';
  const picture = `<picture><source media="(prefers-color-scheme: dark)" srcset="images/night.png" />${plot}</picture>`;
  const body = [plot, picture]
    .map(
      (image) =>
        `<figure data-plot-pair=""><a href="${SITE}/day.webp" data-light="/day.webp" data-dark="/night.webp">` +
        `${image}</a><figcaption>Five atoms.</figcaption></figure>`,
    )
    .join("");
  const book = await load(t, [{ post: `${SITE}/posts/heat/`, title: "Heat", body }]);
  const chapter = book.chapters[0]?.content;
  assert.ok(chapter);
  const screen = document.importNode(chapter, true);
  for (const theme of ["dark", "light", "dark"] as const) {
    showPlots(screen, theme);
    const expected = `${SITE}/${theme === "dark" ? "night" : "day"}.webp`;
    const links = [...screen.querySelectorAll("figure a")];
    assert.equal(links.length, 2);
    for (const link of links) {
      assert.equal(link.getAttribute("href"), expected);
      assert.equal(link.querySelector("img")?.getAttribute("src"), expected);
      assert.equal(link.querySelector("img")?.getAttribute("alt"), "Exchange");
      assert.equal(link.querySelector("source"), null);
    }
  }
  assert.equal(chapter.querySelector("figure img")?.getAttribute("src"), `${SITE}/day.webp`);
  const { images } = collectBookAssets(book, document.body);
  assert.deepEqual(images.sort(), [`${SITE}/day.webp`, `${SITE}/night.webp`]);
});

test("a print source keeps light paper independent of the screen, including in an old book", async (t) => {
  const image = '<img src="images/day.png" data-src="/day.png" alt="Heat" />';
  const body = [image, `<picture>${image}</picture>`]
    .map((tag) => `<figure data-plot-pair=""><a data-light="/day.png" data-dark="/night.png">${tag}</a></figure>`)
    .join("");
  const chapter = await chapterWith(t, body);
  const article = document.importNode(chapter, true);
  showPlots(article, "dark");
  preparePlotPrinting(article);
  preparePlotPrinting(article);
  assert.equal(article.querySelectorAll("picture").length, 2);
  assert.equal(article.querySelectorAll("source").length, 2);
  for (const source of article.querySelectorAll('picture > source[media="print"]')) {
    assert.equal(source.getAttribute("srcset"), `${SITE}/day.png`);
    assert.equal(source.nextElementSibling?.getAttribute("src"), `${SITE}/night.png`);
  }
  showPlots(article, "light");
  assert.equal(article.querySelectorAll(`picture > source[media="print"][srcset="${SITE}/day.png"]`).length, 2);
  assert.equal(article.querySelectorAll(`img[src="${SITE}/day.png"]`).length, 2);
});

test("the PNG download follows the drawing and the link to its data stays put", async (t) => {
  const body = `<figure data-plot-pair="">
    <a href="/day.webp" data-light="/day.webp" data-dark="/night.webp">
      <img src="images/day.png" data-src="/day.webp" alt="Heat" />
    </a>
    <figcaption><small class="figure-links">
      <a href="${SITE}/data/">Data</a>
      <a href="/day.png" data-light="/day.png" data-dark="/night.png">PNG</a>
    </small></figcaption>
  </figure>`;
  const book = await load(t, [{ post: `${SITE}/posts/heat/`, title: "Heat", body }]);
  const chapter = book.chapters[0]?.content;
  assert.ok(chapter);
  const screen = document.importNode(chapter, true);
  for (const theme of ["dark", "light"] as const) {
    showPlots(screen, theme);
    const name = theme === "dark" ? "night" : "day";
    assert.equal(screen.querySelector("img")?.getAttribute("src"), `${SITE}/${name}.webp`);
    assert.equal(screen.querySelector("a[download]")?.getAttribute("href"), `${SITE}/${name}.png`);
    assert.equal(screen.querySelector("figcaption a")?.getAttribute("href"), `${SITE}/data/`);
  }
  const { images } = collectBookAssets(book, document.body);
  assert.deepEqual(images.sort(), ["day.png", "day.webp", "night.png", "night.webp"].map((file) => `${SITE}/${file}`));
});

test("a saved PNG downloads with the name and bytes of the drawing on screen", async (t) => {
  openPage(
    t,
    '<figure data-plot-pair><figcaption class="figure-links">' +
      '<a data-light="/day.png" data-dark="/night.png" href="/day.png" download>PNG</a></figcaption></figure>',
  );
  t.mock.timers.enable({ apis: ["setTimeout"] });
  Object.defineProperty(navigator, "serviceWorker", { value: { controller: {} }, configurable: true });
  const files: Blob[] = [];
  const names: string[] = [];
  t.mock.method(URL, "createObjectURL", (file: Blob) => {
    files.push(file);
    return `blob:${SITE}/drawing`;
  });
  Object.assign(window.HTMLAnchorElement.prototype, {
    click(this: HTMLAnchorElement): void {
      names.push(this.download);
    },
  });
  const requests = answerFetches(t, (url) => new Response(url.pathname, { headers: { "Content-Type": "image/png" } }));
  const controller = new AbortController();
  mountPlotDownloads(document.body, controller.signal);
  const link = find<HTMLAnchorElement>("a");
  const press = () => link.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  showPlots(document.body, "dark");
  assert.equal(press(), false);
  await until(() => names.length === 1);
  assert.deepEqual(names, ["night.png"]);
  assert.equal(await files[0]?.text(), "/night.png");
  assert.equal(link.href, `${SITE}/night.png`);
  link.href = "https://other.example/elsewhere.png";
  assert.equal(press(), true);
  controller.abort();
  showPlots(document.body, "light");
  assert.equal(press(), true);
  assert.deepEqual(requests.map(({ url }) => url), [`${SITE}/night.png`]);
});

test("a plot keeps its usual picture when the second drawing is on another site", async (t) => {
  const content = await chapterWith(
    t,
    `<figure data-plot-pair=""><a data-light="/day.png" data-dark="https://other.example/night.png" href="${SITE}/day.png">
       <img src="images/day.png" data-src="/day.png" alt="Heat" />
     </a></figure>`,
  );
  showPlots(content, "dark");
  assert.equal(content.querySelector("img")?.getAttribute("src"), "/day.png");
  assert.equal(content.querySelector("a")?.getAttribute("href"), `${SITE}/day.png`);
});

test("nothing stands between a heading and its text, not even the mark of a place", async (t) => {
  const content = await chapterWith(
    t,
    `<h2>Heat</h2><p><span id="old-name"></span></p><h3>Fire</h3><p><a id="map"></a></p><figure>Map</figure>
     <p><a id="other"></a></p><figure id="plan">Plan</figure><p><a id="a"></a><a id="b"></a></p><figure>Two</figure>
     <p>Hot <span id="here"></span></p><p><img src="data:," alt="" /></p><p><span id="end"></span></p>`,
  );
  assert.deepEqual([...content.children].map(({ outerHTML }) => outerHTML), [
    "<h2>Heat</h2>",
    '<h3><span id="old-name"></span>Fire</h3>',
    '<figure id="map">Map</figure>',
    '<p><a id="other"></a></p>',
    '<figure id="plan">Plan</figure>',
    '<p><a id="a"></a><a id="b"></a></p>',
    "<figure>Two</figure>",
    '<p>Hot <span id="here"></span></p>',
    '<p><img src="data:," alt=""></p>',
    '<p><span id="end"></span></p>',
  ]);
});

test("every formula in the text gets an element of its own", async (t) => {
  const formulas = [
    "\\(a \\lt b\\)",
    "\\[\\begin{pmatrix} 1\\\\[2pt] 2 \\end{pmatrix}\\]",
    "$$c\n= d$$",
    "\\begin{align*} e &amp;= f \\end{align*}",
    "\\eqref{eq:1}",
  ];
  const content = await chapterWith(
    t,
    `<p>It costs $5, not $6: ${formulas.join(" and ")}.</p><p><code>\\(g\\)</code></p><pre><code><span>$$h$$</span></code></pre>`,
  );
  const found = [...content.querySelectorAll<HTMLElement>(".reader-tex")];
  const expected = formulas.map((formula) => formula.replace("&amp;", "&"));
  assert.deepEqual(found.map(({ textContent }) => textContent), expected);
  assert.deepEqual(found.map((formula) => formula.getAttribute("data-tex")), expected);
  assert.equal(textsOf("p", content)[0], `It costs $5, not $6: ${expected.join(" and ")}.`);
});

test("a formula in a line gets one element with what belongs to it", async (t) => {
  const texts = [
    "Heat (\\(a\\)), the \\(n\\)th part of\u00a0\\(b\\) and \\(c\\)1.",
    "By \\eqref{e}, \\(d\\) is \\(f\\)-like: \\[g\\].",
  ];
  const content = await chapterWith(
    t,
    `<p>${texts[0]?.replace("1.", '<span class="footnote-tie"><sup>1</sup>.</span>')}</p><p>${texts[1]}</p>`,
  );
  assert.deepEqual(textsOf(".formula-tie", content), [
    "(\\(a\\)),",
    "\\(n\\)th",
    "\u00a0\\(b\\)",
    "\\(c\\)1.",
    "\\eqref{e},",
    "\\(f\\)-",
  ]);
  assert.deepEqual(textsOf("p", content), texts);
});

test("the numbers of the lines stand where the styles of the site put them", async (t) => {
  const content = await chapterWith(
    t,
    `<pre><code><span class="line"><span class="ln">1</span>  <span class="cl">if x:
</span></span><span class="line"><span class="ln">2</span>  <span class="cl">  y()
</span></span></code></pre>`,
  );
  assert.equal(content.querySelector("code")?.textContent, "1if x:\n2  y()\n");
  assert.equal(content.querySelectorAll(".line.line--numbered").length, 2);
});

/** A listing with a line for each number, which says how many letters the line has. */
const listingWith = (...lines: number[]): string => {
  const code = lines.map((letters) => `<span class="line">${"x".repeat(letters)}\n</span>`).join("");
  return `<div class="code-block"><pre><code>${code}</code></pre></div>`;
};

test("a listing says how many rows it needs in a narrow column", async (t) => {
  const content = await chapterWith(t, listingWith(12) + listingWith(40, 0, 41, 100));
  const listings = [...content.querySelectorAll(".code-block")];
  assert.deepEqual(listings.map((listing) => listing.getAttribute("data-rows")), ["1", "7"]);
});

test("an empty element keeps room for the start of a quote or a note, also of the quote below a title", async (t) => {
  const note = `<div class="alert"><blockquote>Of heat</blockquote>${listingWith(9)}</div>`;
  const content = await chapterWith(
    t,
    `<blockquote><p>One</p><blockquote>Two</blockquote></blockquote>${note}<p>Three</p>
     <details class="sidenote"><summary>Four</summary>${note}</details><div><blockquote>Five</blockquote></div>`,
  );
  const nextTo = (room: Element): string => {
    const next = room.nextElementSibling;
    return `${next?.localName}.${next?.className}`;
  };
  const rooms = [...(content.parentElement?.querySelectorAll(".reader__room") ?? [])];
  assert.deepEqual(rooms.map(nextTo), [
    "div.chapter-body",
    "blockquote.",
    "div.alert",
    "div.code-block",
    "details.sidenote",
    "div.alert",
    "div.code-block",
    "div.",
  ]);
  assert.equal(content.previousElementSibling, rooms[0]);
  assert.equal(rooms[0]?.previousElementSibling?.className, "chapter-header");
});

test("an empty element keeps room for the start of a listing, unless nothing stands above that", async (t) => {
  const short = listingWith(9);
  const wrapped = listingWith(9, 9, 60);
  const long = listingWith(9, 9, 9, 9, 9);
  const fold = `<details><summary>Four</summary><div>${wrapped}</div></details>`;
  const content = await chapterWith(
    t,
    `<div>${long}</div><p>One</p>${wrapped}<h2>Two</h2>${short}${long}<ul><li>Three ${short}</li></ul>${fold}`,
  );
  const found = [...content.querySelectorAll(".reader__room")].map((room) => {
    const next = room.nextElementSibling;
    const listing = next?.matches(".code-block") ? next : next?.firstElementChild;
    return [room.previousElementSibling?.localName, next?.className, listing?.getAttribute("data-rows")];
  });
  assert.deepEqual(found, [
    ["p", "code-block", "4"],
    ["h2", "code-block", "1"],
    ["div", "code-block", "5"],
    [undefined, "code-block", "1"],
    ["summary", "", "4"],
  ]);
});

test("a server that does not answer is named as the reason", async (t) => {
  openPage(t, "", `${SITE}/read/`);
  answerFetches(t, () => Promise.reject(new TypeError("Failed to fetch")));
  await assert.rejects(loadBook(`${SITE}/epub/physics.epub`, "physics", new Set()), /could not be reached/);
});

test("what is not a complete book is refused", async (t) => {
  openPage(t, "", `${SITE}/read/`);
  const files = bookFiles("Physics", [{ post: `${SITE}/posts/heat/`, title: "Heat", body: "" }]);
  const answers: [Response, RegExp][] = [
    [new Response("Not found", { status: 404 }), /answered with 404/],
    [new Response("<!DOCTYPE html><title>Another page of this site</title>"), /not a complete book/],
    [new Response(zip({ ...files, "OEBPS/ch01.xhtml": "<p>Open" })), /damaged/],
    [new Response(zip({ mimetype: "application/epub+zip" })), /not a complete book/],
  ];
  const requests = answerFetches(t, () => answers[requests.length - 1]?.[0] ?? Response.error());
  for (const [, message] of answers) {
    await assert.rejects(loadBook(`${SITE}/epub/physics.epub`, "physics", new Set()), message);
  }
});
