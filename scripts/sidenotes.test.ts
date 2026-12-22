// Margin notes, which stand beside the text in a wide window.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type Device, click, find, openPage } from "./test-support/page.ts";

const PAGE = `
  <p>Text <details class="sidenote" id="closed"><summary>1</summary><p>A note.</p></details>
  and <details class="sidenote" id="written-open" open><summary>2</summary><p>Another.</p></details></p>
  <details id="other"><summary>Not a note</summary></details>`;

async function openNotes(t: TestContext, device: Partial<Device>) {
  const page = openPage(t, PAGE);
  page.change(device);
  await page.run("sidenotes.ts");
  return page;
}

/** The boxes that are open, by their IDs. */
function openBoxes(): string {
  return [...document.querySelectorAll("details[open]")].map((box) => box.id).join(" ");
}

function print(type: "beforeprint" | "afterprint"): void {
  window.dispatchEvent(new Event(type));
}

test("margin notes are open while the window is wide", async (t) => {
  const page = await openNotes(t, { width: 1400 });
  assert.equal(openBoxes(), "closed written-open");
  page.change({ width: 800 });
  assert.equal(openBoxes(), "written-open");
  page.change({ width: 1400 });
  assert.equal(openBoxes(), "closed written-open");
});

test("a note that the reader has opened or closed stays that way", async (t) => {
  const page = await openNotes(t, { width: 800 });
  click(find("#closed summary"));
  click(find("#written-open summary"));
  assert.equal(openBoxes(), "closed");
  page.change({ width: 1400 });
  page.change({ width: 800 });
  assert.equal(openBoxes(), "closed");
});

test("all notes are open on paper, and as before afterwards", async (t) => {
  const page = await openNotes(t, { width: 1400 });
  click(find("#closed summary"));
  assert.equal(openBoxes(), "written-open");
  print("beforeprint");
  page.change({ width: 700 }); // Paper is narrow.
  assert.equal(openBoxes(), "closed written-open");
  page.change({ width: 1400 });
  print("afterprint");
  assert.equal(openBoxes(), "written-open");
});

test("notes close again after printing when the browser has announced it twice", async (t) => {
  await openNotes(t, { width: 800 });
  print("beforeprint");
  print("beforeprint");
  assert.equal(openBoxes(), "closed written-open");
  print("afterprint");
  assert.equal(openBoxes(), "written-open");
});
