// What happens to a list filter when the reader uses Back.

import { type TestContext, test } from "node:test";
import { mountFieldFocus } from "../assets/js/lib/field-focus.ts";
import { comeBack, expectElement, find, openPage } from "./test-support/page.ts";

function filter(t: TestContext): HTMLElement {
  openPage(t, '<input type="search"><button>Show all</button>');
  mountFieldFocus();
  const field = find("input");
  field.focus();
  return field;
}

test("the field leaves the cache without focus and gets it back on return", (t) => {
  const field = filter(t);
  comeBack(() => expectElement(document.activeElement, document.body));
  expectElement(document.activeElement, field);
});

test("the browser can take focus from the field just before hiding the page", async (t) => {
  const field = filter(t);
  field.blur();
  await Promise.resolve();
  comeBack();
  expectElement(document.activeElement, field);
});

test("leaving the field before navigating keeps focus off it on return", async (t) => {
  const field = filter(t);
  field.blur();
  await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  comeBack();
  expectElement(document.activeElement, document.body);
});

test("a visit to another control ends the edit even in the same turn", (t) => {
  filter(t).blur();
  const button = find("button");
  button.focus();
  button.blur();
  comeBack();
  expectElement(document.activeElement, document.body);
});

test("returning to a filter on a touch screen leaves the keyboard closed", (t) => {
  const field = filter(t);
  const media = globalThis.matchMedia;
  globalThis.matchMedia = (query) => {
    const list = media(query);
    if (query === "(pointer: coarse)") Object.defineProperty(list, "matches", { value: true });
    return list;
  };
  field.blur();
  comeBack();
  expectElement(document.activeElement, document.body);
});
