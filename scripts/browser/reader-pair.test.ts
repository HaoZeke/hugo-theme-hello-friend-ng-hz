// The shelf can offer pairing without asking the test to write to the live site.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINE, expectNoProblems, focusButton, isShown, isThere, openTab, settle } from "./reader-page.ts";
import { lookAtRings } from "./rings.ts";

for (const [width, height] of [[1280, 800], [390, 844], [844, 390], [320, 256]] as const) {
  test(`the shelf offers only the visible pairing controls at ${width} x ${height}`, async (t) => {
    const tab = await openTab(t, width, height);
    await tab.reduceMotion();
    await tab.go("/read/");
    if (!await tab.run(isThere, "[data-pair]")) {
      assert.equal(await tab.run(isThere, "script[data-reader-sync]"), false);
      assert.equal(await tab.run(isThere, "[data-pair-input], [data-pair-qr]"), false);
      return;
    }
    const summary = "[data-pair] summary";
    await tab.until(isThere, "[data-pair]:not([hidden])"); // The panel has its place before its script comes.
    assert.equal(await tab.run(isShown, summary), true);
    for (const step of [0, 1, 2]) {
      const open = step === 1;
      await tab.run(settle);
      for (const control of ["start", "input", "join"]) {
        assert.equal(await tab.run(isShown, "[data-pair-" + control + "]"), open, control);
      }
      const { count, flaws } = await tab.run(lookAtRings, "[data-pair]", {
        frames: ENGINE === "webkit" ? 3 : 1, leavesParts: ENGINE === "firefox",
      });
      assert.ok(count >= (open ? 4 : 1), "Each visible control can get the focus");
      assert.deepEqual(flaws, []);
      if (step === 2) break;
      await tab.run(focusButton, summary);
      await tab.press("Enter");
    }
  });
}

expectNoProblems();
