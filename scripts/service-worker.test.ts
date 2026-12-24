// The service worker that keeps articles for reading without a connection, and the one that removes it.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { readKept, storeName } from "../assets/js/lib/offline-store.ts";
import { answerFetches } from "./test-support/network.ts";
import { settle } from "./test-support/page.ts";
import { type Stores, type TestWorker, WORKER, asRedirected, openStores, startWorker } from "./test-support/worker.ts";

const HASH = "0123456789abcdef".repeat(4);
const STYLE = `/main.${HASH}.css`;
const SCRIPT = `/js/menu.${HASH}.js`;
const FONT = "/fonts/text.woff2";
const STORE = storeName(WORKER);

/** A page as Hugo writes it. Not all of its attributes have quotes. */
const page = (text: string): string =>
  [
    `<!doctype html><link rel=stylesheet href=${STYLE} integrity="sha512-a">`,
    `<link rel="preload" as="font" href="${FONT}"><link rel=canonical href=https://example.com/posts/>`,
    `<script src="https://other.example/count.js"></script><script defer src="${SCRIPT}"></script>`,
    `<p>${text}</p>`,
  ].join("");

const A = { address: "/posts/a/", title: "A", listPage: "/offline/" };
const B = { address: "/posts/b/", title: "B", listPage: "/offline/" };
const C = { address: "/posts/c/", title: "C", listPage: "/offline/" };
const LIST = ["/sw.js?kept", "/sw.js?page"];
/** Those of another script, and of another site at the same origin. */
const OTHER_STORES = ["mathjax", storeName("https://example.com/blog/sw.js")];

interface TestSite {
  /** The text of each file, by its path. */
  files: Record<string, string>;
  isOnline: boolean;
  /** What the server says when it has a fault. */
  fault?: number;
  /** Changes an answer before it is sent. */
  change: (answer: Response) => Response | Promise<Response>;
  /** The paths that have been asked for since the last call. */
  requests(): string[];
}

async function start(t: TestContext): Promise<{ site: TestSite; stores: Stores; worker: TestWorker }> {
  const files: Record<string, string> = {
    "/posts/a/": page('A <img src="/a.png"> <img src="/later.png">'),
    "/posts/b/": page('B <img src="/b.png">'),
    "/posts/c/": page("C"),
    "/offline/": page("The list"),
    "/fr/offline/": page("La liste"),
  };
  for (const path of [STYLE, SCRIPT, FONT, "/a.png", "/b.png", "/later.png", "/a.pdf"]) files[path] = `File ${path}`;
  const requests = answerFetches(t, async ({ pathname }) => {
    if (!site.isOnline) throw new TypeError("Failed to fetch");
    const text = site.fault ? "A fault" : site.files[pathname];
    return site.change(new Response(text ?? "Not here", { status: site.fault ?? (text === undefined ? 404 : 200) }));
  });
  const site: TestSite = {
    files,
    isOnline: true,
    change: (answer) => answer,
    requests: () => requests.splice(0).map(({ url }) => new URL(url).pathname),
  };
  const stores = openStores(t);
  const worker = await startWorker(t);
  return { site, stores, worker };
}

const titles = async (): Promise<string[]> => (await readKept(WORKER)).pages.map(({ title }) => title);

/** Fails unless the browser gets an error in place of an answer. */
const expectError = (answer: Promise<string> | undefined): Promise<void> => assert.rejects(async () => answer);

test("an opened article is stored, with the files that it names and those that it has loaded", async (t) => {
  const { site, stores, worker } = await start(t);
  await worker.tell({ ...A, language: "en-us", files: ["/a.png", "/gone.png", STYLE] });
  assert.deepEqual(await stores.addressesIn(STORE), [
    "/a.png",
    FONT,
    SCRIPT,
    STYLE,
    "/posts/a/",
    ...LIST,
  ]);
  const files = [STYLE, FONT, SCRIPT, "/a.png", "/gone.png"].map((path) => `https://example.com${path}`);
  const kept = await readKept(WORKER);
  assert.deepEqual(kept.pages, [{ address: "https://example.com/posts/a/", title: "A", language: "en-us", files }]);

  // The next one needs the same files. Those whose address changes with the content are not loaded again.
  site.requests();
  await worker.tell(B);
  assert.deepEqual(site.requests().sort(), [FONT, "/posts/b/"].sort());
  assert.deepEqual(await titles(), ["B", "A"]);
});

test("without a connection a stored article opens, and the list takes the place of any other page", async (t) => {
  const { site, worker } = await start(t);
  await worker.tell({ ...A, files: ["/a.png"] });
  const list = site.files["/offline/"];
  site.isOnline = false;
  assert.equal(await worker.open("/posts/a/"), site.files["/posts/a/"]);
  assert.equal(await worker.open("/posts/a/?utm_source=feed"), site.files["/posts/a/"]);
  assert.equal(await worker.load("/a.png", "image"), "File /a.png");
  assert.equal(await worker.load(STYLE, "style"), `File ${STYLE}`);
  assert.equal(await worker.open("/posts/b/"), list);
  assert.equal(await worker.open("/v1.2/"), list);
  assert.equal(await worker.open("/b.html"), list);
  // It would be no answer for a file, or in a frame.
  await expectError(worker.open("/a.pdf"));
  await expectError(worker.open("/posts/b/", { destination: "iframe" }));
  await expectError(worker.load("/b.png", "image"));
});

test("with a connection pages come from the site, and only files that never change from the store", async (t) => {
  const { site, worker } = await start(t);
  await worker.tell({ ...A, files: ["/a.png"] });
  site.files["/posts/a/"] = "A new text";
  site.files["/a.png"] = "A new picture";
  site.requests();
  assert.equal(await worker.open("/posts/a/"), "A new text");
  assert.equal(await worker.load("/a.png", "image"), "A new picture");
  assert.equal(await worker.load(SCRIPT, "script"), `File ${SCRIPT}`);
  assert.equal(await worker.open("/posts/z/"), "Not here");
  assert.deepEqual(site.requests(), ["/posts/a/", "/a.png", "/posts/z/"]);
});

test("the worker leaves everything else to the browser", async (t) => {
  const { site, worker } = await start(t);
  await worker.tell(A);
  site.requests();
  assert.equal(worker.open("/posts/a/", { method: "POST" }), undefined);
  assert.equal(worker.load("/index.json", ""), undefined);
  assert.equal(worker.load("/talk.mp4", "video"), undefined);
  assert.equal(worker.load("https://other.example/count.js", "script"), undefined);
  assert.deepEqual(site.requests(), []);
});

test("the copy opens when the server has a fault, or takes too long to answer", async (t) => {
  const { site, worker } = await start(t);
  await worker.tell(A);
  site.fault = 503;
  assert.equal(await worker.open("/posts/a/"), site.files["/posts/a/"]);
  assert.equal(await worker.open("/posts/b/"), "A fault");

  site.fault = undefined;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let answerNow = (): void => {};
  const isTime = new Promise<void>((resolve) => {
    answerNow = resolve;
  });
  site.change = async (answer) => {
    await isTime;
    return answer;
  };
  site.files["/posts/a/"] = "A new text";
  const stored = worker.open("/posts/a/");
  const other = worker.open("/posts/b/");
  await settle();
  t.mock.timers.tick(4000);
  assert.match((await stored) ?? "", /<p>A /);
  answerNow();
  assert.equal(await other, site.files["/posts/b/"]);
});

test("the answer to the request that the browser has sent itself is the one that counts", async (t) => {
  const { site, worker } = await start(t);
  await worker.tell(A);
  site.requests();
  assert.equal(await worker.open("/posts/a/", { early: Promise.resolve(new Response("Early")) }), "Early");
  // Without a connection, Chrome gives the worker an error here, and Firefox an answer that stands for one.
  for (const failure of [() => Promise.reject(new TypeError("Failed to fetch")), async () => Response.error()]) {
    assert.equal(await worker.open("/posts/a/", { early: failure() }), site.files["/posts/a/"]);
    assert.equal(await worker.open("/posts/b/", { early: failure() }), site.files["/offline/"]);
    await expectError(worker.open("/a.pdf", { early: failure() }));
  }
  assert.deepEqual(site.requests(), []);
});

test("the oldest article leaves a full list, with the files that only it needs", async (t) => {
  const { stores, worker } = await start(t);
  await worker.tell({ ...A, files: ["/a.png", "/fonts/a.woff2"], maxPages: 2 });
  await worker.tell({ ...B, files: ["/b.png"], maxPages: 2 });
  await worker.tell({ ...A, files: ["/a.png"], maxPages: 2 });
  assert.deepEqual(await titles(), ["A", "B"]);
  await worker.tell({ ...C, maxPages: 2 });
  assert.deepEqual(await titles(), ["C", "A"]);
  assert.deepEqual(await stores.addressesIn(STORE), [
    "/a.png",
    FONT,
    SCRIPT,
    STYLE,
    "/posts/a/",
    "/posts/c/",
    ...LIST,
  ]);
});

test("a font stays, because a page cannot always say that it needs it", async (t) => {
  const { site, stores, worker } = await start(t);
  site.files["/fonts/a.woff2"] = site.files["/fonts/old.woff"] = "A font";
  await worker.tell({ ...A, files: ["/fonts/a.woff2", "/fonts/old.woff"], maxPages: 1 });
  await worker.tell({ ...B, maxPages: 1 });
  assert.deepEqual(await titles(), ["B"]);
  const addresses = await stores.addressesIn(STORE);
  for (const font of ["/fonts/a.woff2", "/fonts/old.woff"]) assert.ok(addresses.includes(font), font);
});

test("a page that is no article is not stored, and leaves the list if it was one", async (t) => {
  const { stores, worker } = await start(t);
  const isStored = async (path: string): Promise<boolean> => (await stores.addressesIn(STORE)).includes(path);
  await worker.tell({ address: "/", listPage: "/offline/" });
  assert.deepEqual(await stores.addressesIn(STORE), [FONT, SCRIPT, STYLE, ...LIST]);
  await worker.tell(A);
  await worker.tell({ address: "/posts/b/" });
  assert.deepEqual([await titles(), await isStored("/posts/a/")], [["A"], true]);
  await worker.tell({ address: "/posts/a/" });
  assert.deepEqual([await titles(), await isStored("/posts/a/")], [[], false]);
});

test("what an article loads later is stored with it, and stays for as long as the article names it", async (t) => {
  const { site, stores, worker } = await start(t);
  const isStored = async (): Promise<boolean> => (await stores.addressesIn(STORE)).includes("/later.png");
  await worker.tell({ ...B, files: ["/later.png"], isNew: false });
  assert.deepEqual(site.requests(), []);
  await worker.tell(A);
  await worker.tell({ ...A, files: ["/later.png"], isNew: false });
  assert.equal(await isStored(), true);
  // The reader has not come as far on the next visit.
  await worker.tell(A);
  assert.equal(await isStored(), true);
  site.files["/posts/a/"] = page("A");
  await worker.tell(A);
  assert.equal(await isStored(), false);
});

test("the page with the list is loaded again for another language, and after a week", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const { site, worker } = await start(t);
  const isLoaded = (path: string): boolean => site.requests().includes(path);
  await worker.tell(A);
  assert.equal(isLoaded("/offline/"), true);
  await worker.tell(B);
  assert.equal(isLoaded("/offline/"), false);
  await worker.tell({ ...C, listPage: "/fr/offline/" });
  assert.equal(isLoaded("/fr/offline/"), true);
  t.mock.timers.setTime(7 * 24 * 60 * 60 * 1000);
  await worker.tell({ ...C, listPage: "/fr/offline/" });
  assert.equal(isLoaded("/fr/offline/"), true);
});

test("an article that cannot be loaded, or for which there is no room, changes nothing", async (t) => {
  const { site, stores, worker } = await start(t);
  await worker.tell(A);
  await worker.tell({ ...B, address: "/posts/z/" });
  site.isOnline = false;
  await worker.tell(B);
  site.isOnline = true;
  stores.isFull = true;
  await worker.tell(B);
  assert.deepEqual(await titles(), ["A"]);
  // The next one is stored as usual.
  stores.isFull = false;
  await worker.tell(B);
  assert.deepEqual(await titles(), ["B", "A"]);
});

test("several tabs can open articles at the same time", async (t) => {
  const { worker } = await start(t);
  await Promise.all([worker.tell(A), worker.tell(B), worker.tell(C)]);
  assert.deepEqual(await titles(), ["C", "B", "A"]);
});

test("an article that has moved opens without a connection as well", async (t) => {
  const { site, worker } = await start(t);
  site.change = asRedirected;
  await worker.tell(A);
  site.isOnline = false;
  assert.equal(await worker.open("/posts/a/"), site.files["/posts/a/"]);
});

test("a new version of the worker starts at once, and removes what older ones have stored", async (t) => {
  const stores = openStores(t, `offline-0 ${WORKER}`, STORE, ...OTHER_STORES);
  const worker = await startWorker(t);
  await worker.install();
  await worker.activate();
  assert.deepEqual(worker.calls, ["skipWaiting", "enable"]);
  assert.deepEqual(stores.names(), [STORE, ...OTHER_STORES]);
});

test("the worker of a site that no longer wants this removes the store, and itself", async (t) => {
  const stores = openStores(t, `offline-0 ${WORKER}`, STORE, ...OTHER_STORES);
  const worker = await startWorker(t, "service-worker-removal.ts");
  await worker.install();
  await worker.activate();
  assert.deepEqual(worker.calls, ["skipWaiting", "unregister"]);
  assert.deepEqual(stores.names(), OTHER_STORES);
  assert.equal(worker.open("/posts/a/"), undefined);
});
