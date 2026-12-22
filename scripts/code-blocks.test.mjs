import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const COPY_SRC = readFileSync(join(ROOT, "assets/js/copyClipboard.js"), "utf8");
const FOLD_SRC = readFileSync(join(ROOT, "assets/js/codefold.js"), "utf8");

function matches(el, compound) {
  const tag = compound.match(/^[a-z]+/)?.[0];
  const names = [...compound.matchAll(/\.([\w-]+)/g)].map(m => m[1]);
  const [, name, part] = compound.match(/\[(\w+)\*="(.+)"\]/) || [];
  if (tag && el.tagName !== tag) return false;
  if (name && !el.getAttribute(name)?.includes(part)) return false;
  return names.every(className => el.className.split(" ").includes(className));
}

// Enough DOM for the two scripts: a tree, attributes, and tag, class, [name*="part"],
// descendant and ":scope >" selectors.
class El {
  constructor(tagName, className = "", children = []) {
    this.tagName = tagName;
    this.className = className;
    this.childNodes = [];
    this.parentElement = null;
    this.attributes = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.id = "";
    this.scrollHeight = 0;
    this.append(...children);
  }

  get elements() {
    return this.childNodes.filter(node => node instanceof El);
  }

  get children() {
    return this.elements;
  }

  get textContent() {
    return this.childNodes.map(node => (node instanceof El ? node.textContent : node)).join("");
  }

  set textContent(text) {
    this.childNodes = text ? [text] : [];
  }

  insert(index, node) {
    if (node instanceof El) {
      node.remove();
      node.parentElement = this;
    }
    this.childNodes.splice(index, 0, node);
  }

  append(...nodes) {
    for (const node of nodes) this.insert(this.childNodes.length, node);
  }

  appendChild(node) {
    this.append(node);
    return node;
  }

  prepend(node) {
    this.insert(0, node);
  }

  after(node) {
    const { parentElement } = this;
    parentElement.insert(parentElement.childNodes.indexOf(this) + 1, node);
  }

  remove() {
    if (!this.parentElement) return;
    this.parentElement.childNodes = this.parentElement.childNodes.filter(node => node !== this);
    this.parentElement = null;
  }

  cloneNode() {
    const clone = new El(
      this.tagName,
      this.className,
      this.childNodes.map(node => (node instanceof El ? node.cloneNode() : node)),
    );
    clone.attributes = new Map(this.attributes);
    return clone;
  }

  descendants() {
    return this.elements.flatMap(el => [el, ...el.descendants()]);
  }

  querySelectorAll(selector) {
    const child = selector.match(/^:scope > (.+)$/)?.[1];
    if (child) return this.elements.filter(el => matches(el, child));
    const paths = selector.split(", ").map(part => part.split(" "));
    return this.descendants().filter(el => paths.some(path => {
      const rest = [...path];
      if (!matches(el, rest.pop())) return false;
      for (let node = el.parentElement; node && rest.length; node = node.parentElement) {
        if (matches(node, rest.at(-1))) rest.pop();
      }
      return rest.length === 0;
    }));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  matches(selector) {
    return matches(this, selector);
  }

  scrollIntoView() {
    this.scrolledIntoView = true;
  }

  closest(selector) {
    if (matches(this, selector)) return this;
    return this.parentElement?.closest(selector) || null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  toggleAttribute(name, on) {
    if (on) this.attributes.set(name, "");
    else this.attributes.delete(name);
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  click() {
    return this.listeners.get("click")();
  }
}

function run(src, body, globals = {}) {
  const document = {
    readyState: "complete",
    documentElement: {},
    body,
    createElement: tagName => new El(tagName),
    getElementById: id => body.descendants().find(el => el.id === id) || null,
    querySelectorAll: selector => body.querySelectorAll(selector),
  };
  vm.runInNewContext(src, {
    document,
    clearTimeout() {},
    getComputedStyle: () => ({ fontSize: "16px" }),
    requestAnimationFrame: callback => callback(),
    setTimeout: () => 0,
    ...globals,
  });
}

const row = (number, text) => new El("span", "line", [
  new El("span", "ln", [String(number)]),
  new El("span", "cl", [`${text}\n`]),
]);
const highlight = () => new El("div", "highlight", [
  new El("pre", "chroma", [
    new El("code", "language-bash", [row(1, "pixi add numpy"), row(2, "pixi run python")]),
  ]),
]);
const header = () => new El("div", "code-block__header", [new El("span", "code-block__lang", ["bash"])]);
const wrapper = (...children) => new El("div", "highlight-wrapper code-block", children);

test("the copy button goes into the header bar, or into the block when there is none", () => {
  const bar = header();
  const labelled = highlight();
  const plain = highlight();
  const bare = highlight();
  const body = new El("body", "", [wrapper(bar, labelled), wrapper(plain), bare]);

  run(COPY_SRC, body);
  run(COPY_SRC, body);

  assert.deepEqual(bar.elements.map(el => el.className), ["code-block__lang", "copy-code-button"]);
  assert.equal(labelled.querySelector(".copy-code-button"), null);
  for (const block of [plain, bare]) {
    assert.deepEqual(block.elements.map(el => el.tagName), ["button", "pre"]);
  }
  assert.equal(body.querySelectorAll(".copy-code-button").length, 3, "a second run adds no buttons");
});

test("the copied text has no line numbers", async () => {
  const inline = highlight();
  const table = new El("div", "highlight", [
    new El("table", "lntable", [
      new El("td", "lntd", [new El("pre", "chroma", [new El("code", "", [new El("span", "lnt", ["1\n"])])])]),
      new El("td", "lntd", [new El("pre", "chroma", [new El("code", "language-bash", ["pixi list\n"])])]),
    ]),
  ]);
  // Hugo writes this with noClasses = true.
  const number = new El("span", "", ["1"]);
  number.setAttribute("style", "white-space:pre;-webkit-user-select:none;user-select:none;margin-right:0.4em");
  const unclassed = new El("div", "highlight", [
    new El("pre", "", [new El("code", "language-bash", [number, "pixi info\n"])]),
  ]);
  const bar = header();
  const body = new El("body", "", [wrapper(bar, inline), table, unclassed]);
  const copied = [];
  run(COPY_SRC, body, { navigator: { clipboard: { writeText: async text => { copied.push(text); } } } });
  const status = body.querySelector(".screen-reader-text");
  assert.equal(status.textContent, "", "the live region is there before the first message");

  for (const block of [bar, table, unclassed]) await block.querySelector(".copy-code-button").click();

  assert.deepEqual(copied, ["pixi add numpy\npixi run python\n", "pixi list\n", "pixi info\n"]);
  assert.equal(bar.querySelector(".copy-code-button").textContent, "Copied");
  assert.equal(status.textContent, "Copied to clipboard");
});

test("the fold button closes the block it controls", () => {
  const wrapped = highlight();
  const bare = highlight();
  const short = highlight();
  wrapped.scrollHeight = 900;
  bare.scrollHeight = 900;
  short.scrollHeight = 60;
  const outer = wrapper(header(), wrapped);
  const body = new El("body", "", [outer, bare, wrapper(short)]);
  bare.prepend(new El("button", "copy-code-button", ["Copy"]));

  run(FOLD_SRC, body, { window: { matchMedia: () => ({ matches: true }) } });

  assert.deepEqual(outer.elements.map(el => el.className), ["code-block__header", "highlight", "button fold"]);
  assert.deepEqual(
    body.elements.map(el => el.className),
    ["highlight-wrapper code-block", "highlight", "button fold", "highlight-wrapper code-block"],
  );
  assert.equal(body.querySelectorAll(".fold").length, 2, "a short block does not fold");

  const button = outer.elements.at(-1);
  assert.equal(button.getAttribute("aria-controls"), wrapped.id);
  assert.equal(button.getAttribute("aria-expanded"), "false");
  assert.equal(wrapped.hasAttribute("data-folded"), true);
  assert.equal(wrapped.querySelector("pre").inert, true);
  assert.deepEqual(
    bare.elements.map(el => [el.tagName, el.inert]),
    [["button", undefined], ["pre", true]],
    "the Copy button of a folded block still works",
  );

  button.click();

  assert.equal(button.textContent, "Collapse code");
  assert.equal(button.getAttribute("aria-expanded"), "true");
  assert.equal(wrapped.hasAttribute("data-folded"), false);
  assert.equal(wrapped.querySelector("pre").inert, false);
  assert.equal(outer.scrolledIntoView, undefined);

  button.click();

  assert.equal(outer.scrolledIntoView, true, "the header bar comes back into view with the block");
});
