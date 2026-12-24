// How a script waits for the fonts that a text has asked for.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { fontWaiter } from "../assets/js/lib/fonts.ts";
import { endLoading, loadFont, openPage, settle } from "./test-support/page.ts";

/** Waits for fonts as a text does, which is laid out again when they have come and looks for more of them then. */
function layOut(t: TestContext): { awaitFonts(): void; calls(): number } {
  openPage(t, "");
  let calls = 0;
  const awaitFonts = fontWaiter(() => {
    calls += 1;
    awaitFonts();
  });
  return { awaitFonts, calls: () => calls };
}

test("a script is called once when all fonts that were missing have come or failed", async (t) => {
  const { awaitFonts, calls } = layOut(t);
  awaitFonts();
  await settle();
  assert.equal(calls(), 0, "the browser has no font to load");

  const [first, second] = [loadFont(), loadFont()];
  awaitFonts();
  awaitFonts();
  await first.fail();
  assert.equal(calls(), 0, "one font is still missing");
  await second.come();
  assert.equal(calls(), 1);

  awaitFonts();
  await settle();
  assert.equal(calls(), 1, "a font that has failed is not missing");
});

test("a font that the text asks for later is waited for as well", async (t) => {
  const { awaitFonts, calls } = layOut(t);
  const first = loadFont();
  awaitFonts();
  const second = loadFont();
  awaitFonts();
  await second.come();
  assert.equal(calls(), 1);
  await first.come();
  assert.equal(calls(), 2);
});

test("a font is waited for while Safari calls it an error, because other letters stand in for it", async (t) => {
  const { awaitFonts, calls } = layOut(t);
  const font = loadFont("error");
  awaitFonts();
  await settle();
  assert.equal(calls(), 0);
  await font.come();
  assert.equal(calls(), 1);
});

test("a font that never answers keeps no script waiting when the browser loads no more fonts", async (t) => {
  const { awaitFonts, calls } = layOut(t);
  loadFont("error"); // Firefox does this to a font that it has not found on the computer.
  const font = loadFont();
  awaitFonts();
  await font.come();
  assert.equal(calls(), 0);
  endLoading();
  assert.equal(calls(), 1);
});

test("fonts do not call a script that has ended", async (t) => {
  openPage(t, "");
  const end = new AbortController();
  let calls = 0;
  const awaitFonts = fontWaiter(() => void (calls += 1), end.signal);
  const font = loadFont();
  awaitFonts();
  end.abort();
  await font.come();
  endLoading();
  assert.equal(calls, 0);
});
