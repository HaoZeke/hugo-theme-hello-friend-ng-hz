// The switch for a line of its own for every sentence, and the marks that the page still needs.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { answerImports } from "./test-support/network.ts";
import { type TestPage, click, comeBack, find, openPage, settle, until } from "./test-support/page.ts";

const BUTTON = `<button type="button" hidden class="sembr-toggle" aria-pressed="false">
  One sentence per line <span aria-hidden="true" class="sembr-state">off</span>
</button>`;
const MARK = '<span class="snapper-br"></span>';

/** Opens a post. The settings are those that the page layout writes on <html>. */
function openPost(t: TestContext, content: string, settings: Record<string, string> = {}): TestPage {
  const page = openPage(t, `<article>${content}</article>${BUTTON}`);
  Object.assign(document.documentElement.dataset, { sembrDefault: "off", ...settings });
  return page;
}

/** The markup of an element, with "|" for each mark. */
const linesOf = (selector: string): string => find(selector).innerHTML.replaceAll(MARK, "|");

/** What the page and its button show. */
function state(): (string | null | undefined | boolean)[] {
  const button = find(".sembr-toggle");
  const { sembr } = document.documentElement.dataset;
  return [sembr, button.hidden, button.getAttribute("aria-pressed"), find(".sembr-state", button).textContent];
}

const ON = ["on", false, "true", "on"];
const OFF = ["off", false, "false", "off"];

function changeInOtherTab(name: string, value: string): void {
  localStorage.setItem(name, value);
  window.dispatchEvent(Object.assign(new Event("storage"), { key: name }));
}

test("the button gives every sentence a line, and the choice is kept", async (t) => {
  const page = openPost(t, "<p>One <b>word. </b>Two. (<i>Three.</i>) Four</p>");
  await page.run("sembr.ts");
  assert.deepEqual(state(), OFF);
  assert.equal(linesOf("p"), "One <b>word. </b>Two. (<i>Three.</i>) Four");

  click(find(".sembr-state"));
  assert.deepEqual(state(), ON);
  await settle();
  const marked = "One <b>word. </b>|Two. |(<i>Three.</i>) |Four";
  assert.equal(linesOf("p"), marked);
  assert.equal(find("p").textContent, "One word. Two. (Three.) Four");
  assert.equal(localStorage.getItem("sembr"), "on");

  window.toggleSembr?.();
  assert.deepEqual(state(), OFF);
  assert.equal(localStorage.getItem("sembr"), "off");
  window.toggleSembr?.();
  await settle();
  assert.deepEqual(state(), ON);
  assert.equal(linesOf("p"), marked);
});

test("a choice on another page shows here as well", async (t) => {
  await openPost(t, "<p>One. Two.</p>").run("sembr.ts");
  changeInOtherTab("sembr", "on");
  assert.deepEqual(state(), ON);
  localStorage.setItem("sembr", "off");
  changeInOtherTab("theme", "light");
  assert.deepEqual(state(), ON);
  comeBack();
  assert.deepEqual(state(), OFF);
});

test("the site says what is usual, until the reader chooses", async (t) => {
  const page = openPost(t, "<p>One. Two.</p>", { sembrDefault: "on" });
  await page.run("theme-init.ts");
  assert.equal(document.documentElement.dataset.sembr, "on"); // Before the text is drawn.
  await page.run("sembr.ts");
  assert.deepEqual(state(), ON);
  click(find(".sembr-toggle"));
  await page.run("theme-init.ts");
  assert.equal(document.documentElement.dataset.sembr, "off");
});

test("a page without this choice is left alone", async (t) => {
  const page = openPage(t, "<article><p>One. Two.</p></article>");
  localStorage.setItem("sembr", "on");
  await page.run("theme-init.ts");
  assert.equal(document.documentElement.dataset.sembr, undefined);
});

test("a copy of the page layout without the settings takes them from the script", async (t) => {
  const page = openPage(t, `<article><p>One. Two.</p></article>${BUTTON}<script data-sembr-default="on"></script>`);
  Object.defineProperty(document, "currentScript", { value: find("script"), configurable: true });
  await page.run("sembr.ts");
  assert.deepEqual(state(), ON);
});

test("only text for reading gets marks", async (t) => {
  const others = ["meerkat-rollup", "cite-this-page", "csl-entry", "link-preview", "no-sembr", "ttech-comments"];
  const parts = others.map((name) => `<div class="${name}"><p>One. Two.</p></div>`).join("");
  const page = openPost(t, `${parts}<p id="text">One. Two.</p>`, { sembrDefault: "on" });
  await page.run("sembr.ts");
  await settle();
  assert.equal(linesOf("#text"), "One. |Two.");
  assert.equal(document.querySelectorAll(".snapper-br").length, 1);
});

test("the number of a footnote stays with its sentence, also as a button", async (t) => {
  const numbers = [
    '<sup><a class="footnote-ref" href="#fn:1">1</a></sup>',
    '<sup><button class="footnote-popover__btn">1</button></sup>',
    '<span class="littlefoot"><button>1</button></span>',
  ];
  const text = numbers.map((number) => `<p>One.${number} Two.</p><p>一。${number}二</p>`).join("");
  await openPost(t, `<div id="all">${text}</div>`, { sembrDefault: "on" }).run("sembr.ts");
  await settle();
  assert.equal(linesOf("#all").replaceAll(' data-snapper-done=""', ""), text.replaceAll(" Two", " |Two").replaceAll("二", "|二"));
});

test("marks that came with the page stay as they are", async (t) => {
  const prepared = `<p data-snapper-done>One. Two. ${MARK}Three.</p>`;
  const page = openPost(t, prepared, { sembrDefault: "on", snapperWasm: "/snapper_fmt.js" });
  const requests = answerImports(() => ({}));
  await page.run("sembr.ts");
  await settle();
  assert.equal(linesOf("p"), "One. Two. |Three.");
  assert.deepEqual(requests, []);
});

test("with only prepared marks, just the lines of the author get one", async (t) => {
  const page = openPost(t, '<p id="a">One. Two.</p><p id="b">One.\nTwo.</p>', { sembrDefault: "on", snapperEngine: "precomputed" });
  await page.run("sembr.ts");
  await settle();
  assert.equal(linesOf("#a"), "One. Two.");
  assert.equal(linesOf("#b"), "One.\n|Two.");
});

/** Snapper as a site has it. `calls` gets the options that it is given. */
function snapper(calls: unknown[][], formatText = (text: string): string => text.replaceAll("; ", ";\n")) {
  const setter =
    (name: string) =>
    (value: unknown): void =>
      void calls.push([name, value]);
  class WasmConfig {
    set_format = setter("format");
    set_lang = setter("lang");
    set_max_width = setter("width");
    add_abbreviation = setter("abbreviation");
    set_clause_breaks = setter("clauses");
  }
  return { default: async () => {}, WasmConfig, WasmFormat: { Plaintext: 4 }, formatText };
}

test("sentence breaks leave the text intact until MathJax has used its offsets", async (t) => {
  const source = String.raw`One. Two. Three with \(x\).`;
  const page = openPost(t, `<p>${source}</p>`, { sembrDefault: "on" });
  let finish = (): void => {};
  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });
  Object.assign(window, { MathJax: { startup: { promise } } });
  const text = find("p").firstChild as Text;
  const start = source.indexOf("\\(");
  await page.run("sembr.ts");
  await settle();
  assert.equal(text.data, source);
  const formula = document.createElement("mjx-container");
  formula.textContent = "x";
  text.splitText(start).replaceWith(formula, ".");
  finish();
  await until(() => document.querySelector(".snapper-br") !== null);
  assert.equal(linesOf("p"), "One. |Two. |Three with <mjx-container>x</mjx-container>.");
});

test("a failed typesetter leaves the original sentences available", async (t) => {
  const page = openPost(t, "<p>One. Two.</p>", { sembrDefault: "on" });
  let fail = (): void => {};
  const promise = new Promise<void>((_, reject) => {
    fail = () => reject(new Error("No formulas available"));
  });
  Object.assign(window, { MathJax: { startup: { promise } } });
  await page.run("sembr.ts");
  await settle();
  assert.equal(linesOf("p"), "One. Two.");
  fail();
  await until(() => document.querySelector(".snapper-br") !== null);
  assert.equal(linesOf("p"), "One. |Two.");
});

test("a site can have Snapper find the sentences, with its options", async (t) => {
  const calls: unknown[][] = [];
  let start = (): void => {};
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const requests = answerImports(() => ({ ...snapper(calls), default: () => started }));
  const page = openPost(t, String.raw`<p>One; \(x; y\); two.</p><p>Only one</p>`, {
    sembrDefault: "on",
    snapperWasm: "/snapper-wasm/snapper_fmt.js",
    snapperLang: "de",
    snapperClauseBreaks: "true",
    snapperLowercaseStarts: "false",
    snapperMaxWidth: "20",
    snapperExtraAbbr: "Abb.,Nr.",
  });
  await page.run("sembr.ts");
  // MathJax can be faster than Snapper.
  const [text] = find("p:first-child").childNodes;
  const formula = document.createElement("mjx-container");
  formula.textContent = "x; y";
  text?.replaceWith("One; ", formula, "; two.");
  start();
  await until(() => document.querySelector(".snapper-br") !== null);
  assert.equal(linesOf("p:first-child"), "One; |<mjx-container>x; y</mjx-container>; |two.");
  assert.deepEqual(requests, ["https://example.com/snapper-wasm/snapper_fmt.js"]);
  assert.deepEqual(calls, [
    ["format", 4],
    ["lang", "de"],
    ["clauses", true],
    ["width", 20],
    ["abbreviation", "Abb."],
    ["abbreviation", "Nr."],
  ]);
});

test("the simple rules help out when Snapper fails, and new text asks for it again", async (t) => {
  let isBroken = true;
  const requests = answerImports(() => {
    if (isBroken) throw new Error("Not found");
    return snapper([]);
  });
  const page = openPost(t, "<p>One; two. Three.</p>", { sembrDefault: "on", snapperWasm: "/snapper_fmt.js" });
  await page.run("sembr.ts");
  await until(() => document.querySelector(".snapper-br") !== null);
  assert.equal(linesOf("p"), "One; two. |Three.");

  isBroken = false;
  find("article").innerHTML = "<p>Four; five. Six.</p>";
  await until(() => document.querySelector(".snapper-br") !== null);
  assert.equal(linesOf("p"), "Four; |five. Six.");
  assert.deepEqual(requests, ["https://example.com/snapper_fmt.js", "https://example.com/snapper_fmt.js?r=1"]);
});

test("the simple rules help out when Snapper takes too long", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  answerImports(() => ({ ...snapper([]), default: () => new Promise(() => {}) }));
  const page = openPost(t, "<p>One; two. Three.</p>", { sembrDefault: "on", snapperWasm: "/snapper_fmt.js" });
  await page.run("sembr.ts");
  await settle();
  assert.equal(linesOf("p"), "One; two. Three.");
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(linesOf("p"), "One; two. |Three.");
});

test("the simple rules also take over for an option that Snapper lacks, or a text that breaks it", async (t) => {
  const broken = (): string => {
    throw new Error("unreachable");
  };
  for (const [settings, format] of [
    [{ snapperLowercaseStarts: "true" }, undefined],
    [{}, broken],
  ] as const) {
    answerImports(() => snapper([], format));
    const page = openPost(t, "<p>One; two. Three.</p>", {
      sembrDefault: "on",
      snapperWasm: "/snapper_fmt.js",
      ...settings,
    });
    await page.run("sembr.ts");
    await until(() => document.querySelector(".snapper-br") !== null);
    assert.equal(linesOf("p"), "One; two. |Three.");
  }
});

test("a file of another site is not loaded", async (t) => {
  const requests = answerImports(() => snapper([]));
  const page = openPost(t, "<p>One. Two.</p>", { sembrDefault: "on", snapperWasm: "https://other.example/snapper_fmt.js" });
  await page.run("sembr.ts");
  await settle();
  assert.equal(linesOf("p"), "One. |Two.");
  assert.deepEqual(requests, []);
});

test("text and buttons that come later fit the choice", async (t) => {
  await openPost(t, "<p>One.</p>", { sembrDefault: "on" }).run("sembr.ts");
  find("article").insertAdjacentHTML("beforeend", '<div><p id="new">Two. Three.</p></div>');
  document.body.insertAdjacentHTML("beforeend", '<button data-sembr-toggle hidden>Lines</button>');
  await until(() => document.querySelector(".snapper-br") !== null);
  assert.equal(linesOf("#new"), "Two. |Three.");
  const button = find("[data-sembr-toggle]");
  assert.deepEqual([button.hidden, button.getAttribute("aria-pressed")], [false, "true"]);
});
