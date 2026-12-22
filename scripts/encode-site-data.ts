// Packs the data files of a built site. Give it the directory that Hugo wrote:
//
//   node scripts/encode-site-data.ts public
//
// A site has an index.json for each language. Beside each one this writes
//
//   search-index.capnp.gz  the pages, without their text
//   search-text.capnp.gz   the text, which is most of the size
//
// so that a script can list the pages without downloading all of their text. A catalog of
// packages can have a list of repositories, which is packed when it is named as well:
//
//   node scripts/encode-site-data.ts public data/write-access.json
//
// Pages ask for the packed files when [params] has dataFormat = "capnp".

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, parse } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gzipSync } from "node:zlib";
import { pagesFromJson } from "../assets/js/lib/search-page.ts";
import { decodePageList, decodePageText, decodeWriteAccess } from "../assets/js/lib/site-data.ts";
import { organizationsFromJson } from "../assets/js/lib/write-access.ts";
import { encodePageList, encodePageText, encodeWriteAccess } from "./lib/site-data.ts";

const USAGE = "Usage: node encode-site-data.ts <the directory that Hugo wrote> [<list of repositories in it>...]";
const site = process.argv[2] || fail(USAGE);

/** The revision of the index in each folder. */
const packed = new Map<string, string>();
for (const folder of searchIndexesOf(site)) pack(folder);
if (!packed.size) fail(`Found no search index in ${site}`);
for (const list of process.argv.slice(3)) packWriteAccess(join(site, list));

/** An index.json at the root of the site or of a language. */
function searchIndexesOf(root: string): string[] {
  const folders = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  return [root, ...folders.map((folder) => join(root, folder.name))].filter((folder) =>
    existsSync(join(folder, "index.json")),
  );
}

function pack(folder: string): void {
  const source = join(folder, "index.json");
  const json = readFileSync(source);
  const rows: unknown = JSON.parse(json.toString());
  if (!isSearchIndex(rows)) {
    console.log(`${source} is not a search index, so it was left alone`);
    return;
  }
  const pages = pagesFromJson(rows);
  const revision = createHash("sha256").update(json).digest("hex").slice(0, 16);
  // A page can publish a copy of the site's index, which no script reads. The index of a
  // language without pages is equal as well, but every language needs its files.
  if (pages.length && packed.get(site) === revision) {
    console.log(`${source} is a copy of ${join(site, "index.json")}, so it was left alone`);
    return;
  }
  packed.set(folder, revision);
  const list = { revision, pages: pages.map((page) => ({ ...page, contents: "" })) };
  const text = { revision, bodies: pages.map((page) => page.contents) };
  save(join(folder, "search-index.capnp.gz"), list, encodePageList, decodePageList);
  save(join(folder, "search-text.capnp.gz"), text, encodePageText, decodePageText);
}

function isSearchIndex(rows: unknown): boolean {
  return Array.isArray(rows) && rows.every((row) => typeof row?.link === "string");
}

function packWriteAccess(source: string): void {
  const { dir, name, ext } = parse(source);
  if (ext !== ".json") fail(`${source} is not a JSON file`);
  const organizations = organizationsFromJson(JSON.parse(readFileSync(source, "utf8")));
  if (!organizations.length) fail(`${source} has no organizations`);
  save(join(dir, `${name}.capnp.gz`), organizations, encodeWriteAccess, decodeWriteAccess);
}

/** Writes a value, after making sure that a browser will read the same value back. */
function save<T>(
  path: string,
  value: T,
  encode: (value: T) => Uint8Array,
  decode: (bytes: Uint8Array) => T,
): void {
  const bytes = encode(value);
  if (!isDeepStrictEqual(decode(bytes), value)) fail(`${path} would not read back as it was written`);
  const compressed = gzipSync(bytes, { level: 9 });
  writeFileSync(path, compressed);
  console.log(`${path}: ${compressed.length} bytes`);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
