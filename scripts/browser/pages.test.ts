// What only a browser can show: the focus, the Back button, what is downloaded, and whether
// the content security policy lets the scripts work. These tests fit any site with this theme.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import { type Tab, startChrome } from "./chrome.ts";
import { openSite, skip, without } from "./site.ts";
import { escapedTwice, faintTexts, joinedWords, lostTexts, strayMarks } from "./texts.ts";

const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

const { rows, postWith } = site;
const post = rows.find(({ section }) => section === "posts") ?? assert.fail("The site has no posts");

// No other host can be reached here, so a frame that should show one has a page of the browser in it.
const EMPTY_FRAME = /^Failed to execute 'postMessage' on 'DOMWindow': .* recipient window's origin \('null'\)/;

/** Unexpected errors in the scripts of all pages, each with the test that has met it. */
const problems: string[] = [];

/** Opens a tab for a test. */
async function openTab(t: TestContext, ...expected: RegExp[]): Promise<Tab> {
  const tab = await chrome.openTab();
  const known = [EMPTY_FRAME, ...expected];
  t.after(async () => {
    await tab.close();
    for (const problem of tab.problems) {
      if (!known.some((pattern) => pattern.test(problem))) problems.push(`${t.name}: ${problem}`);
    }
  });
  return tab;
}

const has = (tab: Tab, selector: string): Promise<boolean> =>
  tab.run((wanted) => document.querySelector(wanted) !== null, selector);

const isOnPage = (path: string): boolean =>
  decodeURIComponent(location.pathname) === decodeURIComponent(path) && document.readyState === "complete";

const isFound = (link: string): boolean =>
  document.querySelector(`#search-results a.search-link[href$="${link}"]`) !== null;

/** The buttons of listings come a moment after the page. */
const haveButtons = (): boolean =>
  [...document.querySelectorAll(".highlight")].every(
    (listing) => (listing.closest(".code-block") ?? listing).querySelector(".copy-code-button") !== null,
  );

/** The start of each listing that has text under one of its buttons. */
const coveredListings = (): string[] =>
  [...document.querySelectorAll(".copy-code-button, .code-block__button")].flatMap((button) => {
    const { left, right, top, bottom } = button.getBoundingClientRect();
    const listings = button.closest(".code-block, .highlight")?.querySelectorAll("pre") ?? [];
    return [...listings].filter((pre) => {
      const view = pre.getBoundingClientRect(); // Text outside of it is scrolled away.
      const isUnder = (text: DOMRect): boolean =>
        Math.min(text.right, view.right) > left &&
        Math.max(text.left, view.left) < right &&
        text.bottom > top &&
        text.top < bottom;
      const texts = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (texts.nextNode()) {
        range.selectNodeContents(texts.currentNode);
        if (String(range).trim() && [...range.getClientRects()].some(isUnder)) return true;
      }
      return false;
    }).map((pre) => pre.innerText.slice(0, 60));
  });

/**
 * Listings that have one size when the browser leaves out their words, and another one with them. The browser leaves
 * them out while they are far from the view, so the page would move when they come closer.
 */
const unsteadySizes = (): string[] => {
  const listings = [...document.querySelectorAll<HTMLElement>(".highlight > pre > code")].filter(
    (code) => getComputedStyle(code).contentVisibility === "auto",
  );
  const sizesWhen = (visibility: string): [number, number][] => {
    for (const code of listings) code.style.contentVisibility = visibility;
    return listings.map((code) => {
      const block = code.closest(".code-block") ?? code;
      return [code.getBoundingClientRect().width, block.getBoundingClientRect().height];
    });
  };
  const leftOut = sizesWhen("hidden");
  const inView = sizesWhen("visible");
  return listings.flatMap((code, index) => {
    const [[width, height], [newWidth, newHeight]] = [leftOut[index] ?? [0, 0], inView[index] ?? [0, 0]];
    const isSteady = Math.abs(newWidth - width) < 2 && Math.abs(newHeight - height) < 1;
    return isSteady ? [] : [`${width} x ${height} -> ${newWidth} x ${newHeight}: ${code.innerText.slice(0, 60)}`];
  });
};

/** The files of the site's own index that a tab has downloaded. */
function indexFiles(tab: Tab): string[] {
  const names = tab.requests.map((address) => address.split("/").at(-1) ?? "");
  return names.filter((name) => /^(?:index\.json|search-\w+\.capnp\.gz)$/.test(name)).sort();
}

/** What those files should be for an element that reads the index. */
const expectedFiles = (tab: Tab, selector: string): Promise<string[]> =>
  tab.run((wanted) => {
    const isPacked = document.querySelector<HTMLElement>(wanted)?.dataset.indexReader !== undefined;
    return isPacked ? ["search-index.capnp.gz", "search-text.capnp.gz"] : ["index.json"];
  }, selector);

/** The text of the elements that a reader can see. The others are hidden or folded away. */
const textsShown = (selector: string): string[] =>
  [...document.querySelectorAll(selector)]
    .filter((element) => element.checkVisibility())
    .map((element) => element.textContent?.trim() ?? "");

/** Leaves the page, and goes back to it. Returns whether the browser had kept it. */
async function leaveAndComeBack(t: TestContext, tab: Tab, leave: () => Promise<void>): Promise<boolean> {
  const path = await tab.run(() => {
    Object.assign(window, { wasHereBefore: true });
    return location.pathname;
  });
  await leave();
  await tab.collectGarbage();
  await tab.back();
  await tab.until(isOnPage, path);
  const isKept = await tab.run(() => "wasHereBefore" in window);
  const reasons = isKept ? "" : (tab.reloads.at(-1) ?? "for no known reason");
  t.diagnostic(isKept ? "The browser had kept the page" : `The browser had to load the page again: ${reasons}`);
  // It throws a page away when a script runs in it while it waits, for example to tidy up.
  assert.doesNotMatch(reasons, /JavaScriptExecution/);
  // A site that is online can have widgets for which the browser does not keep its pages.
  if (without) assert.ok(isKept);
  return isKept;
}

test("the main pages and the latest posts have no text with entity codes or with joined words", async (t) => {
  const tab = await openTab(t);
  await tab.go("/series/");
  const series = await tab.run(() => document.querySelector<HTMLAnchorElement>(".collection-link")?.pathname);
  const pages = ["/", "/posts/", "/series/", "/tags/", "/stats/", "/packages/", "/search/", "/404.html"];
  const latest = rows.slice(0, 10).map(({ link }) => link);
  for (const page of [...pages, ...(series ? [series] : []), ...latest]) {
    await tab.go(page);
    assert.deepEqual(await tab.run(escapedTwice), [], page);
    assert.deepEqual(await tab.run(joinedWords), [], page);
  }
});

/** Links that received the underline of a different destination. */
const misplacedLinks = (theme: string): string[] => {
  document.documentElement.dataset.theme = theme;
  document.body.classList.toggle("dark-theme", theme === "dark");
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const content = document.querySelector(".post-content");
  if (!canonical || !content) throw new Error("The post needs an address and a body");
  const { host, hostname, href } = new URL(canonical.href);
  const root = "https://" + host;
  const sample = document.createElement("p");
  content.append(sample);
  const underline = (address: string): string => {
    const link = document.createElement("a");
    link.setAttribute("href", address);
    link.textContent = address;
    sample.append(link);
    return getComputedStyle(link).textDecorationColor;
  };
  const local = underline("/posts/");
  const away = underline("https://outside.invalid/");
  if (local === away) throw new Error("Both destinations have the same underline");
  const here = ["../", "#note", href, root, root + "#note", root + "?page=1", "//" + host + "/", root.toUpperCase() + "/"];
  const elsewhere = [
    "https://other." + host + "/",
    root + ".invalid/",
    "https://outside.invalid/?next=" + href,
    "https://outside.invalid/" + hostname,
    "//outside.invalid/",
    "HTTP://OUTSIDE.INVALID/",
  ];
  const wrong = [...here.filter((url) => underline(url) !== local), ...elsewhere.filter((url) => underline(url) !== away)];
  sample.remove();
  return wrong;
};

test("the underline follows the destination even when a link contains this site's address", async (t) => {
  const tab = await openTab(t);
  await tab.reduceMotion();
  await tab.go(post.link);
  for (const theme of ["light", "dark"]) assert.deepEqual(await tab.run(misplacedLinks, theme), [], theme);
});

/** The words of the headings that have a link beside them. */
const headingsWithLink = (): string[] =>
  [...document.querySelectorAll("main .heading-anchor")].map(({ previousElementSibling: heading }) =>
    (heading?.textContent ?? "").replace(/\s+/g, " ").trim(),
  );

/** The headings with a name of their own. Orca passes over some of them, and NVDA leaves out the links in them. */
const namedHeadings = (): string[] =>
  [...document.querySelectorAll("main :is(h1, h2, h3, h4, h5, h6):is([aria-label], [aria-labelledby])")].map(
    ({ outerHTML }) => outerHTML,
  );

test("a screen reader has each heading without its link, and each link with its heading", async (t) => {
  const tab = await openTab(t);
  const post = await findInPosts(tab, () => document.querySelector(".heading-anchor") !== null);
  if (!post) return skip(t, "headings");
  assert.deepEqual(await tab.run(namedHeadings), []);
  const headings = await tab.run(headingsWithLink);
  const [names, links] = [await tab.namesOf("heading"), await tab.namesOf("link")];
  assert.deepEqual(headings.filter((text) => !names.includes(text)), []);
  assert.deepEqual(headings.filter((text) => !links.includes(`Permalink: ${text}`)), []);
  t.diagnostic(headings.join(", "));
});

/** A word in the middle of a heading. */
const wordInHeading = (): string | undefined => {
  const headings = [...document.querySelectorAll("main :is(h2, h3)[id]")];
  return headings.map(({ firstChild }) => / ([a-z]{5,})\b/i.exec(firstChild?.textContent ?? "")?.[1]).find(Boolean);
};

test("the word that was searched for stands apart from the words beside it", async (t) => {
  const tab = await openTab(t);
  const post = await findInPosts(tab, wordInHeading);
  if (!post) return skip(t, "heading of two words");
  await tab.go(`/search/?q=${post.found}`);
  await tab.until(() => document.querySelector("#search-results mark") !== null);
  assert.deepEqual(await tab.run(joinedWords), [], post.found);
  const headings = await tab.run(textsShown, ".search-subresult-link");
  t.diagnostic(`${post.found}: ${headings.join(", ") || "no headings"}`);
});

test("the text of buttons that are pressed can be read in forced colors", async (t) => {
  const tab = await openTab(t);
  await tab.forceColors();
  const pressed: string[] = [];
  for (const page of ["/posts/", "/packages/", "/stats/", post.link]) {
    await tab.go(page);
    assert.deepEqual(await tab.run(lostTexts), [], page);
    pressed.push(...(await tab.run(textsShown, '[aria-pressed="true"]')).filter(Boolean));
  }
  if (!pressed.length) return skip(t, "pressed button");
  t.diagnostic(`Pressed: ${pressed.join(", ")}`);
});

const showTheme = (theme: string): void => {
  document.documentElement.dataset.theme = theme;
  document.body.classList.toggle("dark-theme", theme === "dark");
};

test("the examples in empty fields can be read in both themes", async (t) => {
  const tab = await openTab(t);
  await tab.reduceMotion();
  for (const page of ["/404.html", "/packages/", "/posts/", "/series/", "/stats/", post.link]) {
    await tab.go(page);
    for (const theme of ["light", "dark"]) {
      await tab.run(showTheme, theme);
      assert.deepEqual(await tab.run(faintTexts, 4.5, 4.5, "input[placeholder]"), [], page);
    }
  }
});

test("no Copy button lies on code, and no listing changes its size when it comes into view", async (t) => {
  const tab = await openTab(t);
  const posts = rows.filter(({ section }) => section === "posts").slice(0, 10);
  let count = 0;
  for (const width of [360, 1280]) {
    await tab.resize(width);
    for (const { link } of posts) {
      await tab.go(link);
      await tab.until(haveButtons);
      assert.deepEqual(await tab.run(coveredListings), [], `${link} at ${width} px`);
      assert.deepEqual(await tab.run(unsteadySizes), [], `${link} at ${width} px`);
      count += await tab.run(() => document.querySelectorAll(".copy-code-button").length);
    }
  }
  t.diagnostic(`${count} listings looked at`);
});

test("a formula that is wider than its line scrolls, and the page does not", async (t) => {
  const tab = await openTab(t);
  await tab.resize(320);
  await tab.go(post.link);
  await tab.run(() => {
    const [short = "", long = ""] = [1, 16].map((count) => `<math>${"<mi>x</mi><mo>+</mo>".repeat(count)}</math>`);
    const text = document.createElement("p");
    text.id = "formulas";
    // MathJax and KaTeX put their formulas into elements like these.
    text.innerHTML = [short, long]
      .map((math) => `<mjx-container>${math}</mjx-container> and <span class="katex">${math}</span>`)
      .join(", ");
    document.querySelector(".post-content")?.append(text);
    document.dispatchEvent(new Event("mathjax:typeset"));
  });
  const hasWidePage = (): boolean => document.documentElement.scrollWidth > document.documentElement.clientWidth;
  const canScroll = (): boolean[] =>
    [...document.querySelectorAll("#formulas > *")].map((formula) => formula.scrollWidth > formula.clientWidth);
  assert.equal(await tab.run(hasWidePage), false);
  assert.deepEqual(await tab.run(canScroll), [false, false, true, true]);
  await tab.resize(1280);
  await tab.until(() => document.querySelector("#formulas .is-wide") === null);
});

/** Waits for the fonts of a page and for its formulas, also when it has got another size. */
const settle = async (): Promise<void> => {
  const nextFrame = (): Promise<number> => new Promise(requestAnimationFrame);
  const drawsFormulas = document.querySelector('#MathJax-script[src^="/"]') !== null;
  while (drawsFormulas && !document.querySelector("mjx-container")) await nextFrame();
  await document.fonts.ready;
  for (let frame = 0; frame < 2; frame += 1) await nextFrame();
};

test("a formula and the number of a footnote stay beside what belongs to them, whatever the width", async (t) => {
  const link = await postWith(/\sclass="?footnote-ref\b/);
  if (!link) return skip(t, "footnotes");
  const tab = await openTab(t);
  await tab.go(link);
  const found: string[] = [];
  for (let width = 320; width <= 1280; width += 20) {
    await tab.resize(width);
    await tab.run(settle);
    found.push(...(await tab.run(strayMarks)).map((words) => `${width} px: ${words}`));
  }
  assert.deepEqual(found, [], link);
});

/** Goes through the latest posts until a look at one finds something. */
async function findInPosts<Args extends unknown[], Found>(
  tab: Tab,
  look: (...args: Args) => Found | undefined,
  ...args: Args
) {
  for (const { link } of rows.filter(({ section }) => section === "posts").slice(0, 30)) {
    await tab.go(link);
    const found = await tab.run(look, ...args);
    if (found) return { link, found };
  }
  return undefined;
}

/** Words that the page has only once, in one of these lines that begins at least so many windows below the view. */
const rareWords = (selector: string, windows: number): string | undefined => {
  const lines = [...document.querySelectorAll(selector)].filter(
    (line) => line.getBoundingClientRect().top >= windows * innerHeight,
  );
  // The first word can stand right behind the number of the line, and is no word of its own then.
  const words = lines.map((line) => / ([a-z].{7,})$/i.exec(line.textContent?.trim() ?? "")?.[1] ?? "");
  return words.find((text) => text && document.body.textContent?.split(text).length === 2);
};

/** Whether the middle of these words can be seen. The line can begin outside of a listing that has moved sideways. */
const areWordsInView = (words: string): boolean => {
  const line = [...document.querySelectorAll(".line")].find(({ textContent }) => textContent?.includes(words));
  if (!line) return false;
  const range = document.createRange();
  range.selectNodeContents(line);
  const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let before = line.textContent?.indexOf(words) ?? 0;
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    const { length } = text.textContent ?? "";
    if (before < length) {
      range.setStart(text, before);
      break;
    }
    before -= length;
  }
  const { left, top, width, height } = range.getBoundingClientRect();
  return line.contains(document.elementFromPoint(left + width / 2, top + height / 2));
};

test("a link to words that are folded away opens the listing and leads to them", async (t) => {
  const tab = await openTab(t);
  const post = await findInPosts(tab, rareWords, ".highlight[data-folded] .code-below .line", 0);
  if (!post) return skip(t, "long listing");
  t.diagnostic(`${post.link}: ${post.found}`);
  await tab.go("/"); // With another fragment alone, the page would stay as it is.
  await tab.go(`${post.link}#:~:text=${encodeURIComponent(post.found).replaceAll("-", "%2D")}`);
  await tab.until(areWordsInView, post.found);
});

test("the search of the browser finds words in a listing that is far from the view", async (t) => {
  const tab = await openTab(t);
  const lines = ".code-block:not(.code-block--oneline) > .highlight:not([data-folded]) .line";
  const post = await findInPosts(tab, rareWords, lines, 3);
  if (!post) return skip(t, "listing below the first windows");
  t.diagnostic(`${post.link}: ${post.found}`);
  assert.equal(await tab.run((words) => window.find(words), post.found), true);
  await tab.until(areWordsInView, post.found);
});

/** How many of the lines below a fold can be seen, and how many there are. */
const linesBelow = (): number[] => {
  const lines = [...document.querySelectorAll(".code-below .line")];
  return [lines.filter((line) => line.checkVisibility()).length, lines.length];
};

/** Opens all listings. Returns those in which a line in view moves, or that have a gap where they were folded. */
const unsteadyListings = (): string[] =>
  [...document.querySelectorAll<HTMLElement>(".highlight[data-folded]")].flatMap((block) => {
    const places = (): number[] =>
      [...block.querySelectorAll(".line")]
        .filter((line) => line.checkVisibility())
        .map((line) => (line.getClientRects()[0]?.top ?? 0) - block.getBoundingClientRect().top);
    const folded = places();
    document.querySelector<HTMLElement>(`.fold[aria-controls="${block.id}"]`)?.click();
    const open = places();
    const steps = open.slice(1).map((place, index) => place - (open[index] ?? 0));
    const isSteady =
      open.length > folded.length &&
      folded.every((place, index) => Math.abs(place - (open[index] ?? 0)) < 1) &&
      Math.max(...steps) - Math.min(...steps) < 1;
    return isSteady ? [] : [`${block.id}: ${folded.join(" ")} -> ${open.join(" ")}`];
  });

test("a folded listing is whole on paper, and its lines stay in their place when it opens", async (t) => {
  const tab = await openTab(t);
  const post = await findInPosts(tab, () => document.querySelector(".code-below .line") !== null);
  if (!post) return skip(t, "long listing");
  const [seen, all] = await tab.run(linesBelow);
  assert.equal(seen, 0);
  await tab.showAsPrinted(true);
  assert.deepEqual(await tab.run(linesBelow), [all, all]);
  await tab.showAsPrinted(false);
  for (const width of [390, 1280]) {
    await tab.resize(width);
    await tab.go(post.link);
    assert.deepEqual(await tab.run(unsteadyListings), [], `${post.link}, ${width} px`);
  }
});

/** The script of comments that wait for the reader far below the view. */
const waitingScript = (): string | undefined => {
  const template = document.querySelector<HTMLTemplateElement>("template[data-when-near]");
  const isFar = (template?.parentElement?.getBoundingClientRect().top ?? 0) > 4 * innerHeight;
  return isFar ? template?.content.querySelector("script")?.src : undefined;
};

/** Whether the page has asked for a file, which comes from another site and cannot be reached here. */
const hasAskedFor = (address: string): boolean => performance.getEntriesByName(address).length > 0;

test("the comments come when the reader has almost reached them", async (t) => {
  const tab = await openTab(t);
  const post = await findInPosts(tab, waitingScript);
  if (!post) return skip(t, "comments");
  t.diagnostic(post.link);
  assert.equal(await tab.run(hasAskedFor, post.found), false);
  await tab.run(() => document.querySelector("#comments")?.scrollIntoView());
  await tab.until(hasAskedFor, post.found);
});

test("the browser keeps the pages that people read for the Back button", async (t) => {
  const tab = await openTab(t);
  for (const page of ["/", "/posts/", "/tags/", post.link]) {
    await tab.go(page);
    await leaveAndComeBack(t, tab, () => tab.go("/404.html"));
  }
});

test("a page to which the reader goes back takes over the theme that was chosen on another one", async (t) => {
  const tab = await openTab(t);
  await tab.resize(1280);
  await tab.go("/");
  const hasTheme = (wanted: string): boolean => document.documentElement.dataset.theme === wanted;
  const chosen = (await tab.run(hasTheme, "dark")) ? "light" : "dark";
  await leaveAndComeBack(t, tab, async () => {
    await tab.go(post.link);
    await tab.click("#toggleTheme");
    assert.equal(await tab.run(hasTheme, chosen), true);
  });
  await tab.until(hasTheme, chosen);
});

test("the browser gets the color of the header for its own bars, in both themes", async (t) => {
  const tab = await openTab(t);
  await tab.resize(1280);
  await tab.go("/");
  const colorOfHeader = (): string =>
    getComputedStyle(document.querySelector(".header") ?? document.body).backgroundColor;
  const hasNewColor = (old: string): boolean => {
    const color = getComputedStyle(document.querySelector(".header") ?? document.body).backgroundColor;
    const tags = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    return color !== old && tags.length > 0 && tags.every(({ content }) => content === color);
  };
  await tab.until(hasNewColor, "");
  const old = await tab.run(colorOfHeader);
  await tab.click("#toggleTheme");
  await tab.until(hasNewColor, old);
});

test("a new theme for a widget adds no step to the Back button", async (t) => {
  const tab = await openTab(t);
  await tab.resize(1280);
  await tab.go("/");
  // The widget for visits has its theme in its address.
  await tab.run(() => {
    const frame = document.createElement("iframe");
    frame.id = "widget";
    frame.className = "antics-widget__frame";
    frame.dataset.anticsWidgetTheme = "auto";
    frame.src = `https://antics-api.turtletech.us/?theme=${document.documentElement.dataset.theme}`;
    const isLoaded = new Promise<void>((resolve) => {
      frame.onload = () => resolve();
    });
    document.body.append(frame);
    return isLoaded;
  });
  const steps = await tab.run(() => {
    const note = ({ target }: Event): void => {
      if (target instanceof HTMLIFrameElement) target.dataset.loaded = "";
    };
    document.addEventListener("load", note, true);
    return history.length;
  });
  await tab.click("#toggleTheme");
  await tab.until(() => {
    const frame = document.querySelector<HTMLIFrameElement>("#widget[data-loaded]");
    return frame?.src.endsWith(`?theme=${document.documentElement.dataset.theme}`) ?? false;
  });
  assert.equal(await tab.run(() => history.length), steps);
});

test("the table of contents marks the section that the reader jumps into", async (t) => {
  const link = await postWith(/\sid="?toc\b/);
  if (!link) return skip(t, "table of contents");
  const tab = await openTab(t);
  await tab.reduceMotion();
  await tab.resize(1280);
  await tab.go(link);

  /** Jumps into the middle of the longest section, if it is longer than the window. Returns the link to it. */
  const jump = (): string => {
    const headings = [...document.querySelectorAll<HTMLAnchorElement>('#toc a[href^="#"]')].map(({ hash }) => {
      const heading = document.getElementById(decodeURIComponent(hash.slice(1)));
      return { hash, top: heading?.getBoundingClientRect().top ?? 0 };
    });
    let longest = { hash: "", middle: 0, height: window.innerHeight };
    for (const [index, { hash, top }] of headings.entries()) {
      const height = (headings[index + 1]?.top ?? top) - top;
      if (height > longest.height) longest = { hash, middle: top + height / 2, height };
    }
    window.scrollBy({ top: longest.middle, behavior: "instant" });
    return longest.hash;
  };
  const isMarked = (hash: string): boolean => {
    const marked = [...document.querySelectorAll<HTMLAnchorElement>("#toc [aria-current]")];
    return marked.length === 1 && marked[0]?.hash === hash;
  };
  for (const start of ["the start", "the end"]) {
    await tab.run((isEnd) => {
      const top = isEnd ? document.documentElement.scrollHeight : 0;
      window.scrollTo({ top, behavior: "instant" });
      return new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    }, start === "the end");
    const hash = await tab.run(jump);
    if (!hash) return skip(t, "long section in the latest post with a table of contents");
    await tab.until(isMarked, hash);
    t.diagnostic(`${link}: ${hash}, from ${start} of the post`);
  }
});

/**
 * Rules that go with :has() from a part that holds the whole text to something in it, for example ".post:has(.a) p".
 * With each change in that part, the browser computes the styles of everything again that such a rule can mean.
 */
const farReachingRules = (): string[] => {
  /** Cuts a selector at a sign that stands outside of brackets. Returns where. */
  const cutsIn = (selector: string, sign: RegExp): number[] => {
    let depth = 0;
    return Array.from(selector, (letter, index) => {
      if (/[([]/.test(letter)) depth += 1;
      else if (/[)\]]/.test(letter)) depth -= 1;
      return !depth && sign.test(letter) ? index : -1;
    }).filter((index) => index >= 0);
  };
  const selectorsIn = (list: string): string[] => {
    const cuts = [...cutsIn(list, /,/), list.length];
    return cuts.map((cut, index) => list.slice(index ? (cuts[index - 1] ?? 0) + 1 : 0, cut).trim());
  };
  /** What a selector means without its :has(), so that it also finds the elements for which that is false now. */
  const withoutHas = (selector: string): string => {
    const start = selector.indexOf(":has(");
    if (start < 0) return selector.replace(/:(?:not|is|where)\(\s*\)/g, "").replace(/(^|[\s>+~])$/, "$1*");
    let depth = 0;
    let end = start + ":has".length;
    do {
      if (selector[end] === "(") depth += 1;
      else if (selector[end] === ")") depth -= 1;
      end += 1;
    } while (depth);
    return withoutHas(selector.slice(0, start) + selector.slice(end));
  };
  /** The elements that a selector asks for what is in them, for the sake of others. ":has(+ b)" asks for a neighbor. */
  const askedBy = (selector: string): Element[] => {
    const cuts = cutsIn(selector, /\s/);
    return cuts.flatMap((cut, index) => {
      const part = selector.slice(index ? (cuts[index - 1] ?? 0) + 1 : 0, cut);
      if (!/:has\((?!\s*[+~])/.test(part)) return [];
      return [...document.querySelectorAll(withoutHas(selector.slice(0, cut)))];
    });
  };
  const rulesIn = (rules: CSSRuleList): CSSStyleRule[] =>
    [...rules].flatMap((rule) => {
      if (rule instanceof CSSStyleRule) return [rule];
      if (rule instanceof CSSMediaRule && !matchMedia(rule.conditionText).matches) return [];
      return rule instanceof CSSGroupingRule ? rulesIn(rule.cssRules) : [];
    });
  const holdsText = (element: Element): boolean =>
    element.matches(".post-content") || element.querySelector(".post-content") !== null;
  return [...document.styleSheets]
    .filter(({ href }) => !href || href.startsWith(location.origin))
    .flatMap(({ cssRules }) => rulesIn(cssRules))
    .filter(({ selectorText }) => selectorText.includes(":has("))
    .flatMap(({ selectorText }) => selectorsIn(selectorText))
    .filter((selector) => askedBy(selector).some(holdsText));
};

test("no rule looks into the whole text of a post for the sake of something else in it", async (t) => {
  const link = await postWith(/\sclass="?post-content\b/);
  if (!link) return skip(t, "post");
  const tab = await openTab(t);
  for (const width of [380, 1300]) {
    await tab.resize(width);
    await tab.go(link);
    assert.deepEqual(await tab.run(farReachingRules), [], `${link} at ${width} px`);
  }
  // Two rules that do so, one that is only for the part itself, and one that asks for what follows it.
  await tab.run(() => {
    const sheet = [...document.styleSheets].find(({ href }) => href?.startsWith(location.origin));
    for (const selector of [".post:has(.a) .b", ".post:not(:has(.c)) > p", ".post:has(.d)", ".post:has(+ .e) .f"]) {
      sheet?.insertRule(`${selector} { order: 1 }`, sheet.cssRules.length);
    }
  });
  assert.deepEqual(await tab.run(farReachingRules), [".post:has(.a) .b", ".post:not(:has(.c)) > p"]);
});

/**
 * Rules for the color of highlights that count although nothing on the page is colored. The browser then computes
 * such a color for each element, for each of these names.
 */
const idleHighlightRules = (): string[] => {
  const rulesIn = (rules: CSSRuleList): CSSStyleRule[] =>
    [...rules].flatMap((rule) =>
      rule instanceof CSSStyleRule ? [rule] : rule instanceof CSSGroupingRule ? rulesIn(rule.cssRules) : [],
    );
  return [...document.styleSheets]
    .filter(({ href }) => !href || href.startsWith(location.origin))
    .flatMap(({ cssRules }) => rulesIn(cssRules))
    .flatMap(({ selectorText }) => selectorText.split(/,\s*(?![^()]*\))/))
    .filter((selector) => {
      const [element = "", name] = selector.split("::highlight(");
      return name !== undefined && document.querySelector(element.replace(/(^|\s)$/, "$1*")) !== null;
    });
};

test("no rule for the color of a highlight counts on a post in which nothing is colored", async (t) => {
  const link = await postWith(/\sclass="?post-content\b/);
  if (!link) return skip(t, "post");
  const tab = await openTab(t);
  await tab.go(link);
  assert.deepEqual(await tab.run(idleHighlightRules), [], link);
  await tab.run(() => {
    const sheet = [...document.styleSheets].find(({ href }) => href?.startsWith(location.origin));
    sheet?.insertRule(".post-content ::highlight(a) { color: red }", sheet.cssRules.length);
    sheet?.insertRule(".no-such-part ::highlight(b) { color: red }", sheet.cssRules.length);
  });
  assert.deepEqual(await tab.run(idleHighlightRules), [".post-content ::highlight(a)"]);
});

test("the count of the table of contents stands beside its title, also with two digits", async (t) => {
  const link = await postWith(/\sclass="?article-contents__count\b/);
  if (!link) return skip(t, "table of contents");
  const tab = await openTab(t);
  const isBelowTitle = async (): Promise<boolean> => {
    const count = document.querySelector("#tocTitle .article-contents__count");
    const title = count?.previousElementSibling;
    if (!count?.firstChild || !title) throw new Error("No count after the title");
    count.firstChild.textContent = "88";
    await document.fonts.ready;
    return count.getBoundingClientRect().top >= title.getBoundingClientRect().bottom;
  };
  // The outline has a column of its own from 1200 px on, and the column is at its narrowest there.
  for (const width of [360, 1200, 1280, 1440]) {
    await tab.resize(width);
    await tab.go(link);
    assert.equal(await tab.run(isBelowTitle), false, `${link} at ${width} px`);
  }
});

test("a dot stands between two figures about the packages, and none where a line starts", async (t) => {
  const tab = await openTab(t);
  const findFigures = (): { isFirst: boolean; hasDot: boolean }[] => {
    const figures = [...document.querySelectorAll(".packages-meta > *")];
    figures[0]?.scrollIntoView({ block: "center", behavior: "instant" });
    const start = figures[0]?.getBoundingClientRect().left ?? 0;
    return figures.map((figure) => {
      const { left, top } = figure.getBoundingClientRect();
      // The dot is a pseudo-element of the figure, in the middle of the gap before it.
      return { isFirst: left - start < 1, hasDot: document.elementFromPoint(left - 12, top + 6) === figure };
    });
  };
  for (const width of [320, 480, 1280]) {
    await tab.resize(width);
    await tab.go("/packages/");
    const figures = await tab.run(findFigures);
    if (figures.length < 2) return skip(t, "figures about packages");
    assert.deepEqual(figures.map(({ hasDot }) => hasDot), figures.map(({ isFirst }) => !isFirst), `${width} px`);
    t.diagnostic(`${width} px: ${figures.length} figures on ${figures.filter(({ isFirst }) => isFirst).length} lines`);
  }
});

test("a footnote that the mouse has opened stays open once the reader clicks on its number", async (t) => {
  const link = await postWith(/\sclass="?footnote-ref\b/);
  if (!link) return skip(t, "footnotes");
  const tab = await openTab(t);
  await tab.go(link);
  if (!(await has(tab, 'script[src*="/footnotes."], script[data-footnotes]'))) return skip(t, "popovers for its footnotes");
  const number = ".footnote-popover__btn";
  const isOpen = (wanted: boolean): boolean => (document.querySelector(":popover-open") !== null) === wanted;
  const hasFocus = (wanted: string): boolean => document.activeElement?.matches(wanted) ?? false;
  const wait = (time: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, time));

  await tab.hover(number);
  await tab.until(isOpen, true);
  await tab.click(number);
  await tab.until(hasFocus, ".footnote-popover");
  await tab.hover(".header");
  await tab.run(wait, 400); // Without the click it closes when the mouse has been away for 280 ms.
  assert.equal(await tab.run(isOpen, true), true);
  await tab.press("Escape");
  await tab.until(isOpen, false);
  assert.equal(await tab.run(hasFocus, number), true);

  await tab.click(number);
  await tab.until(isOpen, true);
  await tab.click(number);
  await tab.run(wait, 400);
  assert.equal(await tab.run(isOpen, false), true);

  // Chrome takes the focus away when a screen reader comes to plain words.
  await tab.click(number);
  await tab.until(hasFocus, ".footnote-popover");
  await tab.run(() => (document.activeElement as HTMLElement).blur());
  await tab.press("Escape");
  await tab.until(isOpen, false);
  assert.equal(await tab.run(hasFocus, number), true);
});

/** Gives the first link in the text that leads to another page of the site an ID. */
const markLinkToPage = (): boolean => {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? location.href;
  const link = [...document.querySelectorAll<HTMLAnchorElement>(".post-content :is(p, li) > a[href]")].find(
    (link) =>
      [location.origin, new URL(canonical).origin].includes(link.origin) &&
      link.pathname.endsWith("/") &&
      link.pathname !== location.pathname &&
      link.checkVisibility(),
  );
  if (link) link.id = "link-to-page";
  return link !== undefined;
};

/** How far the open preview is from the edges of the window and from its link. Less than 0 is too far. */
const roomAroundPreview = (link: string): number[] => {
  const line = document.querySelector(link)?.getClientRects()[0];
  const box = document.querySelector(".link-preview:popover-open")?.getBoundingClientRect();
  if (!line || !box) throw new Error("No preview is open");
  const { clientWidth, clientHeight } = document.documentElement;
  const toLink = Math.max(line.top - box.bottom, box.top - line.bottom);
  return [box.left, clientWidth - box.right, box.top, clientHeight - box.bottom, toLink].map(Math.round);
};

test("the mouse shows a preview of a page beside its link, and a key turns the previews off", async (t) => {
  const tab = await openTab(t);
  await tab.reduceMotion();
  const post = await findInPosts(tab, markLinkToPage);
  if (!post) return skip(t, "links from one post to another page");
  if (!(await has(tab, 'script[src*="/link-previews."], script[data-link-previews]'))) return skip(t, "previews of links");
  const link = "#link-to-page";
  const isOpen = (wanted: boolean): boolean =>
    (document.querySelector(".link-preview:popover-open") !== null) === wanted;
  const wait = (time: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, time));

  for (const width of [390, 1280]) {
    await tab.resize(width);
    await tab.hover(link);
    await tab.until(isOpen, true);
    const room = await tab.run(roomAroundPreview, link);
    assert.ok(room.every((distance) => distance >= 0), `${width} px: ${room.join(", ")}`);
    assert.notEqual((await tab.run(textsShown, ".link-preview__title")).join(), "");
    await tab.hover(".link-preview__title");
    await tab.run(wait, 500); // It closes when the mouse has been away from it and from the link for 280 ms.
    assert.equal(await tab.run(isOpen, true), true);
    await tab.press("Escape");
    assert.equal(await tab.run(isOpen, false), true);
    await tab.hover(".header");
  }

  if (!(await has(tab, "#link-previews-enabled"))) return skip(t, "list of keyboard shortcuts");
  await tab.press("l");
  await tab.until(() => {
    const status = document.querySelector(".link-previews-status")?.textContent ?? "";
    return status.startsWith("Link previews are off");
  });
  await tab.hover(link);
  await tab.run(wait, 800);
  assert.equal(await tab.run(isOpen, false), true);
});

/** Gives the first link that has a preview of another site an ID. */
const markLinkToOtherSite = async (): Promise<{ host: string; title: string }> => {
  const file = document.querySelector<HTMLElement>("script[data-other-sites]")?.dataset.otherSites ?? "";
  const previews: Record<string, { title: string }> = await (await fetch(file)).json();
  for (const link of document.querySelectorAll<HTMLAnchorElement>(".post-content :is(p, li) > a[href]")) {
    const preview = previews[(link.getAttribute("href") ?? "").replace(/#.*$/, "")];
    if (!preview || !link.textContent?.trim() || !link.checkVisibility()) continue;
    link.id = "link-to-other-site";
    return { host: link.host, title: preview.title };
  }
  throw new Error("No link on this page has a preview of another site");
};

test("a link to another site has a preview, and the browser does not ask that site for it", async (t) => {
  const link = await postWith(/ data-other-sites=/);
  if (!link) return skip(t, "previews of links to other sites");
  const tab = await openTab(t);
  await tab.reduceMotion();
  await tab.go(link);
  const { host, title } = await tab.run(markLinkToOtherSite);
  await tab.hover("#link-to-other-site");
  await tab.until((wanted) => {
    const shown = document.querySelector(".link-preview:popover-open .link-preview__title");
    return shown?.textContent === wanted;
  }, title);
  assert.deepEqual(tab.requests.filter((address) => new URL(address).host === host), []);
});

test("the search page finds a post by its title, and shows it again after going back", async (t) => {
  const tab = await openTab(t);
  await tab.go("/search/");
  await tab.click("#search-query");
  await tab.type(post.title);
  await tab.until(isFound, post.link);
  assert.equal(await tab.run(() => new URLSearchParams(location.search).get("q")), post.title);

  await leaveAndComeBack(t, tab, async () => {
    await tab.click(`#search-results a.search-link[href$="${post.link}"]`);
    await tab.until(isOnPage, post.link);
  });
  await tab.until(isFound, post.link);
  assert.equal(await tab.run(() => document.querySelector<HTMLInputElement>("#search-query")?.value), post.title);
});

test("the site's own index answers when Pagefind does not", async (t) => {
  const tab = await openTab(t);
  await tab.block(["*/pagefind/*"]);
  await tab.go(`/search/?q=${encodeURIComponent(post.title)}`);
  await tab.until(isFound, post.link);
  assert.deepEqual(indexFiles(tab), await expectedFiles(tab, "form.search-container"));
});

test("the page for a wrong address suggests the post that the reader may have meant", async (t) => {
  const tab = await openTab(t);
  await tab.go(post.link.replace(/.\/?$/, "/")); // Its last letter is missing.
  if (!(await has(tab, "#not-found-suggestions"))) return skip(t, "suggestions for wrong addresses");
  const isSuggested = (link: string): boolean =>
    document.querySelector(`#not-found-suggestions:not([hidden]) a[href$="${link}"]`) !== null;
  await tab.until(isSuggested, post.link);
  // The text of all pages is most of the index, and is not needed here.
  assert.deepEqual(indexFiles(tab), (await expectedFiles(tab, "#not-found-suggestions")).slice(0, 1));
});

test("the palette opens with a key, finds a post, and gives the focus back", async (t) => {
  const tab = await openTab(t);
  await tab.go("/");
  if (!(await has(tab, "a[data-command-palette-open]"))) return skip(t, "command palette");
  const isOpen = (wanted: boolean): boolean => (document.querySelector("dialog[open]") !== null) === wanted;
  const link = "a[data-command-palette-open]";
  await tab.run((wanted) => document.querySelector<HTMLElement>(wanted)?.focus(), link);

  await tab.press("k", { ctrlKey: true });
  const status = "Quick commands and recent posts";
  await tab.until((text) => document.querySelector("#command-palette-status")?.textContent === text, status);
  const files = await expectedFiles(tab, "#command-palette");
  assert.deepEqual(indexFiles(tab), files.slice(0, 1));
  await tab.press("Escape");
  await tab.until(isOpen, false);
  assert.equal(await tab.run((wanted) => document.activeElement?.matches(wanted), link), true);

  await tab.press("/");
  await tab.until(isOpen, true);
  await tab.type(post.title);
  const isFirst = (title: string): boolean =>
    document.querySelector("#command-palette-opt-0 .command-palette__title")?.textContent === title;
  await tab.until(isFirst, post.title);
  assert.deepEqual(indexFiles(tab), files);
  await tab.press("Escape"); // It closes the palette with words in the field, too.
  await tab.until(isOpen, false);
  await tab.press("/");
  await tab.until(isFirst, post.title);
  await tab.press("Enter");
  await tab.until(isOnPage, post.link);
});

test("the command palette opens with > and its trigger, even alongside DocSearch", async (t) => {
  const tab = await openTab(t);
  await tab.go("/");
  if (!(await has(tab, "#command-palette"))) return skip(t, "command palette");
  const isOpen = (wanted: boolean): boolean => (document.querySelector("#command-palette[open]") !== null) === wanted;
  const status = "Quick commands and recent posts";
  const trigger = (await has(tab, "button[data-command-palette-trigger]"))
    ? "button[data-command-palette-trigger]"
    : "button[data-command-palette-open]";
  await tab.click(trigger);
  await tab.until((text) => document.querySelector("#command-palette-status")?.textContent === text, status);
  await tab.press("Escape");
  await tab.until(isOpen, false);
  assert.equal(await tab.run((wanted) => document.activeElement?.matches(wanted), trigger), true);

  await tab.press(">");
  await tab.until(isOpen, true);
  await tab.type(post.title);
  const isFirst = (title: string): boolean =>
    document.querySelector("#command-palette-opt-0 .command-palette__title")?.textContent === title;
  await tab.until(isFirst, post.title);
  await tab.press("Enter");
  await tab.until(isOnPage, post.link);
});

test("DocSearch opens with a key, and the search page takes over when Algolia does not answer", async (t) => {
  const tab = await openTab(t, /^RetryError/); // DocSearch throws it once more for the console.
  await tab.go("/");
  if (!(await has(tab, "#docsearch-footer"))) return skip(t, "DocSearch");
  const isLoading = (): boolean => document.querySelector("#docsearch-footer[aria-busy]") !== null;
  const isReady = (): boolean => document.activeElement?.matches(".DocSearch-Input") ?? false;

  await tab.run(() => {
    const note = Object.assign(document.createElement("div"), { id: "note", popover: "auto" });
    document.body.append(note);
    note.showPopover();
  });
  await tab.press("k", { ctrlKey: true });
  assert.equal(await tab.run(isLoading), false, "An open popover keeps the keys");
  await tab.run(() => document.querySelector("#note")?.remove());

  await tab.press("k", { ctrlKey: true });
  await tab.until(isReady);
  // Chrome puts the focus in the field, and DocSearch listens for Escape one frame later.
  await tab.run(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
  assert.deepEqual(await tab.namesOf("dialog"), ["Search"]);
  await tab.press("Escape");
  await tab.until(() => document.querySelector(".DocSearch-Modal") === null);
  await tab.press("/");
  await tab.until(isReady);
  await tab.type(post.title);
  await tab.until(isOnPage, "/search/");
  assert.equal(await tab.run(() => new URLSearchParams(location.search).get("q")), post.title);
  await tab.until(isFound, post.link);
});

test("the search page finds only what is in the sections that are switched on", async (t) => {
  const tab = await openTab(t);
  await tab.go("/search/");
  const switches = 'input[name="search-section"]';
  const sections = await tab.run(
    (wanted) => [...document.querySelectorAll<HTMLInputElement>(wanted)].map(({ value }) => value),
    switches,
  );
  const [first = "", second = ""] = sections.filter((name) => rows.some(({ section }) => section === name));
  if (!second) return skip(t, "second section to search in");

  // The word on the most pages of both sections. A search does not have to read every part of a page.
  const pagesWithWords = (name: string): Map<string, number> => {
    const pages = new Map<string, number>();
    for (const { contents } of rows.filter(({ section }) => section === name)) {
      const words = new Set(contents.toLowerCase().match(/\b[a-z]{6,}\b/g));
      for (const word of words) pages.set(word, (pages.get(word) ?? 0) + 1);
    }
    return pages;
  };
  const inFirst = pagesWithWords(first);
  const inSecond = pagesWithWords(second);
  const spread = (word: string): number => (inFirst.get(word) ?? 0) * (inSecond.get(word) ?? 0);
  const word = [...inFirst.keys()].reduce((best, other) => (spread(other) > spread(best) ? other : best), "");
  if (!word) return skip(t, "word in both sections");
  for (const wanted of [first, second]) {
    await tab.go(`/search/?q=${word}&section=${wanted}`);
    await tab.until(() => document.querySelector("#search-results a.search-link") !== null);
    const paths = await tab.run(() =>
      [...document.querySelectorAll<HTMLAnchorElement>("#search-results a.search-link")].map((link) => link.pathname),
    );
    const found = paths.map((path) => rows.find(({ link }) => new URL(link, site.origin).pathname === path)?.section);
    assert.deepEqual([...new Set(found)], [wanted], `${word} in ${wanted}`);
  }
});

test("the series with the latest post comes first", async (t) => {
  const tab = await openTab(t);
  await tab.go("/series/");
  const dates = await tab.run(() =>
    [...document.querySelectorAll<HTMLElement>("[data-collections-item]")].map(({ dataset }) => Number(dataset.updated)),
  );
  if (dates.length < 2) return skip(t, "second series");
  assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
});

/** The lists that a reader can filter, each with its field and what holds the names. */
const LISTS = [
  {
    path: "/stats/",
    list: "[data-meerkat-rollup]:not([data-meerkat-embedded])",
    field: "[data-meerkat-filter]",
    names: ".meerkat-project__name",
  },
  { path: "/series/", list: "[data-collections-root]", field: "[data-collections-filter]", names: ".collection-title" },
  { path: "/packages/", list: "[data-packages-catalog]", field: "[data-pkg-filter]", names: ".pkg-row__name" },
  { path: "/tags/", list: "main", field: "#tag-query", names: "#tag-list a > span:first-child" },
];

/** Hides a part of a list with a name from its end, or all of it. Returns what this has typed into the field. */
async function narrowDown(tab: Tab, field: string, names: string): Promise<string> {
  const all = await tab.run(textsShown, names);
  await tab.click(field);
  for (const name of all.slice(-5).reverse()) {
    await tab.type(name);
    const matching = await tab.run(textsShown, names);
    assert.ok(matching.includes(name), `${name} does not find itself`);
    if (matching.length !== all.length) return name;
    await tab.press("Escape");
  }
  const nowhere = "zzzzzz";
  await tab.type(nowhere);
  assert.deepEqual(await tab.run(textsShown, names), []);
  return nowhere;
}

for (const { path, list, field, names } of LISTS) {
  test(`the list on ${path} is still filtered after going back`, async (t) => {
    const tab = await openTab(t);
    await tab.reduceMotion();
    await tab.go(path);
    // Only a list that is alone on its page keeps its state in the address.
    const lists = await tab.run((wanted) => document.querySelectorAll(wanted).length, list);
    if (lists !== 1) return skip(t, `single list on ${path}`);
    const [input, items] = [`${list} ${field}`, `${list} ${names}`];
    if (!(await has(tab, input))) return skip(t, `filter on ${path}`);
    if (!(await tab.run(textsShown, items)).length) return skip(t, `names in the list on ${path}`);

    const name = await narrowDown(tab, input, items);
    const matching = await tab.run(textsShown, items);
    const isKept = await leaveAndComeBack(t, tab, () => tab.go("/"));
    const hasText = (wanted: string, text: string): boolean =>
      document.querySelector<HTMLInputElement>(wanted)?.value === text;
    await tab.until(hasText, input, name);
    assert.deepEqual(await tab.run(textsShown, items), matching);
    const hasFocus = (wanted: string): boolean => document.activeElement === document.querySelector(wanted);
    if (isKept) assert.ok(await tab.run(hasFocus, input), "The field has lost the focus");
  });
}

test("the repositories with write access are downloaded once the reader opens them", async (t) => {
  const tab = await openTab(t);
  await tab.reduceMotion();
  await tab.go("/packages/");
  const [json, packed] = await tab.run(() => {
    const settings = document.querySelector<HTMLElement>("[data-write-access]")?.dataset;
    const addressOf = (file?: string): string | undefined => file && new URL(file, location.href).href;
    return [addressOf(settings?.writeAccessSrc), addressOf(settings?.writeAccessPacked)];
  });
  if (!json) return skip(t, "list of repositories");
  const downloads = (): string[] => tab.requests.filter((address) => address === json || address === packed);
  assert.deepEqual(downloads(), []);
  await tab.click("[data-write-access] > summary");
  await tab.until(() => !/^(?:Loading…)?$/.test(document.querySelector("[data-wa-status]")?.textContent ?? ""));
  assert.deepEqual(downloads(), [packed ?? json]);
  const [status = ""] = await tab.run(textsShown, "[data-wa-status]");
  assert.doesNotMatch(status, /^Could not/);

  const names = "[data-wa-orgs] .wa__org-name";
  const name = (await tab.run(textsShown, names)).at(-1);
  if (!name) return skip(t, "organizations in its list of repositories");
  await tab.click("[data-wa-org-filter]");
  await tab.type(name);
  const matching = await tab.run(textsShown, names);
  assert.ok(matching.includes(name));
  assert.deepEqual(matching.filter((text) => !text.toLowerCase().includes(name.toLowerCase())), []);

  await tab.click("[data-wa-orgs] button:not([hidden])");
  assert.equal(await tab.run(() => document.activeElement?.matches("[data-wa-repos-title]")), true);
  assert.deepEqual(await tab.run(textsShown, "[data-wa-repos-title]"), matching.slice(0, 1));
});

// Node counts a test as skipped even when something fails after it, so this is a test of its own, and the last one.
test("no script has failed on any of these pages", () => {
  assert.deepEqual(problems, []);
});
