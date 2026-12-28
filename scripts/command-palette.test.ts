// The command palette.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { answerFetches } from "./test-support/network.ts";
import {
  HIDDEN_DIALOGS,
  click,
  expectElement,
  find,
  openPage,
  press,
  settle,
  textsOf,
  type,
  until,
} from "./test-support/page.ts";

const MARKUP = `
  <a id="header-link" href="/search/" data-command-palette-open>Search</a>
  <button id="footer-button" data-command-palette-open hidden>Commands</button>
  <dialog id="command-palette" data-index="/index.json" data-search-url="/search/" data-home-url="/">
    <input type="text" id="command-palette-input">
    <button data-dialog-close>Close</button>
    <p id="command-palette-status"></p>
    <ul id="command-palette-results"></ul>
    <a class="command-palette__full-search" href="/search/">Full search</a>
  </dialog>`;

const ARTICLE = `
  <details id="toc">
    <summary>Contents</summary>
    <a href="#memory-layout">Memory layout</a>
    <a href="#c-sharp">C#</a>
  </details>
  <h2 id="memory-layout">Memory layout #</h2>
  <h2 id="c-sharp">C# #</h2>
  <aside id="article-code"></aside>
  <details class="cite-this-page"><summary>Cite this page</summary></details>
  <div id="ttech-comments"></div>
  <nav class="series-position"><a rel="next" title="Part 3: Callbacks" href="/posts/part-3/">Next part</a></nav>`;

const ROWS = [
  { title: "Fortran guide", link: "/posts/fortran/", contents: "About polymorphic dispatch." },
  { title: "Rust notes", link: "/posts/rust/", contents: "Borrowing.", tags: ["ownership"] },
  { title: "Elsewhere", link: "https://evil.example/", contents: "Also polymorphic." },
];

const dialog = () => find<HTMLDialogElement>("#command-palette");
const input = () => find<HTMLInputElement>("#command-palette-input");
const status = () => find("#command-palette-status");
const titles = () => textsOf(".command-palette__title");

interface Setup {
  /** What the page has besides the palette. */
  markup?: string;
  address?: string;
  settings?: Record<string, string>;
  answer?: (url: URL) => Response | Promise<Response>;
}

async function openSite(t: TestContext, { markup = "", address, settings = {}, answer }: Setup = {}) {
  const { visits, run } = openPage(t, MARKUP + markup, address);
  Object.assign(dialog().dataset, settings);
  answerFetches(t, answer ?? (() => Response.json(ROWS)));
  await run("command-palette.ts");
  return visits;
}

async function untilStatus(expected: string): Promise<void> {
  await until(() => status().textContent === expected).catch(() => assert.equal(status().textContent, expected));
}

/** Opens the palette, types a query and waits for what the palette says about it. */
async function search(query: string, expected: string): Promise<void> {
  input().value = ""; // The palette opens with the results of what was left in it.
  click(find("#footer-button"));
  status().textContent = "";
  type(input(), query);
  await untilStatus(expected);
}

test("the palette opens with commands and recent posts, and gives the focus back", async (t) => {
  await openSite(t);
  const link = find("#header-link");
  assert.equal(find("#footer-button").hidden, false);
  assert.equal(click(link).defaultPrevented, true);
  assert.equal(dialog().open, true);
  expectElement(document.activeElement, input());
  await untilStatus("Quick commands and recent posts");
  assert.deepEqual(titles(), [
    "Copy page URL",
    "Print or save as PDF",
    "Home",
    "Full search page",
    "Fortran guide",
    "Rust notes",
  ]);
  assert.equal(input().getAttribute("aria-expanded"), "true");

  click(find("[data-dialog-close]"));
  assert.equal(dialog().open, false);
  expectElement(document.activeElement, link);
  await until(() => input().getAttribute("aria-expanded") === "false");
});

test("a palette that is closed and opened again at once finds what is typed next", async (t) => {
  await openSite(t);
  click(find("#footer-button"));
  dialog().close();
  click(find("#footer-button"));
  type(input(), "fortran"); // The palette has not heard yet that it was closed.
  await untilStatus("1 match");
});

test("posts are found by title, tag and text, and the words are marked", async (t) => {
  await openSite(t);
  await search("fortran", "1 match");
  assert.deepEqual(titles(), ["Fortran guide", "Search full archive for “fortran”"]);
  assert.equal(find("#command-palette-opt-0 .command-palette__title").innerHTML, "<mark>Fortran</mark> guide");
  assert.equal(document.querySelectorAll("#command-palette-opt-1 mark").length, 0);
  assert.equal(input().getAttribute("aria-activedescendant"), "command-palette-opt-0");
  assert.equal(find("#command-palette-opt-0").getAttribute("aria-selected"), "true");
  assert.equal(
    find<HTMLAnchorElement>(".command-palette__full-search").href,
    "https://example.com/search/?q=fortran",
  );
  await search("polymorphic", "1 match");
  assert.equal(titles()[0], "Fortran guide");
  await search("ownership", "1 match");
  assert.equal(titles()[0], "Rust notes");
});

test("Enter opens the right result, even before the search has finished", async (t) => {
  const visits = await openSite(t);
  await search("fortran", "1 match");
  type(input(), "rust");
  assert.equal(press(input(), "Enter").defaultPrevented, true);
  await until(() => visits.length > 0);
  assert.deepEqual(visits, ["https://example.com/posts/rust/"]);
  assert.equal(dialog().open, false);
});

test("Enter opens the item that the arrow keys led to, even when a search is due", async (t) => {
  const visits = await openSite(t);
  await search("fortran", "1 match");
  type(input(), "rust");
  press(input(), "ArrowDown");
  press(input(), "Enter");
  assert.deepEqual(visits, ["https://example.com/search/?q=fortran"]);
});

test("Enter waits for the first results, even after an arrow key", async (t) => {
  const visits = await openSite(t);
  click(find("#footer-button"));
  type(input(), "rust");
  press(input(), "ArrowDown"); // There is nothing to pick yet.
  press(input(), "Enter");
  await until(() => visits.length > 0);
  assert.deepEqual(visits, ["https://example.com/posts/rust/"]);
});

test("Enter that ends the composition of a word opens nothing", async (t) => {
  const visits = await openSite(t);
  await search("fortran", "1 match");
  assert.equal(press(input(), "Enter", { isComposing: true }).defaultPrevented, false);
  await settle();
  assert.deepEqual(visits, []);
});

test("Enter leads to the search page when nothing matches", async (t) => {
  const visits = await openSite(t);
  await search("zzzz", "No direct matches for “zzzz” — press Enter for full search");
  press(input(), "Enter");
  assert.deepEqual(visits, ["https://example.com/search/?q=zzzz"]);
});

test("commands work without the index, which is asked for again the next time", async (t) => {
  let isDown = true;
  await openSite(t, { answer: () => (isDown ? new Response(null, { status: 503 }) : Response.json(ROWS)) });
  click(find("#footer-button"));
  await untilStatus("Quick commands (search index unavailable)");
  assert.equal(titles()[0], "Copy page URL");
  isDown = false;
  await search("fortran", "1 match");
});

test("commands do not wait for an index that takes too long", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const visits = await openSite(t, { answer: () => new Promise(() => {}) });
  click(find("#footer-button"));
  t.mock.timers.tick(10_000);
  await untilStatus("Quick commands (search index unavailable)");
  assert.equal(titles()[0], "Copy page URL");

  type(input(), "rust");
  press(input(), "Enter");
  t.mock.timers.tick(10_000);
  await until(() => visits.length > 0);
  assert.deepEqual(visits, ["https://example.com/search/?q=rust"]);
});

test("a hosted search answers first, and the site's own index when that is down", async (t) => {
  let isDown = false;
  const hit = { url: "https://example.com/posts/hosted/", title: "<b>Hosted</b> &amp; found", snippet: "<i>Fortran</i>" };
  await openSite(t, {
    settings: { backend: "babbler", babblerHost: "https://search.example", babblerSite: "my-site" },
    answer: ({ host }) => {
      if (host === "example.com") return Response.json(ROWS);
      return isDown ? new Response(null, { status: 503 }) : Response.json({ hits: [hit] });
    },
  });
  await search("fortran", "1 match");
  assert.equal(titles()[0], "Hosted & found");
  assert.deepEqual(textsOf(".command-palette__snippet"), ["Fortran"]);
  isDown = true;
  await search("fortran", "1 match");
  assert.equal(titles()[0], "Fortran guide");
});

test("# lists the sections of the page, and Enter goes to one", async (t) => {
  await openSite(t, { markup: ARTICLE });
  await search("#", "2 sections on this page");
  assert.deepEqual(titles(), ["Memory layout", "C#"]);
  await search("#zzz", "No sections match “zzz”.");
  await search("#memory", "1 section on this page");
  press(input(), "Enter");
  const heading = find("#memory-layout");
  assert.equal(dialog().open, false);
  expectElement(document.activeElement, heading);
  assert.equal(heading.getAttribute("tabindex"), "-1");
  assert.equal(location.hash, "#memory-layout");

  await search("c#", "1 match");
  assert.deepEqual(textsOf("#command-palette-opt-0 span"), ["C#", "On this page"]);

  await openSite(t);
  await search("#", "No sections on this page.");
});

test("the sections of a page without a table of contents have no numbers of footnotes", async (t) => {
  const number = '<sup id="fnref:1"><a href="#fn:1" class="footnote-ref">1</a></sup>';
  const tied = `&nbsp;<span class="footnote-tie">${number.replaceAll("1", "2")}:</span>`;
  const headings = `<h2 id="ice">Ice${number} #</h2><h2 id="snow">Snow${tied} Light ice</h2><h3 id="c-sharp">C#</h3>`;
  await openSite(t, { markup: `<div class="post-content">${headings}</div>` });
  await search("#", "3 sections on this page");
  assert.deepEqual(titles(), ["Ice", "Snow: Light ice", "C#"]);
  assert.equal(find("#ice").textContent, "Ice1 #");
});

test("commands lead to the parts of a page and to the rest of its series", async (t) => {
  const visits = await openSite(t, { markup: ARTICLE });
  const run = async (query: string): Promise<void> => {
    await search(query, "1 match");
    press(input(), "Enter");
    assert.equal(dialog().open, false);
  };
  await run("table of contents");
  assert.equal(find<HTMLDetailsElement>("#toc").open, true);
  expectElement(document.activeElement, find("#toc summary"));
  await run("source code");
  expectElement(document.activeElement, find("#article-code"));
  await run("bibtex");
  expectElement(document.activeElement, find(".cite-this-page summary"));
  await run("discussion");
  expectElement(document.activeElement, find("#ttech-comments"));
  await run("callbacks");
  assert.deepEqual(visits, ["https://example.com/posts/part-3/"]);
});

test("copying keeps the palette open, and other actions close it first", async (t) => {
  await openSite(t, {
    address: "https://example.com/posts/demo/",
    markup: '<button id="toggleTheme"></button><input type="checkbox" id="link-previews-enabled">',
  });
  const copied: string[] = [];
  const writeText = async (text: string): Promise<void> => void copied.push(text);
  Object.defineProperty(navigator, "clipboard", { value: { writeText } });
  await search("copy", "1 match");
  press(input(), "Enter");
  await untilStatus("Copied page URL to clipboard.");
  assert.deepEqual(copied, ["https://example.com/posts/demo/"]);
  assert.equal(dialog().open, true);

  const wasOpen: boolean[] = [];
  window.print = () => void wasOpen.push(dialog().open);
  await search("print", "1 match");
  press(input(), "Enter");
  assert.deepEqual(wasOpen, [false]);

  let toggles = 0;
  find("#toggleTheme").addEventListener("click", () => (toggles += 1));
  await search("dark", "1 match");
  press(input(), "Enter");
  assert.equal(toggles, 1);
  assert.equal(dialog().open, false);

  const previews = find<HTMLInputElement>("#link-previews-enabled");
  previews.addEventListener("change", () => wasOpen.push(dialog().open));
  await search("previews", "1 match");
  press(input(), "Enter");
  assert.equal(previews.checked, true);
  assert.deepEqual(wasOpen, [false, false]);
});

test("the arrow keys go round, and Page Up and Page Down stop at the ends", async (t) => {
  const rows = Array.from({ length: 8 }, (_, at) => ({ title: `Post ${at}`, link: `/posts/${at}/` }));
  await openSite(t, { answer: () => Response.json(rows) });
  await search("post", "8 matches"); // The ninth item leads to the search page.
  const activeAfter = (key: string): string | null => {
    assert.equal(press(input(), key).defaultPrevented, true);
    return input().getAttribute("aria-activedescendant");
  };
  assert.equal(activeAfter("ArrowUp"), "command-palette-opt-8");
  assert.equal(activeAfter("ArrowDown"), "command-palette-opt-0");
  assert.equal(activeAfter("PageDown"), "command-palette-opt-5");
  assert.equal(activeAfter("PageDown"), "command-palette-opt-8");
  assert.equal(activeAfter("PageUp"), "command-palette-opt-3");
  assert.equal(activeAfter("Home"), "command-palette-opt-0");
  assert.equal(activeAfter("End"), "command-palette-opt-8");
});

/** Whether a key opens the palette, which is closed again. */
function opens(target: EventTarget, key: string, init?: KeyboardEventInit): boolean {
  press(target, key, init);
  const isOpen = dialog().open;
  dialog().close();
  return isOpen;
}

test("Ctrl+K and / open the palette, unless the reader is typing or has turned / off", async (t) => {
  await openSite(t, { markup: '<input id="other">' });
  assert.equal(opens(document, "k", { ctrlKey: true }), true);
  assert.equal(opens(document, "K", { metaKey: true }), true);
  assert.equal(opens(document, "/"), true);
  assert.equal(opens(document, "k"), false);
  assert.equal(opens(document, "k", { ctrlKey: true, altKey: true }), false);
  assert.equal(opens(find("#other"), "/"), false);

  localStorage.setItem("hf-shortcuts", "off");
  assert.equal(opens(document, "/"), false);
  assert.equal(opens(document, "k", { ctrlKey: true }), true);

  // A browser that fills in a form sends events without a key.
  const event = new KeyboardEvent("keydown", { ctrlKey: true, bubbles: true });
  Object.defineProperty(event, "key", { value: undefined });
  assert.doesNotThrow(() => document.dispatchEvent(event));
});

test("the keys do nothing while another dialog is open, not even what the browser does with them", async (t) => {
  for (const [tag, attribute] of [["dialog", "open"], ["div", 'aria-modal="true"']]) {
    await openSite(t, { markup: `<${tag} id="other" ${attribute}><input></${tag}>` });
    assert.equal(press(find("#other"), "k", { ctrlKey: true }).defaultPrevented, true);
    assert.equal(press(find("#other"), "k", { ctrlKey: true, repeat: true }).defaultPrevented, true);
    assert.equal(press(find("#other"), "/").defaultPrevented, true);
    assert.equal(press(find("#other input"), "/").defaultPrevented, false); // The reader types it.
    assert.equal(dialog().open, false);
  }
});

test("a dialog that is in the page but hidden does not switch the keys off", async (t) => {
  for (const markup of HIDDEN_DIALOGS) {
    await openSite(t, { markup });
    assert.equal(opens(document, "k", { ctrlKey: true }), true, markup);
    assert.equal(opens(document, "/"), true, markup);
  }
});

test("while the palette is open, its keys reach no other search", async (t) => {
  await openSite(t);
  const heard: string[] = [];
  document.addEventListener("keydown", ({ key }) => void heard.push(key));
  click(find("#footer-button"));
  assert.equal(press(input(), "k", { ctrlKey: true }).defaultPrevented, true);
  assert.equal(press(input(), "/").defaultPrevented, false); // The reader types it.
  assert.equal(press(dialog(), "/").defaultPrevented, true);
  press(input(), "j");
  assert.deepEqual(heard, ["j"]);
});

test("on the search page its own field takes the focus", async (t) => {
  await openSite(t, { markup: '<input id="search-query">' });
  assert.equal(click(find("#header-link")).defaultPrevented, true);
  expectElement(document.activeElement, find("#search-query"));
  assert.equal(dialog().open, false);
  click(find("#footer-button"));
  assert.equal(dialog().open, true);
});

test("a click that asks for a new tab is left to the browser", async (t) => {
  await openSite(t);
  for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    assert.equal(click(find("#header-link"), init).defaultPrevented, false);
  }
  assert.equal(dialog().open, false);
});

test("a press on the backdrop closes the palette, but not one that began inside it", async (t) => {
  await openSite(t);
  click(find("#footer-button"));
  input().dispatchEvent(new Event("pointerdown", { bubbles: true }));
  click(dialog());
  assert.equal(dialog().open, true);
  dialog().dispatchEvent(new Event("pointerdown"));
  click(dialog());
  assert.equal(dialog().open, false);
});

test("Ctrl+Shift+P and > open the palette even alongside DocSearch and on the search page", async (t) => {
  await openSite(t, {
    settings: { docsearch: "true" },
    markup: `
      <div id="docsearch-footer"><a href="/search/">Search</a></div>
      <button id="cmd-trigger" type="button" data-command-palette-trigger hidden>Commands</button>
      <input id="search-query">
      <input id="other">`,
  });
  const trigger = find("#cmd-trigger");
  assert.equal(trigger.hidden, false);

  // Ctrl+K and / stay with DocSearch.
  assert.equal(press(document, "k", { ctrlKey: true }).defaultPrevented, false);
  assert.equal(press(document, "/").defaultPrevented, false);
  assert.equal(dialog().open, false);

  // Ctrl+Shift+P, Cmd+Shift+P, > and the visible trigger open the command palette directly.
  assert.equal(opens(document, "p", { ctrlKey: true, shiftKey: true }), true);
  assert.equal(opens(document, "P", { metaKey: true, shiftKey: true }), true);
  assert.equal(opens(document, ">", { shiftKey: true }), true);
  assert.equal(opens(document, "p", { ctrlKey: true }), false);
  assert.equal(opens(find("#other"), ">", { shiftKey: true }), false);

  click(trigger);
  assert.equal(dialog().open, true);
  expectElement(document.activeElement, input());
  assert.equal(press(input(), "p", { ctrlKey: true, shiftKey: true }).defaultPrevented, true);
  assert.equal(press(input(), ">", { shiftKey: true }).defaultPrevented, false);
  assert.equal(press(dialog(), ">", { shiftKey: true }).defaultPrevented, true);
  click(find("[data-dialog-close]"));
  assert.equal(dialog().open, false);
  expectElement(document.activeElement, trigger);

  localStorage.setItem("hf-shortcuts", "off");
  assert.equal(opens(document, ">", { shiftKey: true }), false);
  assert.equal(opens(document, "p", { ctrlKey: true, shiftKey: true }), true);
});
