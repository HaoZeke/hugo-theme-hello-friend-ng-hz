// Reading lists of OokCite. A small element stands in for the one that OokCite serves, and asks for
// nothing, draws everything anew after a change, and adds another listener each time, as that one does.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type TestPage, click, find, openPage, press, settle, textsOf } from "./test-support/page.ts";

const HOST = "https://ookcite-api.turtletech.us";
const FILE = `${HOST}/api/v1/embed/collection.js`;
const INTEGRITY = `sha384-${"A".repeat(64)}`;
const UNAVAILABLE = "The embedded list is unavailable. Use the link above to open it in OokCite.";
const TOKEN = "abc-DEF_123";

const reader = (settings = ""): string =>
  `<div class="ook-reader" tabindex="0" data-token="${TOKEN}" ${settings}><p role="status">Loading</p></div>`;

const inDialog = (settings = ""): string =>
  `<div class="ook-tools"><button type="button" data-ook-open hidden>Browse</button>
    <dialog><form method="dialog"><button autofocus>Close</button></form>${reader(settings)}</dialog></div>`;

interface Site extends TestPage {
  /** The scripts that the page has asked for. */
  files: HTMLScriptElement[];
  /** The tokens for which the element has asked OokCite. */
  requests: string[];
  /** What was copied. */
  copied: string[];
}

/** Opens a page with this markup. The clipboard can be one that refuses. */
async function openSite(t: TestContext, markup: string, isRefused = false): Promise<Site> {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const site: Site = { ...openPage(t, markup), files: [], requests: [], copied: [] };
  document.head.append = (file) => void site.files.push(file as HTMLScriptElement);
  document.execCommand = () => false;
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (text: string) => {
        if (isRefused) throw new Error("Not allowed");
        site.copied.push(text);
      },
    },
  });
  await site.run("ookcite-embed.ts");
  return site;
}

/** Lets the script of OokCite come, which defines its element. */
async function answer({ files, requests }: Site): Promise<void> {
  class List extends HTMLElement {
    static observedAttributes = ["token", "api-base", "theme"];
    readonly root = this.attachShadow({ mode: "open" });

    connectedCallback(): void {
      this.load();
    }
    attributeChangedCallback(name: string): void {
      if (name === "theme") this.draw();
      else this.load();
    }
    load(): void {
      const token = this.getAttribute("token");
      if (token) requests.push(token);
      this.draw();
    }
    draw(): void {
      this.root.innerHTML = `
        <button data-copy-url="https://ookcite.example/list.bib">Copy address</button>
        <button data-toggle="abs-0">Abstract</button> <button data-toggle="bib-0">BibTeX</button>
        <button data-copy-bib="bib-0">Copy BibTeX</button>
        <div class="drawer" id="abs-0">We show</div> <div class="drawer" id="bib-0"><pre>@article{a}</pre></div>`;
      this.root.addEventListener("click", ({ target }) => {
        const id = (target as HTMLElement).dataset.toggle;
        if (id) this.root.getElementById(id)?.classList.toggle("open");
      });
    }
  }
  window.customElements.define("ookcite-collection", List);
  files.splice(0).forEach((file) => file.dispatchEvent(new Event("load")));
  await settle();
}

const list = (): HTMLElement => find("ookcite-collection");
const partOf = (selector: string): HTMLElement => find(selector, list().shadowRoot!);
const status = (): string => textsOf(".ook-reader > [role=status]").join();

/** Which parts of the list are open, and which buttons say so. */
const openParts = (): string[] =>
  ["abs-0", "bib-0"].filter((id) => {
    const isOpen = partOf(`#${id}`).classList.contains("open");
    assert.equal(partOf(`[data-toggle="${id}"]`).getAttribute("aria-expanded"), String(isOpen), id);
    return isOpen;
  });

test("a button opens the list in a dialog, and asks for everything once", async (t) => {
  const site = await openSite(t, inDialog(`data-integrity="${INTEGRITY}" data-ook-group-by="year" data-ook-compact="no"
    data-ook-searchable="false" data-ook-limit="10" data-ook-api-base="${HOST}/" data-ook-site-base="http://x.example"`));
  const button = find("[data-ook-open]");
  assert.deepEqual([button.hidden, site.files.length], [false, 0]);

  click(button);
  assert.equal(find<HTMLDialogElement>("dialog").open, true);
  const [file] = site.files;
  assert.deepEqual([file?.src, file?.getAttribute("integrity"), file?.crossOrigin], [FILE, INTEGRITY, "anonymous"]);
  await answer(site);
  assert.deepEqual(site.requests, [TOKEN]);
  const attributes = Object.fromEntries([...list().attributes].map(({ name, value }) => [name, value]));
  assert.deepEqual(attributes, {
    theme: "light",
    "group-by": "year",
    compact: "true",
    "hide-header": "true",
    searchable: "false",
    limit: "10",
    "api-base": `${HOST}/`,
    token: TOKEN,
  });

  find<HTMLDialogElement>("dialog").close();
  assert.ok(document.activeElement === button, "The focus has not gone back");
  click(button);
  await settle();
  assert.deepEqual([site.files.length, site.requests.length], [0, 1]);
});

test("the buttons of a list act once, however often it has been drawn, and say what is open", async (t) => {
  const site = await openSite(t, inDialog());
  click(find("[data-ook-open]"));
  await answer(site);
  for (const theme of ["dark", "light", "dark"]) list().setAttribute("theme", theme);
  await settle();
  assert.deepEqual(openParts(), []);
  click(partOf('[data-toggle="bib-0"]'));
  assert.deepEqual(openParts(), ["bib-0"]);
  click(partOf('[data-toggle="abs-0"]'));
  click(partOf('[data-toggle="bib-0"]'));
  assert.deepEqual(openParts(), ["abs-0"]);
  list().setAttribute("theme", "light"); // This draws the list again, with all parts closed.
  await settle();
  assert.deepEqual(openParts(), []);
});

test("copying is announced outside the list, which draws over everything in it", async (t) => {
  const site = await openSite(t, inDialog());
  click(find("[data-ook-open]"));
  await answer(site);
  for (const [button, text, message] of [
    ["[data-copy-bib]", "@article{a}", "BibTeX copied"],
    ["[data-copy-url]", "https://ookcite.example/list.bib", "Address copied"],
  ] as const) {
    const label = partOf(button).textContent;
    click(partOf(button));
    await settle();
    assert.equal(site.copied.pop(), text);
    assert.equal(partOf(button).textContent, "Copied");
    await new Promise(requestAnimationFrame);
    assert.equal(status(), message);
    t.mock.timers.tick(3000);
    assert.deepEqual([partOf(button).textContent, status()], [label, ""]);
  }
  assert.deepEqual(site.copied, []);
});

test("when the browser refuses to copy, the entry is open and selected", async (t) => {
  const site = await openSite(t, inDialog(), true);
  click(find("[data-ook-open]"));
  await answer(site);
  click(partOf("[data-copy-bib]"));
  await settle();
  assert.deepEqual(openParts(), ["bib-0"]);
  await new Promise(requestAnimationFrame);
  assert.equal(status(), "Opened BibTeX for manual copying");
  click(partOf("[data-copy-url]"));
  await settle();
  await new Promise(requestAnimationFrame);
  assert.equal(status(), "The browser has refused. The address is https://ookcite.example/list.bib");
});

test("a list that does not come says so, and opening it again is another try", async (t) => {
  const site = await openSite(t, inDialog());
  const open = async (): Promise<void> => {
    find<HTMLDialogElement>("dialog").close();
    click(find("[data-ook-open]"));
    await settle();
  };
  await open();
  assert.equal(status(), "Loading");
  site.files.splice(0).forEach((file) => file.dispatchEvent(new Event("error")));
  await settle();
  await new Promise(requestAnimationFrame);
  assert.equal(status(), UNAVAILABLE);

  await open();
  assert.equal(site.files.length, 1);
  t.mock.timers.tick(15_000);
  await settle();
  await new Promise(requestAnimationFrame);
  assert.equal(status(), UNAVAILABLE);

  await open();
  assert.equal(site.files.length, 1, "The file that is on its way was asked for again");
  await answer(site);
  assert.deepEqual(site.requests, [TOKEN]);
});

test("no script comes from another host without a checksum, or for a token that cannot be one", async (t) => {
  for (const settings of [
    'data-api-host="https://lists.example"',
    'data-api-host="http://ookcite-api.turtletech.us"',
    'data-integrity="sha384-short"',
  ]) {
    const { files } = await openSite(t, inDialog(settings));
    click(find("[data-ook-open]"));
    await settle();
    await new Promise(requestAnimationFrame);
    assert.deepEqual([files, status()], [[], UNAVAILABLE], settings);
  }
  const { files } = await openSite(t, inDialog().replace(TOKEN, "../me"));
  click(find("[data-ook-open]"));
  assert.deepEqual(files, []);

  const other = await openSite(t, inDialog(`data-api-host="https://lists.example/ook/" data-integrity="${INTEGRITY}"`));
  click(find("[data-ook-open]"));
  assert.deepEqual(other.files.map(({ src }) => src), ["https://lists.example/ook/api/v1/embed/collection.js"]);
});

test("a list in the page itself comes when the reader is almost there", async (t) => {
  let report: IntersectionObserverCallback = () => {};
  const observer = { observe: () => {}, disconnect: () => {} } as unknown as IntersectionObserver;
  Object.defineProperty(globalThis, "IntersectionObserver", {
    configurable: true,
    value: function (callback: IntersectionObserverCallback) {
      report = callback;
      return observer;
    },
  });
  const site = await openSite(t, `<div class="ook-tools" data-mode="inline">${reader("hidden")}</div>`);
  const see = (isIntersecting: boolean): void => report([{ isIntersecting } as IntersectionObserverEntry], observer);
  assert.equal(find(".ook-reader").hidden, false);
  see(false);
  assert.deepEqual(site.files, []);
  see(true);
  await answer(site);
  assert.deepEqual(site.requests, [TOKEN]);
});

test("a frame gets the theme of the page and the height that it asks for", async (t) => {
  const page = `${HOST}/api/v1/shared/${TOKEN}/embed`;
  const markup = `
    <iframe id="themed" data-ookcite-token="${TOKEN}" src="${page}?theme=dark&amp;limit=5"></iframe>
    <iframe id="plain" data-ookcite-token="other-token" src="${page}"></iframe>
    <iframe id="moved" data-ookcite-token="${TOKEN}" data-api-host="https://lists.example" src="${page}?theme=dark"></iframe>`;
  await openSite(t, markup);
  const addresses = [...document.querySelectorAll("iframe")].map(({ src }) => src);
  assert.deepEqual(addresses, [`${page}?theme=light&limit=5`, page, `${page}?theme=dark`]);

  const frame = find<HTMLIFrameElement>("#themed");
  const messages: unknown[] = [];
  const source = { postMessage: (message: object, origin: string) => void messages.push({ ...message, origin }) };
  Object.defineProperty(frame, "contentWindow", { value: source });
  Object.defineProperty(frame, "contentDocument", { value: null });
  frame.dispatchEvent(new Event("load"));
  document.documentElement.dataset.theme = "dark";
  await settle();
  assert.deepEqual(messages, [
    { type: "ookcite:theme", theme: "light", origin: HOST },
    { type: "ookcite:theme", theme: "dark", origin: HOST },
  ]);

  const send = (data: object, origin = HOST): void =>
    void window.dispatchEvent(Object.assign(new Event("message"), { data, origin, source }));
  const resize = { type: "ookcite:resize", token: TOKEN };
  for (const [data, height, origin] of [
    [{ ...resize, height: 700.4 }, "700px"],
    [{ ...resize, height: "9999" }, "4000px"],
    [{ ...resize, height: 1 }, "160px"],
    [{ ...resize, height: 300, token: "other-token" }, "160px"],
    [{ ...resize, height: 300, type: "other" }, "160px"],
    [{ ...resize, height: 300 }, "160px", "https://lists.example"],
  ] as const) {
    send(data, origin);
    assert.equal(frame.style.height, height, JSON.stringify(data));
  }
});

const COPY = `<div class="ook-copy"><button type="button" hidden>Copy BibTeX</button>
  <details><summary>View BibTeX</summary><textarea readonly>@book{b}</textarea></details><span role="status"></span></div>`;

test("a button copies the BibTeX of a paper, or shows it selected", async (t) => {
  const { copied } = await openSite(t, COPY);
  assert.equal(find("button").hidden, false);
  click(find("button"));
  await settle();
  await new Promise(requestAnimationFrame);
  assert.deepEqual(copied, ["@book{b}"]);
  assert.deepEqual(textsOf("button, [role=status]"), ["Copy BibTeX", "Copied"]);
  assert.equal(find("details").hasAttribute("open"), false);

  await openSite(t, COPY, true);
  click(find("button"));
  await settle();
  await new Promise(requestAnimationFrame);
  assert.deepEqual(textsOf("button, [role=status]"), ["Copy BibTeX", "Selected for manual copying"]);
  assert.equal(find("details").hasAttribute("open"), true);
  assert.equal(document.activeElement?.tagName, "TEXTAREA");
});

test("the keys for a search do nothing while the dialog is open", async (t) => {
  await openSite(t, inDialog());
  const keys: string[] = [];
  document.addEventListener("keydown", ({ key }) => void keys.push(key));
  click(find("[data-ook-open]"));
  press(find("dialog"), "/");
  press(find("dialog"), "k", { ctrlKey: true });
  press(find("dialog"), "a");
  assert.deepEqual(keys, ["a"]);
});
