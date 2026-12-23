// The menu of a narrow screen, with the markup of header.html and menu.html.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { click, comeBack, expectElement, find, openPage, press } from "./test-support/page.ts";

const HEADER = `
  <header class="header">
    <button hidden id="toggleMenu" type="button" aria-expanded="false" aria-controls="menu">Menu</button>
    <nav id="menu" class="menu" aria-label="Main">
      <ul>
        <li><a id="contact" href="#contact">Contact</a></li>
        <li><a id="bio" href="/about/#bio">Bio</a></li>
        <li><a id="posts" href="/posts/">Posts</a></li>
      </ul>
    </nav>
  </header>
  <main><a id="elsewhere" href="/">Home</a></main>`;

async function openMenu(t: TestContext, { width = 600, token = "(max-width: 900px)" } = {}) {
  const page = openPage(t, HEADER, "https://example.com/about/");
  document.documentElement.style.setProperty("--tabletWidth", token);
  page.change({ width });
  await page.run("menu.ts");
  const button = find("#toggleMenu");
  const menu = find("#menu");
  const isOpen = (): boolean => {
    assert.equal(button.getAttribute("aria-expanded"), String(!menu.hidden));
    return !menu.hidden;
  };
  return { page, button, menu, isOpen };
}

test("on a narrow screen a button opens and closes the menu", async (t) => {
  const { button, isOpen } = await openMenu(t);
  assert.ok(find("header").classList.contains("has-menu-toggle"));
  assert.equal(button.hidden, false);
  assert.equal(isOpen(), false);
  click(button);
  assert.equal(isOpen(), true);
  click(button);
  assert.equal(isOpen(), false);
});

test("on a wide screen the links are always there, and the keys do what they do elsewhere", async (t) => {
  const { button, menu } = await openMenu(t, { width: 1200 });
  assert.equal(button.hidden, true);
  assert.equal(menu.hidden, false);
  find("#contact").focus();
  assert.equal(press(find("#contact"), "ArrowDown").defaultPrevented, false);
  assert.equal(press(find("#contact"), "Escape").defaultPrevented, false);
  click(find("#contact"));
  click(find("#elsewhere"));
  assert.equal(menu.hidden, false);
});

test("the arrow keys, Home and End lead through the links", async (t) => {
  const { button, isOpen } = await openMenu(t);
  button.focus();
  const after = (key: string): string | undefined => {
    assert.equal(press(document.activeElement!, key).defaultPrevented, true);
    return document.activeElement?.id;
  };
  assert.equal(after("ArrowDown"), "contact");
  assert.equal(isOpen(), true);
  assert.equal(after("ArrowDown"), "bio");
  assert.equal(after("End"), "posts");
  assert.equal(after("ArrowDown"), "contact");
  assert.equal(after("ArrowUp"), "posts");
  assert.equal(after("ArrowUp"), "bio");
  assert.equal(after("Home"), "contact");
  // Ctrl+End is a shortcut of the browser.
  assert.equal(press(find("#contact"), "End", { ctrlKey: true }).defaultPrevented, false);
  assert.equal(document.activeElement?.id, "contact");
});

test("a link to a part of this page closes the menu, and a link to another page does not", async (t) => {
  const { button, isOpen } = await openMenu(t);
  for (const [link, open] of [["contact", false], ["bio", false], ["posts", true]] as const) {
    if (!isOpen()) click(button);
    click(find(`#${link}`));
    assert.equal(isOpen(), open, link);
  }
});

test("Escape closes the menu and gives the focus to its button", async (t) => {
  const { button, isOpen } = await openMenu(t);
  assert.equal(press(document.body, "Escape").defaultPrevented, false);
  click(button);
  find("#bio").focus();
  assert.equal(press(find("#bio"), "Escape").defaultPrevented, true);
  assert.equal(isOpen(), false);
  expectElement(document.activeElement, button);
});

test("the menu closes when the reader goes on elsewhere", async (t) => {
  const { button, isOpen } = await openMenu(t);
  click(button);
  find("#bio").focus();
  assert.equal(isOpen(), true);
  find("#elsewhere").focus();
  assert.equal(isOpen(), false);
  click(button);
  click(find("main"));
  assert.equal(isOpen(), false);
  click(button);
  comeBack();
  assert.equal(isOpen(), false);
});

test("a screen that becomes narrow hides the links and keeps the focus in the header", async (t) => {
  const { page, button, menu } = await openMenu(t, { width: 1200 });
  find("#bio").focus();
  page.change({ width: 600 });
  assert.equal(menu.hidden, true);
  assert.equal(button.hidden, false);
  expectElement(document.activeElement, button);
  page.change({ width: 1200 });
  assert.equal(menu.hidden, false);
  assert.equal(button.hidden, true);
});

test("the stylesheet says which screens are narrow, with a media query or a width", async (t) => {
  for (const token of ["(max-width: 700px)", "700px", ""]) {
    const { page, button } = await openMenu(t, { width: 800, token });
    assert.equal(button.hidden, token !== "", token);
    page.change({ width: 600 });
    assert.equal(button.hidden, false, token);
  }
});
