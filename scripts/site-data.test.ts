// The packed data files, from the command that writes them to the page that reads them.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { openSearchIndex } from "../assets/js/lib/search-index.ts";
import type { SearchPage } from "../assets/js/lib/search-page.ts";
import { MAX_BYTES, decodePageList, decodePageText, decodeWriteAccess } from "../assets/js/lib/site-data.ts";
import { type Organization, fetchWriteAccess } from "../assets/js/lib/write-access.ts";
import { fetchPackedWriteAccess, openPackedIndex } from "../assets/js/site-data-reader.ts";
import { encodePageList, encodePageText, encodeWriteAccess } from "./lib/site-data.ts";
import { answerFetches, answerImports } from "./test-support/network.ts";
import { openPage } from "./test-support/page.ts";

const PAGES_URL = "https://example.com/search-index.capnp.gz";
const TEXT_URL = "https://example.com/search-text.capnp.gz";

const PAGES: SearchPage[] = [
  {
    title: "Grüße, 世界 🎉",
    link: "/posts/a/",
    section: "posts",
    snippet: "A summary",
    contents: "",
    date: "Dec 21, 2026",
    isoDate: "2026-12-21",
    readingTime: 4,
    tags: ["rust", "c++"],
    categories: ["notes"],
    terms: [
      { kind: "tags", title: "Rust", path: "/tags/rust/" },
      { kind: "series", title: "Bindings", path: "/series/bindings/" },
    ],
  },
  {
    title: "",
    link: "/b/",
    section: "",
    snippet: "",
    contents: "",
    date: "",
    isoDate: "",
    readingTime: 0,
    tags: [],
    categories: [],
    terms: [],
  },
];
const BODIES = ["The text of the first page, with “quotes”.", ""];

const ORGANIZATIONS: Organization[] = [
  {
    name: "lab",
    forge: "github",
    host: "github.com",
    url: "https://github.com/lab",
    count: 5,
    privateCount: 3,
    repositories: [
      { name: "arrays", access: "admin", url: "https://github.com/lab/arrays" },
      { name: "plots", access: "write", url: "https://github.com/lab/charts/plots" },
    ],
  },
  {
    name: "lab/tools",
    forge: "gitlab",
    host: "gitlab.com",
    url: "https://gitlab.com/lab/tools",
    count: 1,
    privateCount: 0,
    repositories: [{ name: "linter", access: "maintain", url: "https://gitlab.com/lab/tools/linter" }],
  },
  { name: "tools", forge: "own", host: "", url: "", count: 1, privateCount: 1, repositories: [] },
];

const list = (revision = "1") => encodePageList({ revision, pages: PAGES });
const text = (revision = "1") => encodePageText({ revision, bodies: BODIES });
const reply = (bytes: Uint8Array) => new Response(new Uint8Array(gzipSync(bytes)));

test("pages and their text read back as they were written", () => {
  assert.deepEqual(decodePageList(list()), { revision: "1", pages: PAGES });
  assert.deepEqual(decodePageText(text()), { revision: "1", bodies: BODIES });
  const nothing = { revision: "", pages: [] };
  assert.deepEqual(decodePageList(encodePageList(nothing)), nothing);
});

test("repositories read back as they were written, and only unusual addresses are in the file", () => {
  const bytes = encodeWriteAccess(ORGANIZATIONS);
  assert.deepEqual(decodeWriteAccess(bytes), ORGANIZATIONS);
  assert.deepEqual(Buffer.from(bytes).toString().match(/https:[^\0]+/g), ["https://github.com/lab/charts/plots"]);
  assert.deepEqual(decodeWriteAccess(encodeWriteAccess([])), []);
});

test("a file reads the same wherever it is in memory", () => {
  const bytes = list();
  const memory = new Uint8Array(bytes.length + 3);
  memory.set(bytes, 3);
  assert.deepEqual(decodePageList(memory.subarray(3)).pages, PAGES);
});

test("a file that is cut short or has extra bytes is refused", () => {
  const bytes = text();
  for (const length of [0, 4, 8, 12, 16, bytes.length - 8, bytes.length - 1]) {
    assert.throws(() => decodePageText(bytes.subarray(0, length)), `Accepted ${length} of ${bytes.length} bytes`);
  }
  for (const extra of [1, 8]) {
    const longer = new Uint8Array(bytes.length + extra);
    longer.set(bytes);
    assert.throws(() => decodePageText(longer), /extra bytes/);
  }
});

test("a file of a newer version is refused", () => {
  const bytes = list();
  bytes[16] = 2; // The version, after the header and the pointer to the root.
  assert.throws(() => decodePageList(bytes), /Unknown format version 2/);
});

test("a small file cannot unfold into a large one", () => {
  const bytes = encodePageText({ revision: "1", bodies: ["a".repeat(8000), ...Array<string>(500).fill("")] });
  const words = new DataView(bytes.buffer, bytes.byteOffset + 8); // After the header.
  const pointer = 3 * 8; // To the list, after the root, the version and the revision.
  const first = pointer + 8 + (words.getInt32(pointer, true) >> 2) * 8;
  const [offset, size] = [words.getUint32(first, true), words.getUint32(first + 4, true)];
  for (let at = 1; at <= 500; at += 1) {
    // Every text is the first one. The distance is counted in words, above two bits of type.
    words.setUint32(first + at * 8, offset - at * 4, true);
    words.setUint32(first + at * 8 + 4, size, true);
  }
  assert.throws(() => decodePageText(bytes), /traversal limit/);
});

test("the list of pages needs one download, and the text a second one", async (t) => {
  const requests = answerFetches(t, ({ href }) => reply(href === PAGES_URL ? list() : text()));
  const index = openPackedIndex(PAGES_URL, TEXT_URL);
  assert.deepEqual(await index.pages(), PAGES);
  assert.deepEqual(requests.map(({ url }) => url), [PAGES_URL]);

  const pages = await index.pagesWithText();
  assert.deepEqual(pages.map(({ link, contents }) => [link, contents]), [["/posts/a/", BODIES[0]], ["/b/", ""]]);
  await Promise.all([index.pages(), index.pagesWithText()]);
  assert.deepEqual(requests.map(({ url }) => url), [PAGES_URL, TEXT_URL]);
});

test("files that the server or the browser has unpacked already are read as well", async (t) => {
  answerFetches(t, ({ href }) => new Response(new Uint8Array(href === PAGES_URL ? list() : text())));
  assert.equal((await openPackedIndex(PAGES_URL, TEXT_URL).pagesWithText())[0]?.contents, BODIES[0]);
});

test("after a deploy between the two downloads both are fetched again, past the cache", async (t) => {
  const requests = answerFetches(t, ({ href }, { cache }) => {
    if (href === TEXT_URL) return reply(text("2"));
    return reply(list(cache === "reload" ? "2" : "1"));
  });
  assert.equal((await openPackedIndex(PAGES_URL, TEXT_URL).pagesWithText()).length, 2);
  assert.deepEqual(requests.map(({ init }) => init.cache), ["default", "default", "reload", "reload"]);
});

test("two files that do not belong together are refused", async (t) => {
  answerFetches(t, ({ href }) => reply(href === PAGES_URL ? list("1") : text("2")));
  await assert.rejects(openPackedIndex(PAGES_URL, TEXT_URL).pagesWithText(), /do not belong together/);
});

test("a download that failed can be tried again, past the cache", async (t) => {
  openPage(t, "");
  const files = [reply(list()), reply(text()), Response.json([])];
  const requests = answerFetches(t, () => {
    const isFirstTry = requests.length % 2 === 1;
    return isFirstTry ? new Response(null, { status: 503 }) : (files.shift() ?? assert.fail("One request too many"));
  });
  const packed = openPackedIndex(PAGES_URL, TEXT_URL);
  for (const load of [packed.pages, packed.pagesWithText, openSearchIndex({ index: "/index.json" }).pages]) {
    await assert.rejects(load(), /HTTP 503/);
    assert.ok(await load());
  }
  const twice = ["default", "reload"];
  assert.deepEqual(requests.map(({ init }) => init.cache), [...twice, ...twice, ...twice]);
});

test("a download stops at the size limit, and so does unpacking it", async (t) => {
  let isCancelled = false;
  const megabyte = new Uint8Array(1024 * 1024);
  const endless = new ReadableStream({
    pull: (controller) => controller.enqueue(megabyte),
    cancel: () => {
      isCancelled = true;
    },
  });
  const answers = [new Response(endless), reply(new Uint8Array(MAX_BYTES + 1))];
  answerFetches(t, () => answers.shift() ?? assert.fail("One request too many"));
  const index = openPackedIndex(PAGES_URL, TEXT_URL);
  await assert.rejects(index.pages(), /too large/);
  assert.ok(isCancelled);
  await assert.rejects(index.pages(), /too large/);
});

test("a page reads index.json when the site has no packed files", async (t) => {
  openPage(t, "");
  const requests = answerFetches(t, () => Response.json([{ title: "A", link: "/a/", contents: "Text" }]));
  const index = openSearchIndex({ index: "/index.json" });
  assert.equal((await index.pages())[0]?.title, "A");
  assert.equal((await index.pagesWithText())[0]?.contents, "Text");
  assert.deepEqual(requests.map(({ url }) => url), ["https://example.com/index.json"]);
  await assert.rejects(openSearchIndex({}).pages(), /Not an address on this site/);
});

const PACKED = {
  index: "/index.json",
  indexReader: "/js/reader.js",
  indexPages: "/search-index.capnp.gz",
  indexText: "/search-text.capnp.gz",
  writeAccessSrc: "/data/write-access.json",
  writeAccessReader: "/js/reader.js",
  writeAccessPacked: "/data/write-access.capnp.gz",
};

test("a browser that cannot unpack the files reads the JSON", async (t) => {
  openPage(t, "");
  const { DecompressionStream } = globalThis;
  t.after(() => Object.assign(globalThis, { DecompressionStream }));
  Object.assign(globalThis, { DecompressionStream: undefined });
  const imports = answerImports(() => ({ fetchPackedWriteAccess, openPackedIndex }));
  const requests = answerFetches(t, ({ pathname }) =>
    Response.json(pathname === "/index.json" ? [{ title: "A", link: "/a/" }] : { orgs: [{ org: "lab" }] }),
  );
  assert.equal((await openSearchIndex(PACKED).pages())[0]?.title, "A");
  assert.equal((await fetchWriteAccess(PACKED, 0))[0]?.name, "lab");
  const files = ["https://example.com/index.json", "https://example.com/data/write-access.json"];
  assert.deepEqual(requests.map(({ url }) => url), files);
  assert.deepEqual(imports, []);
});

test("a page imports the reader for packed files, and does not fall back when they are damaged", async (t) => {
  openPage(t, "");
  const imports = answerImports(() => ({ openPackedIndex }));
  const requests = answerFetches(t, ({ href }) => reply(href === PAGES_URL ? list() : text().subarray(8)));
  const index = openSearchIndex(PACKED);
  assert.deepEqual(await index.pages(), PAGES);
  await assert.rejects(index.pagesWithText());
  assert.deepEqual(imports, ["https://example.com/js/reader.js"]);
  assert.deepEqual(requests.map(({ url }) => url), [PAGES_URL, TEXT_URL]);

  const elsewhere = openSearchIndex({ ...PACKED, indexReader: "https://evil.example/reader.js" });
  await assert.rejects(elsewhere.pages(), /Not an address on this site/);
  assert.equal(imports.length, 1);
});

test("a page reads the packed list of repositories, and does not fall back when it is damaged", async (t) => {
  openPage(t, "");
  const imports = answerImports(() => ({ fetchPackedWriteAccess }));
  const bytes = encodeWriteAccess(ORGANIZATIONS);
  const answers = [reply(bytes), reply(bytes.subarray(8))];
  const requests = answerFetches(t, () => answers.shift() ?? assert.fail("One request too many"));
  assert.deepEqual(await fetchWriteAccess(PACKED, 0), ORGANIZATIONS);
  await assert.rejects(fetchWriteAccess(PACKED, 0));
  assert.deepEqual(imports, ["https://example.com/js/reader.js"]);
  assert.deepEqual([...new Set(requests.map(({ url }) => url))], ["https://example.com/data/write-access.capnp.gz"]);
});

/** A built site with these files, removed again when the test ends. */
function siteWith(t: TestContext, files: Record<string, unknown>): string {
  const site = mkdtempSync(join(tmpdir(), "site-"));
  t.after(() => rmSync(site, { recursive: true }));
  for (const [path, value] of Object.entries(files)) {
    mkdirSync(join(site, path, ".."), { recursive: true });
    writeFileSync(join(site, path), JSON.stringify(value));
  }
  return site;
}

const encode = (site: string, ...lists: string[]) =>
  spawnSync(process.execPath, [fileURLToPath(new URL("encode-site-data.ts", import.meta.url)), site, ...lists], {
    encoding: "utf8",
  });

const unpack = (site: string, path: string) => gunzipSync(readFileSync(join(site, path)));

test("the command packs the index of every language and leaves other files alone", (t) => {
  const english = [{ title: "Hello", link: "/a/", contents: "Text" }];
  const site = siteWith(t, {
    "index.json": english,
    "fr/index.json": [{ title: "Bonjour", link: "/fr/a/", contents: "Texte" }],
    "pdf/index.json": { files: [] },
    "search/index.json": english,
  });
  const { status, stderr } = encode(site);
  assert.equal(status, 0, stderr);

  const { revision, pages } = decodePageList(unpack(site, "search-index.capnp.gz"));
  assert.equal(pages[0]?.title, "Hello");
  assert.deepEqual(decodePageText(unpack(site, "search-text.capnp.gz")), { revision, bodies: ["Text"] });
  assert.equal(decodePageList(unpack(site, "fr/search-index.capnp.gz")).pages[0]?.title, "Bonjour");
  assert.deepEqual(readdirSync(join(site, "pdf")), ["index.json"]);
  assert.deepEqual(readdirSync(join(site, "search")), ["index.json"]);
});

test("the command packs every language, even when two of them have the same index", (t) => {
  // Without pages, or on hosts of their own, where Hugo writes no index above them.
  const withoutText = [{ title: "Hello", link: "/a/" }];
  for (const [first, rows] of [["", []], ["en", withoutText]] as const) {
    const site = siteWith(t, { [join(first, "index.json")]: rows, "fr/index.json": rows });
    assert.equal(encode(site).status, 0);
    for (const folder of [first, "fr"]) {
      const files = readdirSync(join(site, folder)).filter((name) => name.endsWith(".capnp.gz"));
      assert.deepEqual(files, ["search-index.capnp.gz", "search-text.capnp.gz"], folder);
    }
  }
});

test("the command fails when a site has no search index", (t) => {
  const { status, stderr } = encode(siteWith(t, { "pdf/index.json": {} }));
  assert.equal(status, 1);
  assert.match(stderr, /Found no search index/);
});

test("the command packs a list of repositories without the names of private ones", (t) => {
  const repos = [{ name: "arrays", access: "admin" }, { name: "secret", private: true }];
  const orgs = [{ org: "lab", count: 2, private_count: 1, repos }];
  const site = siteWith(t, { "index.json": [], "data/write-access.json": { orgs } });
  const { status, stderr } = encode(site, "data/write-access.json");
  assert.equal(status, 0, stderr);

  const bytes = unpack(site, "data/write-access.capnp.gz");
  assert.ok(!bytes.includes("secret"));
  const [lab] = decodeWriteAccess(bytes);
  assert.equal(lab?.privateCount, 1);
  assert.deepEqual(lab?.repositories, [{ name: "arrays", access: "admin", url: "https://github.com/lab/arrays" }]);
});

test("the command fails for a list that it cannot pack", (t) => {
  const site = siteWith(t, {
    "index.json": [],
    "empty.json": { forges: [] },
    "list.txt": { orgs: [{ org: "lab" }] },
    "half.json": { orgs: [{ org: "lab", count: 1.5 }] },
  });
  const reasons = {
    "missing.json": /ENOENT/,
    "empty.json": /has no organizations/,
    "list.txt": /is not a JSON file/,
    "half.json": /would not read back/,
  };
  for (const [list, reason] of Object.entries(reasons)) {
    const { status, stderr } = encode(site, list);
    assert.equal(status, 1, list);
    assert.match(stderr, reason);
  }
});
