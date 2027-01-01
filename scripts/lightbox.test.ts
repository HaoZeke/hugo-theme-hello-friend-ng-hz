// The viewer for the images of an article.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { click, expectElement, find, openPage, press, resize, settle, textsOf, until } from "./test-support/page.ts";

const SITE = "https://example.com";

/** Opens a post with these images. The viewer itself is built by the first click. */
async function openPost(t: TestContext, images: string) {
  const page = openPage(t, `<article><div class="post-content">${images}</div></article>`, `${SITE}/posts/demo/`);
  await page.run("lightbox.ts");
  return page;
}

const triggers = () => [...document.querySelectorAll<HTMLElement>('[aria-haspopup="dialog"]')];
const viewer = () => find<HTMLDialogElement>("dialog");
const picture = () => find<HTMLImageElement>("dialog img");
const original = () => find<HTMLAnchorElement>(".lightbox__open");
const colors = () => find<HTMLButtonElement>(".lightbox__toggle");
const status = () => find("dialog [role=status]");

/** Opens the viewer at one of the images. */
function open(at = 0): HTMLElement {
  const trigger = triggers()[at];
  assert.ok(trigger);
  assert.equal(click(trigger).defaultPrevented, true);
  assert.equal(viewer().open, true);
  return trigger;
}

/** The address that the viewer shows for an image. */
async function fullSizeOf(t: TestContext, image: string, currentSrc?: string): Promise<string> {
  const page = openPage(t, `<div class="post-content">${image}</div>`, `${SITE}/posts/demo/`);
  if (currentSrc) Object.defineProperty(find("img"), "currentSrc", { value: SITE + currentSrc });
  await page.run("lightbox.ts");
  open();
  assert.equal(original().href, picture().src);
  return picture().src.replace(SITE, "");
}

test("an image becomes a button with a name, and stays where it is", async (t) => {
  await openPost(
    t,
    `<img src="/a.png" alt="Phase diagram">
     <figure><picture><img src="/b.png" alt=""></picture><figcaption>Energy  over
       time</figcaption></figure>
     <img src="/c.png">`,
  );
  assert.deepEqual(
    triggers().map((image) => [
      image.parentElement?.tagName,
      image.tagName,
      image.getAttribute("role"),
      image.tabIndex,
      image.getAttribute("aria-label"),
    ]),
    [
      ["DIV", "IMG", "button", 0, "Enlarge image: Phase diagram"],
      ["PICTURE", "IMG", "button", 0, "Enlarge image: Energy over time"],
      ["DIV", "IMG", "button", 0, "Enlarge image"],
    ],
  );
  assert.equal(find("picture").parentElement?.tagName, "FIGURE");
  expectElement(document.querySelector("dialog"), null);
});

test("Enter and Space open an image as they press any button", async (t) => {
  await openPost(t, '<img src="/a.png" alt="A">');
  const image = find("img");
  const release = (init: KeyboardEventInit = {}): boolean =>
    image.dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true, ...init }));

  for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
    assert.equal(press(image, "Enter", init).defaultPrevented, false);
    assert.equal(press(image, " ", init).defaultPrevented, false);
    release(init);
  }
  assert.equal(press(image, "a").defaultPrevented, false);
  expectElement(document.querySelector("dialog"), null);

  assert.equal(press(image, "Enter").defaultPrevented, true);
  assert.equal(viewer().open, true);
  viewer().close();
  expectElement(document.activeElement, image);
  // The browser repeats a key that is held down, also after the viewer has been closed with it.
  assert.equal(press(image, "Enter", { repeat: true }).defaultPrevented, true);
  assert.equal(viewer().open, false);

  assert.equal(press(image, " ").defaultPrevented, true);
  assert.equal(viewer().open, false);
  release();
  assert.equal(viewer().open, true);
});

test("a caption keeps the signs that also have a meaning in markup", async (t) => {
  const caption = "<figcaption>Layout of <code>Vec&lt;T&gt;</code></figcaption>";
  await openPost(t, `<figure><img src="/a.png" alt="">${caption}</figure>`);
  assert.equal(open().getAttribute("aria-label"), "Enlarge image: Layout of Vec<T>");
  assert.equal(find("dialog figcaption").textContent, "Layout of Vec<T>");
  assert.equal(picture().alt, "Layout of Vec<T>");
});

test("an enlarged plot keeps its credit and leaves the links in the article", async (t) => {
  const note = '<sup id="fnref-plot-3-0"><a href="#fn:1">1</a></sup>';
  const links = '<a href="/data">eOn archive</a>. <a href="/a.png" download>PNG</a>';
  await openPost(
    t,
    `<figure><img src="/a.png" alt="Energy"><figcaption><p>Image 12.${note}</p><small class="figure-links">${links}</small></figcaption></figure>`,
  );
  open();
  const description = "Image 12. eOn archive.";
  assert.equal(find("dialog figcaption").textContent, description);
  await until(() => status().textContent === description);
  assert.equal(find("article figcaption sup a").getAttribute("href"), "#fn:1");
  assert.equal(find("article figcaption a[download]").getAttribute("href"), "/a.png");
});

test("decoration, parts of a component and links to pages stay as they are", async (t) => {
  await openPost(
    t,
    `<img src="/a.png" alt="">
     <img src="/a.png" alt="A" aria-hidden="true">
     <img src="/a.png" alt="A" role="presentation">
     <img src="/a.png" alt="A" role="none">
     <img src="/a.png" alt="A" class="no-lightbox">
     <div data-no-lightbox><img src="/a.png" alt="A"></div>
     <div class="ookcite-card"><img src="/a.png" alt="A"></div>
     <button><img src="/a.png" alt="A"></button>
     <a href="/posts/other/"><img src="/a.png" alt="A"></a>
     <a href="mailto:me@example.png"><img src="/a.png" alt="A"></a>
     <a href="/a.png" aria-haspopup="menu"><img src="/a.png" alt="A"></a>
     <img src="data:image/png;base64,AAAA" alt="A">`,
  );
  assert.deepEqual(triggers().map(({ outerHTML }) => outerHTML), []);
  assert.equal(document.querySelectorAll("[data-lightbox-ready]").length, 0);
});

test("a link to a larger version opens in the viewer", async (t) => {
  await openPost(
    t,
    `<a href="/full.jpg?v=2"><img src="/small.jpg" alt="A"></a>
     <a href="/b"><img src="/b" alt="B"></a>`,
  );
  assert.deepEqual(triggers().map(({ tagName }) => tagName), ["A", "A"]);
  open(0);
  assert.equal(picture().src, `${SITE}/full.jpg?v=2`);
});

test("a click that asks for a new tab is left to the browser", async (t) => {
  await openPost(t, '<a href="/full.jpg"><img src="/small.jpg" alt="A"></a>');
  for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
    assert.equal(click(find("a"), init).defaultPrevented, false);
  }
  expectElement(document.querySelector("dialog"), null);
});

test("the viewer shows the largest version that the page offers", async (t) => {
  const widths = "/s.png 400w, /m,1.png 800w, /l.png 1600w";
  assert.equal(await fullSizeOf(t, `<img src="/s.png" srcset="${widths}">`), "/l.png");
  assert.equal(await fullSizeOf(t, `<img src="/x.png" width="800" srcset="${widths}">`), "/l.png");
  assert.equal(await fullSizeOf(t, `<img src="/x.png" width="2000" srcset="${widths}">`), "/x.png");
  assert.equal(await fullSizeOf(t, `<img src="/x.png" srcset="${widths}">`), "/x.png");
  assert.equal(await fullSizeOf(t, '<img src="/s.png" srcset="/s.png 100w,/l.png 200w">'), "/l.png");

  const named = `<img src="/s.png" srcset="${widths}" data-lightbox-src="../raw.png">`;
  assert.equal(await fullSizeOf(t, named), "/posts/raw.png");
  assert.equal(await fullSizeOf(t, '<figure data-lightbox-src="/raw.png"><img src="/s.png"></figure>'), "/raw.png");
});

test("a larger version can be on another host, with or without the protocol", async (t) => {
  for (const address of ["https://img.example/l.png", "//img.example/l.png"]) {
    const full = "https://img.example/l.png";
    assert.equal(await fullSizeOf(t, `<img src="/s.png" data-lightbox-src="${address}">`), full);
    assert.equal(await fullSizeOf(t, `<img src="/s.png" width="400" srcset="${address} 1600w">`), full);
  }
});

test("in a list of densities, the usual image counts as the smallest", async (t) => {
  assert.equal(await fullSizeOf(t, '<img src="/a.png" srcset="/a-2x.png 2x, /a-3x.png 3x">'), "/a-3x.png");
  assert.equal(await fullSizeOf(t, '<img src="/a.png" width="600" srcset="/a.png, /a-2x.png 2x">'), "/a-2x.png");
});

test("a <source> counts when the browser uses it", async (t) => {
  const webp = '<source type="image/webp" srcset="/a-400.webp 400w, /a-1600.webp 1600w">';
  const image = '<img src="/a.png" width="800">';
  assert.equal(await fullSizeOf(t, `<picture>${webp}${image}</picture>`, "/a-400.webp"), "/a-1600.webp");
  assert.equal(await fullSizeOf(t, `<picture>${webp}${image}</picture>`, "/a.png"), "/a.png");
});

test("a <source> for this window is a picture of its own", async (t) => {
  const image = '<img src="/wide.png" width="3000">';
  const forWindow = (media: string) =>
    `<picture><source media="${media}" srcset="/tall-400.png 400w, /tall-800.png 800w">${image}</picture>`;
  assert.equal(await fullSizeOf(t, forWindow("(min-width: 100px)")), "/tall-800.png");
  assert.equal(await fullSizeOf(t, forWindow("(max-width: 100px)")), "/wide.png");
});

const THREE = `
  <figure><img src="/a.png" alt="First"><figcaption>The first</figcaption></figure>
  <img src="/b.svg" alt="Second">
  <img src="/c.png" alt="Third">`;

test("keys and buttons lead round all images", async (t) => {
  await openPost(t, THREE);
  open(0);
  const shown = () => [find(".lightbox__counter").textContent, picture().alt, find("dialog figcaption").textContent];
  assert.deepEqual(shown(), ["1 / 3", "First", "The first"]);
  await until(() => status().textContent === "1 / 3: The first");

  assert.equal(press(viewer(), "ArrowRight").defaultPrevented, true);
  assert.deepEqual(shown(), ["2 / 3", "Second", "Second"]);
  press(viewer(), "End");
  assert.equal(shown()[0], "3 / 3");
  press(viewer(), "ArrowRight");
  assert.equal(shown()[0], "1 / 3");
  press(viewer(), "ArrowLeft");
  assert.equal(shown()[0], "3 / 3");
  press(viewer(), "Home");
  assert.equal(shown()[0], "1 / 3");
  click(find('[aria-label="Previous image"]'));
  click(find('[aria-label="Previous image"]'));
  click(find('[aria-label="Next image"]'));
  assert.equal(shown()[0], "3 / 3");
  await until(() => status().textContent === "3 / 3: Third");
});

test("the actual size view lets the focused picture scroll without changing images", async (t) => {
  await openPost(t, THREE);
  const trigger = open();
  const image = picture();
  const button = find<HTMLButtonElement>(".lightbox__size");
  const viewport = find(".lightbox__viewport");
  Object.defineProperties(image, { naturalWidth: { value: 1600 }, naturalHeight: { value: 900 } });
  resize(image, { clientWidth: 320, clientHeight: 180 });
  assert.equal(button.hidden, false);
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.equal(viewport.hasAttribute("tabindex"), false);
  click(button);
  assert.equal(button.getAttribute("aria-pressed"), "true");
  assert.equal(viewport.tabIndex, 0);
  expectElement(document.activeElement, viewport);
  for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"]) {
    assert.equal(press(viewport, key).defaultPrevented, false, key);
  }
  assert.equal(picture().alt, "First");
  click(find(".lightbox__nav--next"));
  assert.equal(picture().alt, "Second");
  assert.equal(button.getAttribute("aria-pressed"), "false");
  assert.equal(viewport.hasAttribute("tabindex"), false);
  resize(image, { clientWidth: 320, clientHeight: 180 });
  click(button);
  click(find(".lightbox__close"));
  expectElement(document.activeElement, trigger);
  open();
  assert.equal(button.getAttribute("aria-pressed"), "false");
});

test("an image already at its own size needs no enlargement button", async (t) => {
  await openPost(t, THREE);
  open();
  const image = picture();
  const button = find<HTMLButtonElement>(".lightbox__size");
  Object.defineProperties(image, { naturalWidth: { value: 500 }, naturalHeight: { value: 750 } });
  resize(image, { clientWidth: 500, clientHeight: 750 });
  assert.equal(button.hidden, true);
  resize(image, { clientWidth: 200, clientHeight: 300 });
  assert.equal(button.hidden, false);
  button.focus();
  resize(image, { clientWidth: 500, clientHeight: 750 });
  assert.equal(button.hidden, true);
  expectElement(document.activeElement, find(".lightbox__close"));
});

test("keys with a modifier are left to the browser", async (t) => {
  await openPost(t, THREE);
  open(1);
  assert.equal(press(viewer(), "ArrowLeft", { altKey: true }).defaultPrevented, false);
  assert.equal(press(viewer(), "ArrowRight", { metaKey: true }).defaultPrevented, false);
  assert.equal(picture().alt, "Second");
});

test("no search opens around the viewer", async (t) => {
  await openPost(t, THREE);
  const heard: string[] = [];
  document.addEventListener("keydown", ({ key }) => void heard.push(key));
  open();
  assert.equal(press(viewer(), "k", { ctrlKey: true }).defaultPrevented, true);
  assert.equal(press(viewer(), "/").defaultPrevented, true);
  press(viewer(), "?");
  assert.deepEqual(heard, ["?"]);
  viewer().close();
  assert.equal(press(document.body, "/").defaultPrevented, false);
  assert.deepEqual(heard, ["?", "/"]);
});

test("an image alone has no counter and no arrows", async (t) => {
  await openPost(t, '<img src="/a.png">');
  open();
  assert.equal(find(".lightbox__counter").textContent, "");
  assert.equal(find("dialog figcaption").hidden, true);
  const arrows = [...document.querySelectorAll<HTMLElement>(".lightbox__nav")];
  assert.deepEqual(arrows.map(({ hidden }) => hidden), [true, true]);
  assert.equal(press(viewer(), "ArrowRight").defaultPrevented, false);
  await until(() => status().textContent === "Image");
});

test("a drawing is offered as a download, because its page could run scripts", async (t) => {
  await openPost(t, THREE);
  open(0);
  assert.equal(original().hasAttribute("download"), false);
  press(viewer(), "ArrowRight");
  assert.equal(original().hasAttribute("download"), true);
  assert.equal(original().rel, "noopener noreferrer");
});

test("in the dark theme, a plot can be seen in its original colors", async (t) => {
  await openPost(
    t,
    `<figure class="plot"><img src="/a.png" alt="Plot"></figure>
     <figure class="plot no-invert"><img src="/b.png" alt="As it is"></figure>
     <img class="diagram" src="/c.png" alt="Diagram">`,
  );
  document.documentElement.dataset.theme = "dark";
  open(0);
  const figure = find("dialog figure");
  assert.equal(figure.className, "lightbox__figure is-plot");
  assert.equal(colors().hidden, false);
  assert.equal(press(viewer(), "c").defaultPrevented, true);
  assert.deepEqual([figure.dataset.rawColors, colors().getAttribute("aria-pressed")], ["true", "true"]);
  click(colors());
  assert.deepEqual([figure.dataset.rawColors, colors().getAttribute("aria-pressed")], ["false", "false"]);

  // The next image has no such button, so the focus needs another place.
  click(colors());
  colors().focus();
  press(viewer(), "ArrowRight");
  assert.equal(colors().hidden, true);
  expectElement(document.activeElement, find(".lightbox__close"));
  assert.deepEqual([figure.className, figure.dataset.rawColors], ["lightbox__figure", "false"]);
  assert.equal(press(viewer(), "c").defaultPrevented, false);
  press(viewer(), "ArrowRight");
  assert.equal(figure.className, "lightbox__figure is-diagram");
  assert.equal(colors().hidden, true);
});

test("the button for the original colors is there only when the colors are changed", async (t) => {
  const page = await openPost(t, '<img class="drawing" src="/a.png" alt="Drawing">');
  open();
  assert.equal(colors().hidden, true);
  viewer().close();
  document.documentElement.dataset.theme = "dark";
  open();
  assert.equal(colors().hidden, false);
  localStorage.setItem("hf-shortcuts", "off");
  assert.equal(press(viewer(), "c").defaultPrevented, false);
  viewer().close();
  page.change({ forcedColors: "active" });
  open();
  assert.equal(colors().hidden, true);
});

test("the focus goes back to the image that opened the viewer", async (t) => {
  await openPost(t, THREE);
  const trigger = open(1);
  press(viewer(), "ArrowRight");
  click(find(".lightbox__close"));
  assert.equal(viewer().open, false);
  expectElement(document.activeElement, trigger);

  open(2);
  assert.equal(textsOf("dialog").length, 1);
  viewer().dispatchEvent(new Event("pointerdown"));
  click(viewer());
  assert.equal(viewer().open, false);
  await settle();
});
