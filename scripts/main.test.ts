// The boxes that wide tables and formulas scroll in, what stays beside a formula, the button that copies a post's
// address, the text field that has the focus when the reader leaves, the ring of the focus after a click, and the
// parts that wait for the reader.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
  click,
  comeBack,
  comeNear,
  expectElement,
  find,
  loadFont,
  openPage,
  press,
  resize,
  settle,
  textsOf,
} from "./test-support/page.ts";

const TABLES = `
  <main><div class="post-content">
    <div class="table-scroll" id="named" role="group" aria-labelledby="caption">
      <table><caption id="caption">Rates</caption></table>
    </div>
    <div class="table-scroll" id="plain" data-scroll-label="Table 2"><table></table></div>
    <div class="math-block" id="formula"></div>
  </div></main>`;

const attributesOf = (id: string): (string | null)[] =>
  ["tabindex", "role", "aria-label"].map((name) => find(`#${id}`).getAttribute(name));

test("a table is a stop for the keyboard, with a name, while it is wider than its box", async (t) => {
  await openPage(t, TABLES).run("main.ts");
  resize(find("#plain"), { clientWidth: 300, scrollWidth: 301 });
  assert.deepEqual(attributesOf("plain"), [null, null, null]);
  // The box keeps its size when only the table grows.
  Object.defineProperty(find("#plain"), "scrollWidth", { value: 500 });
  resize(find("#plain table"), {});
  assert.deepEqual(attributesOf("plain"), ["0", "group", "Table 2"]);
  resize(find("#plain"), { clientWidth: 600 });
  assert.deepEqual(attributesOf("plain"), [null, null, null]);

  resize(find("#named"), { clientWidth: 300, scrollWidth: 500 });
  assert.deepEqual(attributesOf("named"), ["0", "group", null]);
  resize(find("#named"), { clientWidth: 600 });
  assert.deepEqual(attributesOf("named"), [null, "group", null]);
});

test("code that is only indented is a stop for the keyboard while it is wider than its box", async (t) => {
  const { run } = openPage(
    t,
    `<main><div class="post-content">
      <pre id="indented"><code>git submodule add</code></pre>
      <pre id="fenced" tabindex="0"><code>git rm _site</code></pre>
    </div></main>`,
  );
  await run("main.ts");
  const stops = () => ["indented", "fenced"].map((id) => find(`#${id}`).getAttribute("tabindex"));
  for (const id of ["indented", "fenced"]) resize(find(`#${id}`), { clientWidth: 300, scrollWidth: 301 });
  assert.deepEqual(stops(), [null, "0"]);
  resize(find("#indented"), { scrollWidth: 500 });
  assert.deepEqual(stops(), ["0", "0"]);
  resize(find("#indented"), { clientWidth: 600 });
  assert.deepEqual(stops(), [null, "0"]);
});

test("the sizes of all boxes are read before one of them changes, and what is right stays untouched", async (t) => {
  const box = `<div class="table-scroll" data-scroll-label="Table"><table></table></div>`;
  await openPage(t, `<main><div class="post-content">${box.repeat(3)}</div></main>`).run("main.ts");
  await settle();
  const steps: string[] = [];
  for (const region of document.querySelectorAll<HTMLElement>(".table-scroll")) {
    Object.defineProperty(region, "clientWidth", { value: 300 });
    Object.defineProperty(region, "scrollWidth", {
      get: () => {
        steps.push("read");
        return 500;
      },
    });
  }
  const { setAttribute } = Element.prototype;
  t.after(() => (Element.prototype.setAttribute = setAttribute));
  Element.prototype.setAttribute = function (name: string, value: string): void {
    steps.push(name);
    setAttribute.call(this, name, value);
  };
  document.dispatchEvent(new Event("mathjax:typeset"));
  const change = ["tabindex", "role", "aria-label"];
  assert.deepEqual(steps, ["read", "read", "read", ...change, ...change, ...change]);

  steps.length = 0;
  document.dispatchEvent(new Event("mathjax:typeset"));
  assert.deepEqual(steps, ["read", "read", "read"]);
});

test("a formula is measured again when it has been drawn", async (t) => {
  await openPage(t, TABLES).run("main.ts");
  await settle();
  Object.defineProperties(find("#formula"), { clientWidth: { value: 300 }, scrollWidth: { value: 500 } });
  document.dispatchEvent(new Event("mathjax:typeset"));
  assert.deepEqual(attributesOf("formula"), ["0", null, null]);
});

test("a formula in the text gets a box to scroll in while it is wider than its line", async (t) => {
  const { run } = openPage(
    t,
    `<main><div class="post-content">
      <p><mjx-container id="drawn" tabindex="0"></mjx-container> and <span id="built" class="katex"></span></p>
      <div class="table-scroll"><mjx-container id="in-table"></mjx-container></div>
    </div></main>`,
  );
  Object.assign(window, { MathJax: {} }); // It has made its formula a stop for the keyboard, for the menu.
  await run("main.ts");
  const formulas = ["drawn", "built", "in-table"].map((id) => find(`#${id}`));
  const states = () => formulas.map(({ classList, tabIndex }) => [classList.contains("is-wide"), tabIndex]);
  assert.deepEqual(states(), [[false, 0], [false, -1], [false, -1]]);

  for (const formula of formulas) resize(formula, { clientWidth: 265, scrollWidth: 349 });
  document.dispatchEvent(new Event("mathjax:typeset"));
  assert.deepEqual(states(), [[true, 0], [true, 0], [false, -1]]);

  for (const formula of formulas) resize(formula, { clientWidth: 349 });
  window.dispatchEvent(new Event("resize"));
  assert.deepEqual(states(), [[false, 0], [false, -1], [false, -1]]);
});

test("a formula that was drawn with the site is a stop for the keyboard only while it is wide", async (t) => {
  await openPage(t, `<div class="post-content"><p><mjx-container></mjx-container></p></div>`).run("main.ts");
  const formula = find("mjx-container");
  for (const [clientWidth, tabIndex] of [[265, 0], [349, -1]] as const) {
    resize(formula, { clientWidth, scrollWidth: 349 });
    window.dispatchEvent(new Event("resize"));
    assert.equal(formula.tabIndex, tabIndex, `${clientWidth} pixels`);
  }
});

test("a formula is measured when the fold around it opens", async (t) => {
  await openPage(
    t,
    `<main><div class="post-content"><details><p><mjx-container></mjx-container></p></details></div></main>`,
  ).run("main.ts");
  const formula = find("mjx-container");
  resize(formula, { clientWidth: 265, scrollWidth: 349 });
  assert.equal(formula.classList.contains("is-wide"), false);
  find("details").dispatchEvent(new Event("toggle"));
  assert.equal(formula.classList.contains("is-wide"), true);
});

test("a formula is measured again when its letters have come", async (t) => {
  const page = openPage(t, `<main><div class="post-content"><p><mjx-container></mjx-container></p></div></main>`);
  const font = loadFont();
  await page.run("main.ts");
  const formula = find("mjx-container");
  resize(formula, { clientWidth: 41, scrollWidth: 43 }); // The letters of another font stand in for them.
  document.dispatchEvent(new Event("mathjax:typeset"));
  assert.equal(formula.classList.contains("is-wide"), true);
  resize(formula, { scrollWidth: 41 });
  await font.come();
  assert.equal(formula.classList.contains("is-wide"), false);
});

test("clearly narrow inline formulas skip toggling is-wide while wide and shrunk ones are still updated", async (t) => {
  await openPage(
    t,
    `<main><div class="post-content">
      <p id="line">
        <mjx-container id="narrow"></mjx-container>
        <mjx-container id="wide"></mjx-container>
        <mjx-container id="shrunk" class="is-wide"></mjx-container>
      </p>
    </div></main>`,
  ).run("main.ts");
  const line = find("#line");
  line.style.fontSize = "16px";
  Object.defineProperty(line, "clientWidth", { configurable: true, value: 600 });

  const narrow = find("#narrow");
  const wide = find("#wide");
  const shrunk = find("#shrunk");
  narrow.getClientRects = () => [{ width: 80, height: 20 }] as unknown as DOMRectList;
  wide.getClientRects = () => [{ width: 590, height: 20 }] as unknown as DOMRectList;
  shrunk.getClientRects = () => [{ width: 80, height: 20 }] as unknown as DOMRectList;
  Object.defineProperties(narrow, { clientWidth: { configurable: true, value: 80 }, scrollWidth: { configurable: true, value: 80 } });
  Object.defineProperties(wide, { clientWidth: { configurable: true, value: 590 }, scrollWidth: { configurable: true, value: 640 } });
  Object.defineProperties(shrunk, { clientWidth: { configurable: true, value: 80 }, scrollWidth: { configurable: true, value: 80 } });

  let narrowAdds = 0;
  const originalAdd = narrow.classList.add.bind(narrow.classList);
  narrow.classList.add = (...tokens: string[]) => {
    if (tokens.includes("is-wide")) narrowAdds += 1;
    originalAdd(...tokens);
  };

  document.dispatchEvent(new Event("mathjax:typeset"));
  assert.equal(narrowAdds, 0);
  assert.equal(narrow.classList.contains("is-wide"), false);
  assert.equal(wide.classList.contains("is-wide"), true);
  assert.equal(shrunk.classList.contains("is-wide"), false);
});

test("a table that a script adds later is watched too", async (t) => {
  await openPage(t, TABLES).run("main.ts");
  const added = document.createElement("div");
  added.className = "table-scroll";
  added.id = "added";
  find(".post-content").append(added);
  Object.defineProperties(added, { clientWidth: { value: 300 }, scrollWidth: { value: 500 } });
  await settle();
  assert.deepEqual(attributesOf("added"), ["0", null, null]);
});

test("a formula gets one element with what belongs to it, also when it is drawn later", async (t) => {
  await openPage(
    t,
    `<div class="post-content">
      <p>Heat (<mjx-container>a</mjx-container>), the <span class="katex">n</span>th part,
        <mjx-container>b</mjx-container> and <mjx-container>c</mjx-container><span class="footnote-tie">1.</span></p>
      <p>So <mjx-container display="true">d</mjx-container>, and <i id="later"></i>.</p>
    </div>`,
  ).run("main.ts");
  const first = ["(a),", "nth", "c1."];
  assert.deepEqual(textsOf(".formula-tie"), first);

  const formula = document.createElement("mjx-container");
  formula.textContent = "e";
  find("#later").replaceWith(formula);
  for (let run = 0; run < 2; run += 1) {
    document.dispatchEvent(new Event("mathjax:typeset"));
    assert.deepEqual(textsOf(".formula-tie"), [...first, "e."]);
  }
  assert.equal(document.querySelectorAll(".formula-tie .formula-tie").length, 0);
});

const SHARING = `
  <div class="sharing-icons">
    <button type="button" data-share-copy data-url="https://example.com/a/" hidden>
      <svg></svg><span class="sharing-icons__text">Copy link</span>
    </button>
    <span class="sharing-icons__status" data-share-status role="status"></span>
  </div>`;

async function openSharing(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await openPage(t, SHARING).run("main.ts");
  const button = find("button");
  const press = async (): Promise<void> => {
    click(button);
    await settle();
  };
  return { button, label: find(".sharing-icons__text"), status: find("[role=status]"), press };
}

test("the button copies the address of the post, and says so for a moment", async (t) => {
  const { button, label, status, press } = await openSharing(t);
  assert.equal(button.hidden, false);
  await press();
  assert.equal(await navigator.clipboard.readText(), "https://example.com/a/");
  assert.equal(label.textContent, "Copied");
  assert.equal(status.textContent, "Link copied to clipboard");
  assert.equal(button.dataset.copied, "true");

  // Another press starts the moment again.
  t.mock.timers.tick(2000);
  await press();
  t.mock.timers.tick(2000);
  assert.equal(label.textContent, "Copied");
  t.mock.timers.tick(500);
  assert.equal(label.textContent, "Copy link");
  assert.equal(status.textContent, "");
  assert.equal(button.dataset.copied, undefined);
});

test("without a clipboard, the text is copied from a field that is gone again at once", async (t) => {
  const { button, status, press } = await openSharing(t);
  Object.defineProperty(navigator, "clipboard", { value: undefined });
  const copied: string[] = [];
  Object.assign(document, {
    execCommand(command: string): boolean {
      const field = document.activeElement as HTMLTextAreaElement;
      copied.push(command, field.value.slice(field.selectionStart, field.selectionEnd));
      return true;
    },
  });
  button.focus();
  await press();
  assert.deepEqual(copied, ["copy", "https://example.com/a/"]);
  assert.equal(status.textContent, "Link copied to clipboard");
  expectElement(document.activeElement, button);
  expectElement(document.querySelector("textarea"), null);
});

test("the reader is told when the browser refuses to copy", async (t) => {
  const { button, label, status, press } = await openSharing(t);
  t.mock.method(navigator.clipboard, "writeText", () => Promise.reject(new Error("Not allowed")));
  Object.assign(document, { execCommand: () => false });
  await press();
  assert.equal(status.textContent, "Could not copy link");
  assert.equal(label.textContent, "Copy link");
  assert.equal(button.dataset.copied, undefined);
});

test("a text field has no focus while the reader is away, and has it again on return", async (t) => {
  const page = openPage(t, `<input type="search"><textarea></textarea><button type="button">Clear</button>`);
  await page.run("main.ts");
  const nothing = document.body;
  for (const field of [find("input"), find("textarea")]) {
    field.focus();
    comeBack(() => expectElement(document.activeElement, nothing));
    expectElement(document.activeElement, field);
  }

  const button = find("button");
  button.focus();
  comeBack(() => expectElement(document.activeElement, button));
  expectElement(document.activeElement, button);

  // On a phone, the keyboard would come with the focus.
  page.change({ maxTouchPoints: 5 });
  find("input").focus();
  comeBack();
  expectElement(document.activeElement, nothing);
});

test("what gets the focus after a click has no ring until the next key, unless letters go there", async (t) => {
  await openPage(
    t,
    `<button type="button">Open</button><a href="/a/">A</a><a href="/b/">B</a><input type="range"><input type="search">`,
  ).run("main.ts");
  const [first, second] = document.querySelectorAll("a");
  const button = find("button");
  let next: HTMLElement | undefined = first;
  button.addEventListener("click", () => next?.focus());
  const findQuiet = (): string[] => textsOf("[data-quiet]");

  click(button, { detail: 1 });
  assert.deepEqual(findQuiet(), ["A"]);
  second?.focus();
  assert.deepEqual(findQuiet(), ["B"]);
  press(document.body, "Tab");
  assert.deepEqual(findQuiet(), []);
  first?.focus();
  assert.deepEqual(findQuiet(), []);

  // The keyboard clicks as well. Firefox counts such a click when it is on a link.
  next = second;
  click(button);
  assert.deepEqual(findQuiet(), []);
  for (const [pointerType, quiet] of [["mouse", ["A"]], ["", []]] as const) {
    next = first;
    second?.focus();
    button.dispatchEvent(new PointerEvent("click", { bubbles: true, detail: 1, pointerType }));
    assert.deepEqual(findQuiet(), quiet, pointerType);
  }

  for (const [kind, isQuiet] of [["range", true], ["search", false]] as const) {
    next = find(`[type=${kind}]`);
    click(button, { detail: 1 });
    expectElement(document.activeElement, next);
    assert.equal(next.hasAttribute("data-quiet"), isQuiet, kind);
  }
});

test("a part that waits for the reader comes once, when the reader has almost reached it", async (t) => {
  await openPage(
    t,
    `<div id="comments">
      <div id="talk"></div>
      <template data-when-near><script async src="https://talk.example/a.js" data-site="mine"></script></template>
      <nav>Exports</nav>
    </div>`,
  ).run("main.ts");
  await settle();
  assert.equal(document.querySelectorAll("script").length, 0);

  comeNear(find("#comments"));
  const script = find<HTMLScriptElement>("#comments > script");
  assert.deepEqual([script.src, script.dataset.site], ["https://talk.example/a.js", "mine"]);
  expectElement(script.nextElementSibling, find("nav"));
  assert.equal(document.querySelectorAll("template").length, 0);
  comeNear(find("#comments"));
  assert.equal(document.querySelectorAll("script").length, 1);
});
