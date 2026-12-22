// The pages of a long conversation, with the markup of webmention.html.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { click, find, openPage, textsOf, until } from "./test-support/page.ts";

async function openConversation(t: TestContext, { mentions = 12, perPage = 5 } = {}) {
  const articles = Array.from({ length: mentions }, (_, at) => `<article class="webmention">${at + 1}</article>`);
  const page = openPage(
    t,
    `<section id="webmentions" data-per-page="${perPage}">
      <div class="webmentions__conversation">${articles.join("")}</div>
      <p role="status" data-webmentions-status></p>
      <nav class="webmentions__pagination" aria-label="Webmentions pagination" hidden></nav>
    </section>`,
  );
  await page.run("webmention-pagination.ts");
  return {
    controls: find("nav"),
    shown: () => textsOf(".webmention:not([hidden])"),
    buttons: () => textsOf(".webmentions__pagination__pages > *"),
    button: (label: string) => find<HTMLButtonElement>(`[aria-label="${label}"]`),
    current: () => textsOf("[aria-current=page]"),
  };
}

test("a long conversation is shown page by page", async (t) => {
  const { controls, shown, buttons, button, current } = await openConversation(t);
  assert.equal(controls.hidden, false);
  assert.deepEqual(shown(), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(textsOf("nav button"), ["← Newer", "1", "2", "3", "Older →"]);
  assert.deepEqual(current(), ["1"]);
  assert.equal(button("Newer webmentions").disabled, true);

  click(button("Older webmentions"));
  assert.deepEqual(shown(), ["6", "7", "8", "9", "10"]);
  assert.deepEqual(current(), ["2"]);
  assert.equal(button("Newer webmentions").disabled, false);
  await until(() => find("[role=status]").textContent === "Showing webmentions page 2 of 3");

  click(button("Page 3"));
  assert.deepEqual(shown(), ["11", "12"]);
  assert.equal(button("Older webmentions").disabled, true);
  click(button("Newer webmentions"));
  assert.deepEqual(shown(), ["6", "7", "8", "9", "10"]);
  assert.deepEqual(buttons(), ["1", "2", "3"]);
});

test("the focus is never lost with a button that goes away", async (t) => {
  const { button } = await openConversation(t);
  const use = (label: string): string | null | undefined => {
    button(label).focus();
    click(button(label));
    return document.activeElement?.getAttribute("aria-label");
  };
  assert.equal(use("Page 2"), "Page 2");
  assert.equal(use("Older webmentions"), "Page 3");
  assert.equal(use("Newer webmentions"), "Newer webmentions");
  assert.equal(use("Newer webmentions"), "Page 1");
});

test("of many pages, the first, the last and those around the current one are offered", async (t) => {
  const { buttons, button } = await openConversation(t, { mentions: 10, perPage: 1 });
  const offers = {
    1: "1 2 3 4 … 10",
    3: "1 2 3 4 … 10",
    4: "1 … 3 4 5 … 10",
    5: "1 … 4 5 6 … 10",
    7: "1 … 6 7 8 … 10",
    8: "1 … 7 8 9 10",
    10: "1 … 7 8 9 10",
  };
  for (const [page, offered] of Object.entries(offers)) {
    while (!document.querySelector(`[aria-label="Page ${page}"][aria-current]`)) click(button("Older webmentions"));
    assert.equal(buttons().join(" "), offered);
  }
});

test("a conversation that fits on one page stays as it is", async (t) => {
  const { controls, shown } = await openConversation(t, { mentions: 5 });
  assert.equal(controls.hidden, true);
  assert.equal(shown().length, 5);
});
