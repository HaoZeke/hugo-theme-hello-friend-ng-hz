// Previews of what the links of an article lead to, for the mouse and for the keyboard.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { answerFetches } from "./test-support/network.ts";
import { click, comeBack, find, openPage, press, resize, settle } from "./test-support/page.ts";
import { addPopovers } from "./test-support/popover.ts";

const ARTICLE = `
  <article><div class="post-content">
    <p><a id="page" href="/posts/ice/">Ice</a> can <a id="part" href="/posts/ice/#melting">melt</a>.</p>
  </div></article>
  <dialog><input type="checkbox" id="link-previews-enabled" checked></dialog>`;

/** A heading as the theme renders it, beside the link to it. */
const heading = (id: string, text: string, level = 2): string => {
  const link = `<a class="heading-anchor" href="#${id}"></a>`;
  return `<div class="heading-line"><h${level} id="${id}">${text}</h${level}>${link}</div>`;
};

const ICE = `
  <main class="post"><article>
    <h1>Ice</h1>
    <div class="byline">
      <time class="dt-published">2 January 2026</time> <span class="reading-time">3 minutes</span>
    </div>
    <div class="post-content">
      <p>Ice floats.</p>
      ${heading("melting", "Melting")}
      <p data-snapper-done>At 273 K<sup id="fnref:1"><a href="#fn:1">1</a></sup>, see
        <a href="#table--points">Table 1</a>. <span class="snapper-br"></span>It melts
        fast&nbsp;<span class="footnote-tie"><sup id="fnref:2"><a href="#fn:2">2</a></sup>.</span></p>
      ${heading("salt", "With salt", 3)}
      <p>Lower. <img src="salt.png" role="button" tabindex="0"></p>
      <h2 id="numbers">Numbers</h2>
      <p><a id="table--points"></a></p>
      <div class="table-caption">Table 1</div>
      <table><tbody><tr><td>Ice</td><td>273 K</td></tr></tbody></table>
      <p><a id="figure--cube"></a></p>
      <figure><img src="/cube.png"></figure>
      <p><a id="code-snippet--melt"></a></p>
      <div class="highlight"><button>Copy</button><pre tabindex="0"><code>melt(ice)</code></pre></div>
      <div class="src-block-caption">Code Snippet 1</div>
      <ul><li id="cold">It is <b id="very">very</b> cold.</li></ul>
      <p><a id="slippery"></a></p>
      ${heading("skating", "Skating")}
      <p>A skate melts it.</p>
      ${heading("references", "References")}
      <div class="references"><div id="ref-pauling" class="csl-entry">Pauling, L. 1935.</div></div>
    </div>
  </article></main>`;

/** What a preview says about the start of that page. */
const START_OF_ICE = {
  place: "On this site",
  title: "Ice",
  details: "2 January 2026 · 3 minutes",
  content: "<p>How it melts.</p>",
};

/** The list of a series with this many parts. */
const seriesOf = (length: number): string => {
  const parts = Array.from({ length }, (_, at) => `<a class="series-part"><span>Part ${at + 1}</span></a>`);
  return `<main class="posts"><h1>Water #</h1><p class="series-summary">${length} parts</p>${parts.join("")}</main>`;
};

const describedAs = (text: string): string => `<meta property="og:description" content="${text}">`;

const CHECKSUM = `sha256-${"a".repeat(43)}=`;

/** The other pages of the site. */
const PAGES: Record<string, string> = {
  "/posts/ice/": describedAs("How it melts.") + ICE,
  "/posts/sums/":
    `${describedAs("How to add.")}<main class="post"><h1>Sums</h1><div class="post-content">` +
    '<p id="sum">It is \\(a + b\\).</p><p id="code">It is <code>\\(a + b\\)</code>.</p></div></main>',
  "/posts/drawn/":
    `<link id="formula-styles" rel="stylesheet" href="../../css/formulas.css" integrity="${CHECKSUM}">` +
    `${describedAs("How to draw.")}<main class="post"><h1>Drawn</h1><div class="post-content">` +
    '<p id="sum">It is <mjx-container>a + b</mjx-container>.</p><p id="text">It is drawn.</p></div></main>',
  "/series/water/": seriesOf(7),
  "/series/short/": seriesOf(2),
  "/posts/": '<main class="posts"><h1>Posts</h1><a class="archive-title">Ice</a><nav class="navPagi"></nav></main>',
  "/about/": `${describedAs("Who we are.")}<main class="posts"><h1>About</h1></main>`,
  "/bare/": '<main class="post"><h1>Bare</h1></main>',
  "/old/ice/": '<meta http-equiv="refresh" content="0; url=https://published.example/posts/ice/">',
};

/** The file of the site with what the build knows of pages of other sites. */
const OTHER_SITES_FILE = "/link-previews/1.json";
const OTHER_SITES = {
  "https://www.ice.example/a?b=1&c=2": {
    title: "The <i>entropy</i> of ice",
    details: "L. Pauling · 1935",
    text: "Why it is > 0.",
    lang: "de",
  },
  "https://ice.example/short": { title: "Short" },
  "https://ice.example/untitled": { text: "Without a title." },
};

interface Setup {
  markup?: string;
  /** The file with previews of links to other sites. */
  otherSites?: string;
  /** What the reader has chosen before. */
  stored?: "on" | "off";
  answer?: (url: URL) => Response;
}

const pageAt = ({ pathname }: URL): Response => {
  if (pathname === OTHER_SITES_FILE) return Response.json(OTHER_SITES);
  const page = PAGES[pathname];
  const init = { status: page ? 200 : 404, headers: { "content-type": "text/html; charset=utf-8" } };
  return new Response(`<!doctype html><html lang="en">${page ?? ""}`, init);
};

/** Opens an article with links. The timers stand still until the test lets time pass. */
async function openArticle(t: TestContext, setup: Setup = {}) {
  const { markup = ARTICLE, otherSites = "", stored, answer = pageAt } = setup;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = `${markup}<script data-other-sites="${otherSites}"></script>`;
  const { run } = openPage(t, page, "https://example.com/posts/trip/");
  Object.defineProperty(document, "currentScript", { value: find("script"), configurable: true });
  if (stored) localStorage.setItem("hf-link-previews", stored);
  const openPopover = addPopovers(t);
  const requests = answerFetches(t, answer);
  await run("link-previews.ts");

  const pass = async (time: number): Promise<void> => {
    t.mock.timers.tick(time);
    await settle();
  };
  return {
    pass,
    /** Moves the mouse onto a link, and keeps it there until a preview would open. */
    rest: async (link: Element, at: PointerEventInit = {}): Promise<void> => {
      move(link, at);
      await pass(120);
      await pass(280);
    },
    /** What the open preview says. Undefined when none is open. */
    preview: () => {
      const box = openPopover();
      const part = (name: string) => box?.querySelector(`.link-preview__${name}`);
      return (
        box && {
          place: part("place")?.textContent ?? "",
          title: part("title")?.textContent ?? "",
          details: part("details")?.textContent ?? "",
          content: part("content")?.innerHTML.replace(/\s+/g, " ").trim() ?? "",
        }
      );
    },
    /** The paths of the pages that were loaded. */
    loaded: () => requests.map(({ url }) => new URL(url).pathname),
  };
}

function move(element: Element, init: PointerEventInit = {}): void {
  element.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", bubbles: true, ...init }));
}

/** Gives an element its place in the window, which is 768 pixels high. */
function put(element: Element, rect: Partial<DOMRect>): void {
  element.getBoundingClientRect = () => rect as DOMRect;
}

const setting = () => find<HTMLInputElement>("#link-previews-enabled");
const message = () => find('[role="status"]').textContent;

const linkTo = (address: string): string => `<a href="${address}">A link</a>`;
const articleWith = (content: string): string => `<div class="post-content">${content}</div>`;
/** The link in the article. A preview can have one to the same address. */
const articleLink = (address: string) => find(`body > .post-content > [href="${address}"]`);

test("the mouse shows the start of another page after a moment", async (t) => {
  const { pass, preview, loaded } = await openArticle(t);
  const link = find("#page");
  move(link);
  await pass(119);
  assert.deepEqual(loaded(), []);
  await pass(1);
  assert.deepEqual(loaded(), ["/posts/ice/"]);
  await pass(279);
  assert.equal(preview(), undefined);
  await pass(1);
  assert.deepEqual(preview(), START_OF_ICE);
  assert.equal(find(".link-preview__text").lang, "en");
  assert.equal(link.getAttribute("aria-details"), "link-preview");
});

test("a mouse that only passes over a link loads nothing", async (t) => {
  const { pass, preview, loaded } = await openArticle(t);
  move(find("#page"));
  await pass(100);
  move(document.body);
  await pass(1000);
  assert.deepEqual(loaded(), []);

  move(find("#page"));
  await pass(120);
  document.documentElement.dispatchEvent(new PointerEvent("pointerleave"));
  await pass(1000);
  assert.equal(preview(), undefined);
});

test("a preview stays while the mouse is on it, and closes a moment after it has left", async (t) => {
  const { pass, rest, preview } = await openArticle(t);
  const link = find("#page");
  await rest(link);
  move(document.body);
  await pass(200);
  move(find(".link-preview__title"));
  await pass(1000);
  assert.deepEqual(preview(), START_OF_ICE);

  move(document.body);
  await pass(279);
  assert.deepEqual(preview(), START_OF_ICE);
  await pass(1);
  assert.equal(preview(), undefined);
  assert.equal(link.hasAttribute("aria-details"), false);
});

test("a link that the mouse crosses on its way to the preview gets none", async (t) => {
  const { pass, rest, preview } = await openArticle(t);
  await rest(find("#page"));
  move(find("#part"));
  await pass(120);
  move(find("#link-preview"));
  await pass(1000);
  assert.deepEqual(preview(), START_OF_ICE);
});

test("the preview of another link takes the place of the open one, and a page loads only once", async (t) => {
  const { rest, preview, loaded } = await openArticle(t);
  await rest(find("#page"));
  await rest(find("#part"));
  assert.equal(preview()?.title, "Melting");
  assert.deepEqual(loaded(), ["/posts/ice/"]);
  assert.equal(find("[aria-details]").id, "part");
});

test("a link to a part of a page shows that part, without what belongs to its page only", async (t) => {
  const parts: Record<string, Partial<typeof START_OF_ICE>> = {
    melting: {
      title: "Melting",
      details: "Ice",
      content:
        '<p>At 273 K, see <a href="https://example.com/posts/ice/#table--points">Table 1</a>. ' +
        'It melts fast<span class="footnote-tie">.</span></p>' +
        '<h3>With salt</h3><p>Lower. <img src="https://example.com/posts/ice/salt.png"></p>',
    },
    "table--points": {
      content:
        '<div class="table-caption">Table 1</div>' +
        "<table><tbody><tr><td>Ice</td><td>273 K</td></tr></tbody></table>",
    },
    "figure--cube": { content: '<figure><img src="https://example.com/cube.png"></figure>' },
    "code-snippet--melt": {
      content:
        '<div class="highlight"><pre><code>melt(ice)</code></pre></div>' +
        '<div class="src-block-caption">Code Snippet 1</div>',
    },
    cold: { content: "It is <b>very</b> cold." },
    very: { content: "It is <b>very</b> cold." },
    slippery: { title: "Skating", details: "Ice", content: "<p>A skate melts it.</p>" },
    "ref-pauling": { content: '<div class="csl-entry">Pauling, L. 1935.</div>' },
    references: START_OF_ICE, // Of a whole bibliography, nothing is shown.
    "no-such-part": START_OF_ICE,
  };
  const markup = articleWith(Object.keys(parts).map((id) => linkTo(`/posts/ice/#${id}`)).join(""));
  const { rest, preview } = await openArticle(t, { markup });
  for (const [id, part] of Object.entries(parts)) {
    await rest(articleLink(`/posts/ice/#${id}`));
    assert.deepEqual(preview(), { place: "On this site", title: "Ice", details: "", ...part }, id);
  }
});

test("a link to a list shows its first entries", async (t) => {
  const itemsOf = (...items: string[]): string => `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;
  const lists: Record<string, Partial<typeof START_OF_ICE>> = {
    "/series/water/": {
      title: "Water",
      details: "7 parts",
      content: itemsOf("Part 1", "Part 2", "Part 3", "Part 4", "Part 5", "and 2 more"),
    },
    "/series/short/": { title: "Water", details: "2 parts", content: itemsOf("Part 1", "Part 2") },
    "/posts/": { title: "Posts", content: itemsOf("Ice", "and more") },
    "/about/": { title: "About", content: "<p>Who we are.</p>" },
  };
  const { rest, preview } = await openArticle(t, { markup: articleWith(Object.keys(lists).map(linkTo).join("")) });
  for (const [address, list] of Object.entries(lists)) {
    await rest(articleLink(address));
    assert.deepEqual(preview(), { place: "On this site", details: "", ...list }, address);
  }
});

test("the old address of a page shows the page, also on a copy of the site", async (t) => {
  const old = "https://published.example/old/ice/";
  const markup = `<link rel="canonical" href="https://published.example/posts/trip/">${articleWith(linkTo(old))}`;
  const { rest, preview, loaded } = await openArticle(t, { markup });
  await rest(articleLink(old));
  assert.deepEqual(preview(), START_OF_ICE);
  assert.deepEqual(loaded(), ["/old/ice/", "/posts/ice/"]);
});

test("a formula in TeX is shown from this page only, where it is set", async (t) => {
  const markup = articleWith(
    `${["/posts/sums/#sum", "/posts/sums/#code", "#own"].map(linkTo).join("")}<p id="own">It is \\(a - b\\).</p>`,
  );
  const { rest, preview } = await openArticle(t, { markup });
  await rest(articleLink("/posts/sums/#sum"));
  assert.equal(preview()?.content, "<p>How to add.</p>");
  await rest(articleLink("/posts/sums/#code"));
  assert.equal(preview()?.content, "<p>It is <code>\\(a + b\\)</code>.</p>");
  put(find("#own"), { top: 2000, bottom: 2020 });
  await rest(articleLink("#own"));
  assert.equal(preview()?.content, "<p>It is \\(a - b\\).</p>");
});

test("a formula that was drawn with the site is shown from any page, once its styles are here", async (t) => {
  const markup = articleWith(["/posts/drawn/#sum", "/posts/drawn/#text"].map(linkTo).join(""));
  const { pass, rest, preview } = await openArticle(t, { markup });
  const files: HTMLLinkElement[] = [];
  document.head.prepend = (file) => void files.push(file as HTMLLinkElement);
  /** Opens the preview anew, and says how the file with the styles ends. */
  const show = async (end?: "load" | "error"): Promise<string | undefined> => {
    move(document.body);
    await pass(280);
    await rest(articleLink("/posts/drawn/#sum"));
    if (end) {
      assert.equal(preview(), undefined);
      files.at(-1)?.dispatchEvent(new Event(end));
      await settle();
    }
    return preview()?.content;
  };
  const formula = "<p>It is <mjx-container>a + b</mjx-container>.</p>";

  await rest(articleLink("/posts/drawn/#text"));
  assert.deepEqual([preview()?.content, files.length], ["<p>It is drawn.</p>", 0]);
  assert.equal(await show("error"), "<p>How to draw.</p>");
  assert.equal(await show("load"), formula);
  assert.deepEqual(
    files.map((file) => [file.href, file.getAttribute("integrity")]),
    Array(2).fill(["https://example.com/css/formulas.css", CHECKSUM]),
  );
  Object.defineProperty(document, "styleSheets", { value: [{ href: files[0]?.href }] });
  assert.equal(await show(), formula);
  assert.equal(files.length, 2);
});

test("a link within the page has a preview only while its target is out of view", async (t) => {
  const markup = articleWith(`${linkTo("#end")}${heading("end", "The end")}<p>We went home.</p>`);
  const { pass, rest, preview, loaded } = await openArticle(t, { markup });
  const [title, text] = [find("#end"), find(".heading-line + p")];
  const end = { place: "On this page", title: "The end", details: "", content: "<p>We went home.</p>" };
  const places: [top: number, bottom: number, isShown: boolean][] = [
    [100, 400, false],
    [100, 5000, false], // A half of the window is enough of a long section.
    [600, 900, true],
    [2000, 2100, true],
    [-300, 100, true],
  ];
  for (const [top, bottom, isShown] of places) {
    put(title, { top, bottom: top + 30 });
    put(text, { top: top + 30, bottom });
    await rest(articleLink("#end"));
    assert.deepEqual(preview(), isShown ? end : undefined, `${top} to ${bottom}`);
    move(document.body);
    await pass(280);
  }
  assert.deepEqual(loaded(), []);
});

test("a link to another site shows what the build knows of it, and nobody else is asked", async (t) => {
  const entropy = {
    place: "ice.example",
    title: "The <i>entropy</i> of ice",
    details: "L. Pauling · 1935",
    content: "<p>Why it is &gt; 0.</p>",
  };
  const links: [address: string, preview: typeof entropy | undefined, lang?: string][] = [
    ["https://www.ice.example/a?b=1&c=2", entropy, "de"],
    ["https://ice.example/short", { place: "ice.example", title: "Short", details: "", content: "" }, ""],
    ["https://www.ice.example/a?b=1&c=2#part", entropy, "de"],
    ["https://ice.example/untitled", undefined],
    ["https://ice.example/unknown", undefined],
  ];
  const withoutPreview = `<span data-no-preview>${linkTo("https://ice.example/short")}</span>`;
  const markup = articleWith(links.map(([address]) => linkTo(address)).join("") + withoutPreview);
  const { rest, preview, loaded } = await openArticle(t, { markup, otherSites: OTHER_SITES_FILE });
  for (const [address, wanted, lang] of links) {
    await rest(articleLink(address));
    assert.deepEqual(preview(), wanted, address);
    if (wanted) assert.equal(find(".link-preview__text").lang, lang, address);
  }
  await rest(find("[data-no-preview] a"));
  assert.equal(preview(), undefined);
  assert.deepEqual(loaded(), [OTHER_SITES_FILE]);
});

test("tools of the page, files and other sites have no previews", async (t) => {
  const links = [
    '<a class="footnote-ref" href="/posts/ice/">1</a>',
    '<a class="heading-anchor" href="/posts/ice/">#</a>',
    '<a download href="/posts/ice/">Ice</a>',
    '<a href="/posts/ice/"></a>',
    '<pre><a href="/posts/ice/">Ice</a></pre>',
    '<p data-no-preview><a href="/posts/ice/">Ice</a></p>',
    ...["/ice.pdf", "https://other.example/", "mailto:me@example.com", "/posts/trip/", "#nowhere"].map(linkTo),
  ];
  const outside = linkTo("/posts/ice/");
  const { rest, preview, loaded } = await openArticle(t, { markup: articleWith(links.join("")) + outside });
  for (const link of document.querySelectorAll("a")) {
    await rest(link);
    assert.equal(preview(), undefined, link.outerHTML);
  }
  assert.deepEqual(loaded(), []);
});

test("Escape closes a preview, which comes back when the mouse does", async (t) => {
  const { pass, rest, preview } = await openArticle(t);
  const link = find("#page");
  assert.equal(press(document.body, "Escape").defaultPrevented, false);
  await rest(link);
  assert.equal(press(document.body, "Escape").defaultPrevented, true);
  assert.equal(preview(), undefined);
  await rest(link);
  assert.equal(preview(), undefined, "The mouse has only moved on the link");
  move(document.body);
  await pass(280);
  await rest(link);
  assert.deepEqual(preview(), START_OF_ICE);
});

test("a press, a scroll and a visit to another page close a preview", async (t) => {
  const { rest, preview } = await openArticle(t);
  const link = find("#page");
  const actions = [
    () => link.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })),
    () => window.dispatchEvent(new Event("scroll")),
    () => window.dispatchEvent(new Event("resize")),
    comeBack,
  ];
  for (const [at, act] of actions.entries()) {
    move(document.body);
    await rest(link);
    assert.deepEqual(preview(), START_OF_ICE, `Before action ${at}`);
    act();
    assert.equal(preview(), undefined, `After action ${at}`);
  }

  await rest(link);
  find(".link-preview__text").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  assert.deepEqual(preview(), START_OF_ICE, "A press on the preview itself can select its text");
});

test("a finger, and a mouse that selects text, open nothing", async (t) => {
  const { rest, loaded } = await openArticle(t);
  await rest(find("#page"), { pointerType: "touch" });
  await rest(find("#page"), { buttons: 1 });
  assert.deepEqual(loaded(), []);
});

test("the keyboard shows a preview after a longer moment, and the focus stays on the link", async (t) => {
  const { pass, preview } = await openArticle(t);
  const [first, second] = [find("#page"), find("#part")];
  first.focus();
  await pass(120);
  await pass(679);
  assert.equal(preview(), undefined);
  await pass(1);
  assert.deepEqual(preview(), START_OF_ICE);
  assert.equal(document.activeElement, first);
  move(document.body);
  await pass(1000);
  assert.deepEqual(preview(), START_OF_ICE, "The mouse was not what has opened it");

  second.focus();
  assert.equal(preview(), undefined);
  window.dispatchEvent(new Event("scroll")); // The browser brings the link into view.
  await pass(120);
  await pass(680);
  assert.equal(preview()?.title, "Melting");
  window.dispatchEvent(new Event("scroll"));
  assert.equal(preview(), undefined);
});

test("the reader can turn the previews off in one of them, and on again with the switch", async (t) => {
  const { pass, rest, preview, loaded } = await openArticle(t);
  await rest(find("#page"));
  click(find(".link-preview__off"));
  await settle();
  assert.equal(preview(), undefined);
  assert.equal(setting().checked, false);
  assert.equal(localStorage.getItem("hf-link-previews"), "off");
  assert.equal(message(), "Link previews are off. Press L to turn them on again.");
  await pass(5000);
  assert.equal(message(), "");
  await rest(find("#part"));
  assert.equal(preview(), undefined);

  click(setting());
  await settle();
  assert.equal(message(), "Link previews are on.");
  await rest(find("#page"));
  assert.deepEqual(preview(), START_OF_ICE);
  assert.deepEqual(loaded(), ["/posts/ice/"]);
});

test("a reader without single keys is told about the switch", async (t) => {
  await openArticle(t);
  document.documentElement.dataset.singleKeyShortcuts = "off";
  click(setting());
  await settle();
  assert.equal(message(), "Link previews are off. The list of keyboard shortcuts has a switch for them.");
});

test("there is no message while the switch itself is in view", async (t) => {
  await openArticle(t);
  find<HTMLDialogElement>("dialog").open = true;
  click(setting());
  await settle();
  assert.equal(message(), "");
  assert.equal(localStorage.getItem("hf-link-previews"), "off");
});

test("the choice holds on the next page, and follows other tabs", async (t) => {
  const { rest, preview } = await openArticle(t, { stored: "off" });
  assert.equal(setting().checked, false);
  await rest(find("#page"));
  assert.equal(preview(), undefined);

  localStorage.setItem("hf-link-previews", "on");
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "hf-link-previews" }));
  assert.equal(setting().checked, true);
  await rest(find("#part"));
  assert.equal(preview()?.title, "Melting");

  localStorage.setItem("hf-link-previews", "off");
  comeBack();
  assert.equal(setting().checked, false);
});

test("a preview has no button to turn them off on a site without the switch", async (t) => {
  const { rest, preview } = await openArticle(t, { markup: articleWith(linkTo("/posts/ice/")) });
  await rest(articleLink("/posts/ice/"));
  assert.deepEqual(preview(), START_OF_ICE);
  assert.equal(document.querySelector("button"), null);
});

test("a preview stands above its link, or below it, and always inside the window", async (t) => {
  const { pass, rest } = await openArticle(t);
  const link = find("#page");
  resize(document.documentElement, { clientWidth: 1000, clientHeight: 800 });
  await rest(link);
  const box = find("#link-preview");
  put(box, { width: 400, height: 200 });
  const place = (): string[] =>
    ["space", "top", "bottom", "left"].map((name) => box.style.getPropertyValue(`--link-preview-${name}`));

  const placeFor = async (rect: Partial<DOMRect>, clientX: number): Promise<string[]> => {
    put(link, rect);
    move(document.body);
    await pass(280);
    await rest(link, { clientX });
    return place();
  };
  assert.deepEqual(await placeFor({ top: 500, bottom: 520 }, 320), ["478px", "auto", "310px", "280px"]);
  assert.deepEqual(await placeFor({ top: 100, bottom: 120 }, 5), ["658px", "130px", "auto", "12px"]);
  assert.deepEqual(await placeFor({ top: 100, bottom: 120 }, 990), ["658px", "130px", "auto", "588px"]);

  move(document.body);
  await pass(280);
  put(link, { top: 500, bottom: 520, left: 300 });
  link.focus();
  await pass(120);
  await pass(680);
  assert.deepEqual(place(), ["478px", "auto", "310px", "300px"]);
});

test("what did not load is asked for again, but a page with nothing to show is not", async (t) => {
  let isOnline = false;
  const { rest, preview, loaded } = await openArticle(t, {
    markup: articleWith(["/posts/ice/", "/bare/", "/missing/", "https://ice.example/short"].map(linkTo).join("")),
    otherSites: OTHER_SITES_FILE,
    answer: (url) => {
      if (!isOnline) throw new TypeError("Failed to fetch");
      return pageAt(url);
    },
  });
  await rest(articleLink("/posts/ice/"));
  await rest(articleLink("https://ice.example/short"));
  assert.equal(preview(), undefined);
  isOnline = true;
  await rest(articleLink("/bare/"));
  await rest(articleLink("/missing/"));
  await rest(articleLink("/posts/ice/"));
  assert.deepEqual(preview(), START_OF_ICE);
  await rest(articleLink("/bare/"));
  await rest(articleLink("/missing/"));
  assert.equal(preview(), undefined);
  await rest(articleLink("https://ice.example/short"));
  assert.equal(preview()?.title, "Short");
  const pages = ["/bare/", "/missing/", "/posts/ice/"];
  assert.deepEqual(loaded(), ["/posts/ice/", OTHER_SITES_FILE, ...pages, OTHER_SITES_FILE]);
});

test("nothing is loaded for a reader who saves data", async (t) => {
  const elsewhere = ["/posts/ice/", "https://ice.example/short"];
  const markup = articleWith(`${[...elsewhere, "#end"].map(linkTo).join("")}<p id="end">The end.</p>`);
  const { rest, preview, loaded } = await openArticle(t, { markup, otherSites: OTHER_SITES_FILE });
  Object.defineProperty(navigator, "connection", { value: { saveData: true } });
  for (const address of elsewhere) await rest(articleLink(address));
  assert.deepEqual(loaded(), []);
  put(find("#end"), { top: 2000, bottom: 2020 });
  await rest(articleLink("#end"));
  assert.equal(preview()?.content, "<p>The end.</p>");
});

test("without popovers, links stay as they are", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = openPage(t, ARTICLE);
  const requests = answerFetches(t, pageAt);
  await page.run("link-previews.ts");
  move(find("#page"));
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(requests, []);
});

test("touch tap on an out-of-view in-page citation opens a preview with jump and close controls", async (t) => {
  const markup = articleWith(
    '<p><a id="cite-ref-pauling-1" href="#ref-pauling">Pauling 1935</a> and <a id="ext" href="/posts/ice/">Ice</a>.</p>' +
      '<div id="refs"><div id="ref-pauling" class="csl-entry"><p>Pauling, L. 1935. ' +
      '<span class="citation-backrefs"><a class="citation-backref" href="#cite-ref-pauling-1">&#8617;</a></span></p></div></div>',
  );
  const { preview } = await openArticle(t, { markup });
  const cite = find("#cite-ref-pauling-1");
  const ref = find("#ref-pauling");
  put(ref, { top: 2000, bottom: 2040 });

  const tap = (el: Element): MouseEvent => {
    el.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true }));
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    return ev;
  };

  // Cross-page links navigate directly on touch without being intercepted.
  const crossTap = tap(find("#ext"));
  await settle();
  assert.equal(crossTap.defaultPrevented, false);
  assert.equal(preview(), undefined);

  // First tap on an out-of-view in-page citation opens the popover and strips back-links from the preview copy.
  const firstTap = tap(cite);
  await settle();
  assert.equal(firstTap.defaultPrevented, true);
  assert.equal(preview()?.content, '<div class="csl-entry"><p>Pauling, L. 1935.</p></div>');
  assert.equal(find<HTMLAnchorElement>(".link-preview__jump").getAttribute("href"), "#ref-pauling");
  assert.equal(find(".link-preview__close").getAttribute("aria-label"), "Close preview");

  // Second tap on the same link while preview is open follows the jump natively.
  const secondTap = tap(cite);
  await settle();
  assert.equal(secondTap.defaultPrevented, false);
  assert.equal(preview(), undefined);

  // Close button dismisses cleanly and restores focus.
  tap(cite);
  await settle();
  assert.ok(preview());
  click(find(".link-preview__close"));
  await settle();
  assert.equal(preview(), undefined);
});

test("same-page equation, figure, table, theorem, and reference links open typed crossref popovers with jump-back", async (t) => {
  const markup = articleWith(`
    <h2 id="method">Method</h2>
    <p>
      From <a id="l-eq" href="#mjx-eqn:1">(1)</a>,
      <a id="l-fig" href="#figure--plot">Fig. 1</a>,
      <a id="l-tbl" href="#table--data">Table 1</a>,
      <a id="l-thm" href="#thm-energy">Theorem 1</a>,
      <a id="l-ref" href="#ref-pauling">Pauling 1935</a>,
      and <a id="l-sec" href="#results">Results</a>.
    </p>
    <mjx-container id="eq-box" display="true"><mjx-math><mjx-mtd id="mjx-eqn:1">(1)</mjx-mtd><mjx-mi>E</mjx-mi><mjx-mo>=</mjx-mo><mjx-mi>m</mjx-mi><mjx-msup><mjx-mi>c</mjx-mi><mjx-mn>2</mjx-mn></mjx-msup></mjx-math></mjx-container>
    <p><a id="figure--plot"></a></p>
    <figure id="fig-box"><img src="/plot.png" alt="Plot"><figcaption>Figure 1: Cooling.</figcaption></figure>
    <p><a id="table--data"></a></p>
    <div id="tbl-cap" class="table-caption">Table 1</div>
    <table id="tbl-box"><tbody><tr><td>A</td><td>1</td></tr></tbody></table>
    <div id="thm-energy" class="theorem"><p><strong>Theorem 1.</strong> Energy is conserved.</p></div>
    <div id="refs" class="references"><div id="ref-pauling" class="csl-entry"><p>Pauling, L. 1935.</p></div></div>
    ${heading("results", "Results")}
    <p id="results-body">Ordinary section text.</p>
  `);
  const { pass, rest, preview } = await openArticle(t, { markup });

  for (const selector of ["#eq-box", "#fig-box", "#tbl-cap", "#tbl-box", "#thm-energy", "#ref-pauling", "#results", "#results-body"]) {
    put(find(selector), { top: 2400, bottom: 2500 });
  }

  const cases: Array<[id: string, kind: string, place: string, snippet: RegExp]> = [
    ["#l-eq", "equation", "Equation preview", /<mjx-container display="true">.*\(1\).*E.*=/],
    ["#l-fig", "figure", "Figure preview", /Figure 1: Cooling\./],
    ["#l-tbl", "table", "Table preview", /Table 1.*<td>A<\/td>/],
    ["#l-thm", "theorem", "Theorem preview", /Theorem 1\..*Energy is conserved\./],
    ["#l-ref", "reference", "Reference preview", /Pauling, L\. 1935\./],
  ];

  for (const [selector, kind, place, snippet] of cases) {
    move(document.body);
    await pass(280);
    await rest(find(selector));
    const current = preview();
    assert.ok(current, selector);
    assert.equal(current.place, place, selector);
    assert.match(current.content, snippet, selector);
    const box = find("#link-preview");
    assert.equal(box.dataset.crossrefKind, kind, selector);
    assert.ok(box.querySelector(".link-preview__jump"), `${selector} jump button`);
    assert.ok(box.querySelector(".link-preview__close"), `${selector} close button`);
  }

  // Cloned crossref targets must never duplicate DOM IDs.
  assert.equal(document.querySelectorAll("#mjx-eqn\\:1").length, 1);
  assert.equal(document.querySelectorAll("#thm-energy").length, 1);

  // Ordinary section link stays a plain "On this page" preview without crossref metadata.
  move(document.body);
  await pass(280);
  await rest(find("#l-sec"));
  assert.equal(preview()?.place, "On this page");
  assert.equal(find("#link-preview").dataset.crossrefKind, undefined);

  // Clicking "Jump to reference" inside a crossref popover activates the jump-back chip.
  const scrolledTo: Array<ScrollToOptions | undefined> = [];
  Object.defineProperty(window, "scrollY", { value: 420, configurable: true });
  window.scrollTo = ((options?: ScrollToOptions) => {
    scrolledTo.push(options);
  }) as typeof window.scrollTo;

  move(document.body);
  await pass(280);
  await rest(find("#l-eq"));
  click(find(".link-preview__jump"));
  await settle();
  assert.equal(preview(), undefined);
  const chip = find(".article-jump-back");
  assert.equal(chip.hidden, false);
  assert.equal(find(".article-jump-back__go").textContent, "Back to Method");

  // Returning restores scroll position, focuses the origin link, announces return, and hides the chip.
  click(find(".article-jump-back__go"));
  await settle();
  assert.equal(chip.hidden, true);
  assert.equal(scrolledTo.at(-1)?.top, 420);
  assert.equal(document.activeElement, find("#l-eq"));
  assert.equal(message(), "Returned to previous position.");

  // Direct plain click on a crossref link also shows the jump-back chip, and Escape inside it dismisses.
  click(find("#l-thm"));
  await settle();
  assert.equal(chip.hidden, false);
  const goBtn = find<HTMLButtonElement>(".article-jump-back__go");
  goBtn.focus();
  press(goBtn, "Escape");
  await settle();
  assert.equal(chip.hidden, true);
});
