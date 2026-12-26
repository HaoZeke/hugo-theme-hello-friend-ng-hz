// The keys "?", "t", "s" and "l", and the dialog that lists all keyboard shortcuts.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type {} from "../assets/js/keyboard-shortcuts.ts";
import { HIDDEN_DIALOGS, click, comeBack, expectElement, find, openPage, press } from "./test-support/page.ts";
import { addPopovers } from "./test-support/popover.ts";

const MARKUP = `
  <button type="button" class="shortcuts-trigger" data-shortcuts-open hidden>Keyboard shortcuts</button>
  <button type="button" id="toggleTheme">Dark theme</button>
  <button type="button" class="sembr-toggle">One sentence per line</button>
  <input type="search" id="query">
  <dialog id="keyboard-shortcuts-dialog">
    <button type="button" data-dialog-close>Close</button>
    <input type="checkbox" id="link-previews-enabled" checked>
    <input type="checkbox" id="shortcuts-enabled" checked>
  </dialog>`;

const KEYS = ["t", "s", "l", "?"];
/** The buttons that the letters press, each with a name for it. */
const BUTTONS = { theme: "#toggleTheme", breaks: ".sembr-toggle", previews: "#link-previews-enabled" };

interface Page {
  markup?: string;
  /** What the reader has chosen before. */
  stored?: "on" | "off";
}

/** Opens a page with these shortcuts. Returns the buttons that the keys press, which fill up as they are pressed. */
async function openShortcuts(t: TestContext, { markup = "", stored }: Page = {}): Promise<string[]> {
  const page = openPage(t, MARKUP + markup);
  if (stored) localStorage.setItem("hf-shortcuts", stored);
  const pressed: string[] = [];
  for (const [name, button] of Object.entries(BUTTONS)) {
    find(button).addEventListener("click", () => pressed.push(name));
  }
  await page.run("keyboard-shortcuts.ts");
  return pressed;
}

const dialog = () => find<HTMLDialogElement>("#keyboard-shortcuts-dialog");
const opener = () => find("[data-shortcuts-open]");
const setting = () => find<HTMLInputElement>("#shortcuts-enabled");

/** What the reader does with the switch in the dialog. */
function switchKeys(isOn: boolean): void {
  setting().checked = isOn;
  setting().dispatchEvent(new Event("change", { bubbles: true }));
}

test("the button opens the list of keys, and gets the focus back", async (t) => {
  await openShortcuts(t);
  assert.equal(opener().hidden, false);
  click(opener());
  assert.equal(dialog().open, true);
  find("[data-dialog-close]").focus();
  click(find("[data-dialog-close]"));
  assert.equal(dialog().open, false);
  assert.equal(document.activeElement?.className, "shortcuts-trigger");
});

test("the question mark opens the list and closes it", async (t) => {
  await openShortcuts(t);
  assert.equal(press(document.body, "?", { shiftKey: true }).defaultPrevented, true);
  assert.equal(dialog().open, true);
  assert.equal(press(dialog(), "?", { shiftKey: true, repeat: true }).defaultPrevented, false);
  assert.equal(dialog().open, true);
  press(dialog(), "?", { shiftKey: true });
  assert.equal(dialog().open, false);
});

test("a menu closes when the list opens over it, and its button gets the focus back", async (t) => {
  const menu = '<div id="menu" tabindex="-1" popover autofocus><button data-shortcuts-open hidden>Keys</button></div>';
  await openShortcuts(t, { markup: `<button id="more" popovertarget="menu">More</button>${menu}` });
  const openPopover = addPopovers(t);
  const more = find("#more");
  const ways = [
    () => click(find("#menu [data-shortcuts-open]")),
    () => press(find("#menu"), "?", { shiftKey: true }),
  ];
  for (const openList of ways) {
    more.focus();
    click(more);
    expectElement(document.activeElement, find("#menu"));
    openList();
    expectElement(openPopover(), undefined);
    assert.equal(dialog().open, true);
    dialog().close();
    expectElement(document.activeElement, more);
  }
});

test("the command palette can open the list", async (t) => {
  await openShortcuts(t);
  document.dispatchEvent(new CustomEvent("shortcuts:open"));
  assert.equal(dialog().open, true);
});

test("t, s and l press their buttons", async (t) => {
  const pressed = await openShortcuts(t);
  for (const key of ["t", "s", "l"]) assert.equal(press(document.body, key).defaultPrevented, true, key);
  assert.deepEqual(pressed, ["theme", "breaks", "previews"]);
});

test("a key without its button is left alone", async (t) => {
  await openShortcuts(t);
  for (const button of Object.values(BUTTONS)) find(button).remove();
  for (const key of ["t", "s", "l"]) assert.equal(press(document.body, key).defaultPrevented, false, key);
});

test("s works on a page that has the line breaks but no button for them", async (t) => {
  await openShortcuts(t);
  find(".sembr-toggle").remove();
  assert.equal(press(document.body, "s").defaultPrevented, false);
  let calls = 0;
  window.toggleSembr = () => void (calls += 1);
  assert.equal(press(document.body, "s").defaultPrevented, true);
  assert.equal(calls, 1);
});

test("the keys are left alone together with others, while they are held down, and in a field", async (t) => {
  const pressed = await openShortcuts(t);
  for (const key of KEYS) {
    for (const other of ["ctrlKey", "metaKey", "altKey", "repeat", "isComposing"]) {
      assert.equal(press(document.body, key, { [other]: true }).defaultPrevented, false, `${other} and ${key}`);
    }
    assert.equal(press(find("#query"), key).defaultPrevented, false, key);
  }
  press(document.body, "T", { shiftKey: true });
  press(document.body, "t", { shiftKey: true }); // With Caps Lock on.
  assert.deepEqual(pressed, []);
  assert.equal(dialog().open, false);
});

test("nothing happens behind a dialog, but one that is hidden does not count", async (t) => {
  for (const markup of ["<dialog open></dialog>", '<div aria-modal="true"></div>']) {
    const pressed = await openShortcuts(t, { markup });
    for (const key of KEYS) assert.equal(press(document.body, key).defaultPrevented, false, markup);
    assert.deepEqual(pressed, []);
    assert.equal(dialog().open, false);
  }
  for (const markup of HIDDEN_DIALOGS) {
    const pressed = await openShortcuts(t, { markup });
    press(document.body, "t");
    press(document.body, "?");
    assert.deepEqual(pressed, ["theme"], markup);
    assert.equal(dialog().open, true, markup);
  }
});

test("nothing happens behind DocSearch, or behind the list itself", async (t) => {
  const pressed = await openShortcuts(t);
  document.body.classList.add("DocSearch--active");
  for (const key of KEYS) press(document.body, key);
  assert.equal(dialog().open, false);
  document.body.classList.remove("DocSearch--active");

  press(document.body, "?");
  press(dialog(), "t");
  assert.equal(dialog().open, true);
  assert.deepEqual(pressed, []);
});

test("the reader can turn the keys off and on, and the page's other scripts know it", async (t) => {
  const pressed = await openShortcuts(t);
  const { dataset } = document.documentElement;
  assert.equal(dataset.singleKeyShortcuts, "on");
  switchKeys(false);
  assert.equal(dataset.singleKeyShortcuts, "off");
  assert.equal(localStorage.getItem("hf-shortcuts"), "off");
  for (const key of KEYS) assert.equal(press(document.body, key).defaultPrevented, false, key);
  click(opener());
  assert.equal(dialog().open, true, "The button still works");
  dialog().close();

  switchKeys(true);
  assert.equal(dataset.singleKeyShortcuts, "on");
  press(document.body, "t");
  assert.deepEqual(pressed, ["theme"]);
});

test("the choice holds on the next page, and follows other tabs", async (t) => {
  await openShortcuts(t, { stored: "off" });
  const { dataset } = document.documentElement;
  assert.deepEqual([setting().checked, dataset.singleKeyShortcuts], [false, "off"]);

  localStorage.setItem("hf-shortcuts", "on");
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "hf-shortcuts" }));
  assert.deepEqual([setting().checked, dataset.singleKeyShortcuts], [true, "on"]);

  localStorage.setItem("hf-shortcuts", "off");
  comeBack();
  assert.deepEqual([setting().checked, dataset.singleKeyShortcuts], [false, "off"]);
});

// The last test here, because the choice that could not be stored stays in memory.
test("a choice that the browser does not store holds for this page", async (t) => {
  const pressed = await openShortcuts(t);
  Object.defineProperty(globalThis, "localStorage", {
    get: () => {
      throw new Error("Blocked");
    },
    configurable: true,
  });
  switchKeys(false);
  press(document.body, "t");
  comeBack();
  press(document.body, "t");
  assert.deepEqual(pressed, []);
  assert.equal(setting().checked, false);
});
