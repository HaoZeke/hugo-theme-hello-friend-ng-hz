// The light and the dark theme, and the parts of a page that have to be told about it.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { click, comeBack, type Device, find, openPage, settle } from "./test-support/page.ts";

const MARKUP = `
  <style>
    body { --bg-header: #fafafa; }
    body.dark-theme { --bg-header: #252627; }
  </style>
  <meta name="theme-color" content="#111" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#222" media="(prefers-color-scheme: dark)">
  <button hidden type="button" id="toggleTheme" aria-pressed="false">Dark theme</button>`;

interface Reader extends Partial<Device> {
  /** The default of the site. */
  usual?: "light" | "dark" | "auto";
  /** What the reader has chosen before. */
  chosen?: string;
}

async function openThemed(t: TestContext, markup = "", { usual = "dark", chosen, ...device }: Reader = {}) {
  const page = openPage(t, MARKUP + markup);
  Object.assign(document.documentElement.dataset, { theme: usual, defaultTheme: usual });
  if (chosen) localStorage.setItem("theme", chosen);
  page.change(device);
  await page.run("theme-init.ts");
  await page.run("theme.ts");
  return page;
}

/** The theme of the page. Everything that shows it has to agree. */
function shownTheme(): string | undefined {
  const { theme } = document.documentElement.dataset;
  assert.equal(document.body.classList.contains("dark-theme"), theme === "dark");
  assert.equal(find("#toggleTheme").getAttribute("aria-pressed"), String(theme === "dark"));
  return theme;
}

/** What another tab does when the reader changes something there. */
function chooseElsewhere(theme: string | null): void {
  if (theme) localStorage.setItem("theme", theme);
  else localStorage.clear();
  window.dispatchEvent(Object.assign(new Event("storage"), { key: theme && "theme" }));
}

test("a page starts with the reader's choice, or else with the default that the system does not overrule", async (t) => {
  for (const [usual, prefersColorScheme, chosen, expected] of [
    ["dark", "light", "dark", "dark"],
    ["light", "dark", "light", "light"],
    ["dark", "dark", undefined, "dark"],
    ["dark", "light", undefined, "light"],
    ["light", "dark", undefined, "dark"],
    ["light", "light", undefined, "light"],
    ["auto", "dark", undefined, "dark"],
    ["auto", "light", undefined, "light"],
    ["auto", "light", "blue", "light"],
  ] as const) {
    const page = openPage(t, "");
    Object.assign(document.documentElement.dataset, { theme: usual, defaultTheme: usual });
    if (chosen) localStorage.setItem("theme", chosen);
    page.change({ prefersColorScheme });
    await page.run("theme-init.ts");
    const { theme } = document.documentElement.dataset;
    assert.equal(theme, expected, `${usual}, ${prefersColorScheme}, ${chosen}`);
    assert.equal(document.body.classList.contains("dark-theme"), theme === "dark");
  }
});

test("the button switches the theme and the site remembers it", async (t) => {
  await openThemed(t, "", { chosen: "light" });
  const button = find("#toggleTheme");
  assert.equal(button.hidden, false);
  assert.equal(shownTheme(), "light");
  click(button);
  assert.equal(shownTheme(), "dark");
  assert.equal(localStorage.getItem("theme"), "dark");
  click(button);
  assert.equal(shownTheme(), "light");
  assert.equal(localStorage.getItem("theme"), "light");
});

test("a choice in another tab counts here too", async (t) => {
  await openThemed(t, "", { prefersColorScheme: "dark" });
  chooseElsewhere("light");
  assert.equal(shownTheme(), "light");
  chooseElsewhere(null);
  assert.equal(shownTheme(), "dark");
});

test("a page that comes back has the theme that the reader has chosen in the meantime", async (t) => {
  await openThemed(t, "", { chosen: "dark" });
  localStorage.setItem("theme", "light");
  comeBack();
  assert.equal(shownTheme(), "light");
});

test("the page follows the system until the reader chooses", async (t) => {
  const page = await openThemed(t, "", { usual: "auto" });
  page.change({ prefersColorScheme: "dark" });
  assert.equal(shownTheme(), "dark");
  click(find("#toggleTheme"));
  page.change({ prefersColorScheme: "light" });
  page.change({ prefersColorScheme: "dark" });
  assert.equal(shownTheme(), "light");
});

/** The colors that the browser gets for its own bars. */
const barColors = () => [...document.querySelectorAll("meta")].map((tag) => tag.content);

test("the browser's bars and OokCite's lists get the theme", async (t) => {
  await openThemed(t, `<ookcite-collection theme="auto"></ookcite-collection>`, { chosen: "dark" });
  await settle();
  assert.deepEqual(barColors(), ["#252627", "#252627"]);
  assert.equal(find("ookcite-collection").getAttribute("theme"), "dark");
  click(find("#toggleTheme"));
  await settle();
  assert.deepEqual(barColors(), ["#fafafa", "#fafafa"]);
  assert.equal(find("ookcite-collection").getAttribute("theme"), "light");
});

test("the browser's bars keep the colors of the page when the header has no plain color", async (t) => {
  await openThemed(t, "<style>body { --bg-header: linear-gradient(#fafafa, #eee); }</style>", { chosen: "light" });
  await settle();
  assert.deepEqual(barColors(), ["#111", "#222"]);
});

test("an Antics widget without a theme of its own is loaded again with that of the page", async (t) => {
  const widget = (theme: string, address: string): string =>
    `<iframe class="antics-widget__frame" data-antics-widget-theme="${theme}" height="220" src="${address}"></iframe>`;
  const addresses = () => [...document.querySelectorAll("iframe")].map((frame) => frame.src);
  await openThemed(
    t,
    widget("auto", "https://antics.example/w?site=a&theme=dark") +
      widget("light", "https://antics.example/w?site=b&theme=light") +
      widget("auto", "http://antics.example/w?site=c&theme=dark"),
    { chosen: "dark" },
  );
  const [first, second] = document.querySelectorAll("iframe");
  click(find("#toggleTheme"));
  await settle();
  assert.deepEqual(addresses(), [
    "https://antics.example/w?site=a&theme=light",
    "https://antics.example/w?site=b&theme=light",
    "http://antics.example/w?site=c&theme=dark",
  ]);
  const [next, same] = document.querySelectorAll("iframe");
  assert.equal(next?.getAttribute("height"), "220");
  assert.notEqual(next, first, "A new address in the same frame would add a step to the Back button");
  assert.equal(same, second);
});

/** Stands in for the page that a frame has loaded. */
function loadFrame(frame: HTMLIFrameElement) {
  const messages: unknown[] = [];
  const page = {
    postMessage: (message: { theme: string }, origin: string) => void messages.push([message.theme, origin]),
  } as unknown as Window;
  Object.defineProperty(frame, "contentWindow", { value: page });
  frame.dispatchEvent(new Event("load"));
  return {
    /** What it was sent since the last time. */
    received: () => messages.splice(0),
    send: (data: unknown, origin = "https://talk.example") =>
      window.dispatchEvent(new window.MessageEvent("message", { data, origin, source: page })),
  };
}

const COMMENTS = `
  <div id="ttech-comments" data-babbler-host="https://talk.example/app" data-babbler-theme="auto">
    <iframe src="https://talk.example/app/embed.html"></iframe>
  </div>`;

test("Babbler's frame is told the theme when it has loaded, when it asks, and when the theme changes", async (t) => {
  await openThemed(t, COMMENTS, { chosen: "dark" });
  const frame = loadFrame(find<HTMLIFrameElement>("iframe"));
  assert.deepEqual(frame.received(), [["dark", "https://talk.example"]]);
  click(find("#toggleTheme"));
  await settle();
  assert.deepEqual(frame.received(), [["light", "https://talk.example"]]);
  frame.send({ type: "ttech-comments-theme-request" });
  assert.deepEqual(frame.received(), [["light", "https://talk.example"]]);
});

test("Babbler's frame can be added later, name its own host and have a theme of its own", async (t) => {
  await openThemed(t, `<div id="ttech-comments" data-babbler-theme="light"></div>`, { chosen: "dark" });
  const added = document.createElement("iframe");
  added.dataset.babblerOrigin = "https://other.example";
  find("#ttech-comments").append(added);
  assert.deepEqual(loadFrame(added).received(), [["light", "https://other.example"]]);
});

test("a frame that is still empty gets no message, which the browser would report as an error", async (t) => {
  const page = openPage(t, MARKUP + COMMENTS);
  const frame = find<HTMLIFrameElement>("iframe");
  Object.defineProperty(frame, "contentDocument", { value: { URL: "about:blank" } });
  const { received } = loadFrame(frame);
  await page.run("theme.ts");
  assert.deepEqual(received(), []);
});

test("Babbler's frame gets the height that it asks for, within limits, and only from its own host", async (t) => {
  await openThemed(t, COMMENTS);
  const { style } = find("iframe");
  const { send } = loadFrame(find<HTMLIFrameElement>("iframe"));
  for (const [height, expected] of [
    [640.4, "640px"],
    ["700", "700px"],
    [20, "120px"],
    [1e6, "12000px"],
    [Number.NaN, "12000px"],
    ["", "12000px"],
    [{}, "12000px"],
  ] as const) {
    send({ type: "ttech-comments-resize", height });
    assert.equal(style.height, expected, String(height));
  }
  send({ type: "ttech-comments-resize", height: 300 }, "https://evil.example");
  send({ type: "something-else", height: 300 });
  send("ttech-comments-resize");
  send(null);
  assert.equal(style.height, "12000px");
});

// The last test here, because the choice that could not be stored stays in memory.
test("a choice that the browser does not store holds for this page", async (t) => {
  const page = await openThemed(t, "", { chosen: "dark" });
  Object.defineProperty(globalThis, "localStorage", {
    get: () => {
      throw new Error("Blocked");
    },
    configurable: true,
  });
  click(find("#toggleTheme"));
  assert.equal(shownTheme(), "light");
  comeBack();
  page.change({ prefersColorScheme: "dark" });
  assert.equal(shownTheme(), "light");
});
