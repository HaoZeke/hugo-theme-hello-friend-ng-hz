// Tabs with the same example for different tools.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { click, expectElement, find, openPage, press } from "./test-support/page.ts";

/** What the shortcode writes, with the first tab chosen. */
const box = (id: string, group: string, keys: string[], panel = (key: string) => `<p>${key}</p>`): string => `
  <div class="code-tabs" id="${id}" data-code-tabs data-tab-group="${group}">
    <div class="code-tabs__list" role="tablist" aria-label="Install command">
      ${keys
        .map(
          (key, at) => `<button type="button" role="tab" aria-selected="${at === 0}" tabindex="${at ? -1 : 0}"
            data-tab-key="${key}">${key}</button>`,
        )
        .join("")}
    </div>
    ${keys
      .map(
        (key, at) =>
          `<div role="tabpanel" data-tab-key="${key}" data-tab-label="${key}"${at ? " hidden" : ""}>${panel(key)}</div>`,
      )
      .join("")}
  </div>`;

const TOOLS = ["pixi", "uv", "pip"];

async function openTabs(t: TestContext, markup: string, saved: Record<string, string> = {}) {
  const page = openPage(t, markup);
  for (const [name, value] of Object.entries(saved)) localStorage.setItem(name, value);
  await page.run("code-tabs.ts");
}

const tab = (id: string, key: string): HTMLElement => find(`#${id} [role=tab][data-tab-key="${key}"]`);

/** The key that a box shows. Its tabs and its panels have to agree. */
function shown(id: string): string | undefined {
  const chosen = find(`#${id} [aria-selected="true"]`);
  assert.deepEqual([...document.querySelectorAll(`#${id} [role=tab][tabindex="0"]`)], [chosen]);
  assert.equal(find(`#${id} [role=tabpanel]:not([hidden])`).dataset.tabKey, chosen.dataset.tabKey);
  return chosen.dataset.tabKey;
}

test("a choice counts for every box of the group that has it", async (t) => {
  await openTabs(
    t,
    box("a", "pkg", TOOLS) + box("b", "pkg", ["pixi", "uv"]) + box("c", "pkg", ["pixi", "pip"]) + box("d", "", TOOLS),
  );
  assert.deepEqual(["a", "b", "c", "d"].map(shown), ["pixi", "pixi", "pixi", "pixi"]);
  click(tab("a", "uv"));
  assert.deepEqual(["a", "b", "c", "d"].map(shown), ["uv", "uv", "pixi", "pixi"]);
  expectElement(document.activeElement, tab("a", "uv"));
});

test("the next page starts with the reader's choice", async (t) => {
  const markup = box("a", "pkg", TOOLS) + box("b", "", TOOLS);
  await openTabs(t, markup);
  click(tab("a", "uv"));
  click(tab("b", "pip"));
  const saved = { ...localStorage };
  assert.deepEqual(saved, { "hf-code-tabs:pkg": "uv", "hf-code-tabs:default": "pip" });
  await openTabs(t, markup, saved);
  assert.deepEqual(["a", "b"].map(shown), ["uv", "pip"]);
});

test("a choice that a box does not have leaves it as the page was written", async (t) => {
  await openTabs(t, box("a", "pkg", TOOLS), { "hf-code-tabs:pkg": "conda" });
  assert.equal(shown("a"), "pixi");
});

test("arrow keys, Home and End lead from tab to tab", async (t) => {
  await openTabs(t, box("a", "pkg", TOOLS));
  tab("a", "pixi").focus();
  for (const [key, expected] of [
    ["ArrowRight", "uv"],
    ["ArrowLeft", "pixi"],
    ["ArrowLeft", "pip"],
    ["ArrowRight", "pixi"],
    ["End", "pip"],
    ["Home", "pixi"],
  ] as const) {
    assert.equal(press(document.activeElement as HTMLElement, key).defaultPrevented, true);
    assert.equal(shown("a"), expected);
    expectElement(document.activeElement, tab("a", expected));
  }
  assert.equal(press(tab("a", "pixi"), "ArrowDown").defaultPrevented, false);
});

test("the browser keeps its own shortcuts while a tab has the focus", async (t) => {
  await openTabs(t, box("a", "pkg", TOOLS));
  for (const modifier of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
    assert.equal(press(tab("a", "pixi"), "ArrowLeft", modifier).defaultPrevented, false);
    assert.equal(shown("a"), "pixi");
  }
});

test("the box in which the reader chooses stays in its place on the screen", async (t) => {
  await openTabs(t, box("a", "pkg", TOOLS) + box("b", "pkg", TOOLS));
  // The box above gets longer.
  t.mock.method(find("#b"), "getBoundingClientRect", () => ({ top: shown("a") === "uv" ? 340 : 100 }));
  const scroll = t.mock.method(window, "scrollBy", () => {});
  click(tab("b", "uv"));
  assert.deepEqual(scroll.mock.calls[0]?.arguments, [{ top: 240, behavior: "instant" }]);
});

test("a panel can have the focus when nothing in it can", async (t) => {
  const panels: Record<string, string> = {
    pixi: `<pre tabindex="0"><code>pixi add numpy</code></pre>`,
    uv: `<p tabindex="-1">Not with uv</p>`,
    pip: `<a href="https://example.com/">See the guide</a>`,
  };
  await openTabs(t, box("a", "pkg", TOOLS, (key) => panels[key] ?? ""));
  assert.deepEqual(
    [...document.querySelectorAll("[role=tabpanel]")].map((panel) => panel.getAttribute("tabindex")),
    [null, "0", null],
  );
});
