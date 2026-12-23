// R for the browser and its packages, from the registries to the files that a page reads.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import { gzipSync } from "node:zlib";
import { type RIndex, unpack } from "../assets/js/lib/r-files.ts";
import { readOptions, run } from "./fetch-webr.ts";
import { pack, packagesIn, withNeeds } from "./lib/r-packages.ts";
import { filesInTar } from "./lib/tar.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { answerFetches } from "./test-support/network.ts";
import { tarEntry, tarOf } from "./test-support/tar.ts";

const INDEX = `Package: plot
Version: 1.0-2
Depends: R (>= 4.0), methods
Imports: colour (>= 2.0),
        grid, cloud,tables
License: GPL-3
Built: R 4.6.0; ; 2026-05-28 08:24:18 UTC; unix

Package: colour
Version: 2.1
License: MIT + file LICENSE

Package: tables
Version: 0.9
Imports: colour
License: GPL-2

Package: cloud
Version: 3.0
Imports: secrets
License: MIT
`;

const WEBR = gzipSync(
  tarOf(
    tarEntry("package/dist/webr.js", "module"),
    tarEntry("package/dist/webr-worker.js", "worker"),
    tarEntry("package/dist/R.js", "loader"),
    tarEntry("package/dist/R.wasm", "R"),
    tarEntry("package/dist/libRblas.so", "algebra"),
    tarEntry("package/dist/vfs/usr/lib/R/library/translations/DESCRIPTION", "Package: translations\nVersion: 4.6.0\n"),
    tarEntry("package/dist/vfs/../../out", "outside"),
    tarEntry("package/dist/webr.mjs", "for Node"),
    tarEntry("package/LICENSE.md", "licences"),
  ),
);
const INTEGRITY = `sha512-${createHash("sha512").update(WEBR).digest("base64")}`;

/** The archive of a package in the repository. */
function archiveOf(name: string, code = "code"): Buffer {
  return tarOf(
    tarEntry(`${name}/`, "", "5"),
    tarEntry(`${name}/DESCRIPTION`, `Package: ${name}\n`),
    tarEntry(`${name}/R/${name}.rdb`, code),
    tarEntry(`${name}/help/${name}.rdb`, "manual"),
    tarEntry(`${name}/NEWS.md`, "news"),
    tarEntry(".vfs-index.json", "{}"),
  );
}

/** Answers for the registries and for the site. Without `code` a package is not there. */
function serve(t: TestContext, code: Partial<Record<"repository" | "site", string>>, index = INDEX) {
  return answerFetches(t, ({ host, pathname }) => {
    if (pathname === "/webr/latest") return Response.json({ version: "0.6.1", dist: { integrity: INTEGRITY } });
    if (pathname === "/webr/-/webr-0.6.1.tgz") return new Response(WEBR);
    if (pathname.endsWith("/contrib/4.6/PACKAGES")) return new Response(index);
    const name = /([a-z]+)[_-][^/]+$/.exec(pathname)?.[1] ?? assert.fail(pathname);
    const found = host === "site.example" ? code.site : code.repository;
    if (found === undefined) return new Response("", { status: 404 });
    const archive = archiveOf(name, found);
    return new Response(gzipSync(host === "site.example" ? pack(name, archive) : archive));
  });
}

/** A site with a lock file. `fetch` runs the command in it, and returns its exit code and what it says. */
function site(t: TestContext, lock: string) {
  const folder = folderWith(t, { "webr.lock.json": lock });
  const said: string[] = [];
  for (const level of ["log", "error"] as const) t.mock.method(console, level, (text: string) => said.push(text));
  const target = join(folder, "webr");
  return {
    lock: () => readFileSync(join(folder, "webr.lock.json"), "utf8"),
    read: (name: string) => readFileSync(join(target, name)),
    index: (): RIndex => JSON.parse(readFileSync(join(target, "index.json"), "utf8")),
    files: () => readdirSync(target, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length,
    packages: () => readdirSync(join(target, "packages")).sort(),
    addPackageFile: (name: string) => writeFileSync(join(target, "packages", name), ""),
    fetch: async (...options: string[]) => {
      said.length = 0;
      const status = await run([target, "--lock", join(folder, "webr.lock.json"), ...options]);
      return { status, said: said.join("\n") };
    },
  };
}

test("the options name the folder, the lock file and the site", () => {
  const defaults = { folder: resolve("static/webr"), lockFile: resolve("webr.lock.json") };
  assert.deepEqual(readOptions([]), { ...defaults, update: false, mirror: undefined });
  assert.deepEqual(readOptions("out --lock my.json --update --mirror https://site.example/webr".split(" ")), {
    folder: resolve("out"),
    lockFile: resolve("my.json"),
    update: true,
    mirror: "https://site.example/webr/",
  });
  assert.throws(() => readOptions(["a", "b"]), /Unexpected positional argument: b/);
  assert.throws(() => readOptions(["--mirror", "site"]), /Invalid URL/);
  assert.match(runScript("fetch-webr.ts", "--help").stdout, /^Usage: node scripts\/fetch-webr\.ts \[folder\]/);
});

test("a tar archive gives its files, with long paths in each of the three forms", () => {
  const long = `${"long/".repeat(30)}name`;
  const record = `path=${long}\n`;
  const archive = tarOf(
    tarEntry("folder/", "", "5"),
    tarEntry("folder/a", "first"),
    tarEntry("ustar/b", "", "0", "in/a/prefix"),
    tarEntry("PaxHeader", `20 mtime=1700000000\n${record.length + 4} ${record}`, "x"),
    tarEntry("cut", "pax"),
    tarEntry("././@LongLink", `${long}\0`, "L"),
    tarEntry("cut", "gnu"),
    tarEntry("link", "", "2"),
    tarEntry("last", "x".repeat(512)),
  );
  const files = filesInTar(archive).map(({ path, data }) => [path, String(data)]);
  assert.deepEqual(files, [
    ["folder/a", "first"],
    ["in/a/prefix/ustar/b", ""],
    [long, "pax"],
    [long, "gnu"],
    ["last", "x".repeat(512)],
  ]);
  assert.throws(() => filesInTar(archive.subarray(0, -1100)), /damaged/);
});

test("packages come with what they need, except for what the site does without", () => {
  const packages = packagesIn(INDEX);
  assert.deepEqual(packages.get("plot"), {
    version: "1.0-2",
    license: "GPL-3",
    needs: ["cloud", "colour", "tables"],
  });
  const names = (...wanted: string[]) => Object.keys(withNeeds(wanted, packages, ["cloud"]));
  assert.deepEqual(names("plot"), ["colour", "plot", "tables"]);
  assert.deepEqual(names("tables", "colour"), ["colour", "tables"]);
  assert.deepEqual(withNeeds(["plot"], packages, ["cloud"]).plot?.needs, ["colour", "tables"]);
  assert.throws(() => withNeeds(["plot"], packages, []), /does not have secrets, which cloud needs$/);
  assert.throws(() => withNeeds(["plto"], packages, []), /does not have plto$/);
});

test("the page unpacks the files that R needs from a package", async () => {
  const packed = new Blob([gzipSync(pack("plot", archiveOf("plot", "é")))]);
  const { blob, metadata } = await unpack(packed);
  const files = metadata.files.map(({ filename, start, end }) => [filename, Buffer.from(blob.slice(start, end))]);
  assert.deepEqual(files.map(([name, data]) => [name, String(data)]), [
    ["/DESCRIPTION", "Package: plot\n"],
    ["/R/plot.rdb", "é"],
  ]);
});

test("--update writes the lock file, and a second site gets the same files from it", async (t) => {
  const first = site(t, '{ "wanted": ["plot"], "without": ["cloud"] }');
  const requests = serve(t, { repository: "code" });
  const { status, said } = await first.fetch("--update");
  assert.equal(status, 0, said);
  assert.match(said, /^webR 0\.6\.1 and 3 packages, 0\.0 MB: \/.*\/webr$/);

  const lock = JSON.parse(first.lock());
  assert.deepEqual(lock.wanted, ["plot"]);
  assert.deepEqual(lock.without, ["cloud"]);
  assert.deepEqual(lock.webr, { version: "0.6.1", integrity: INTEGRITY });
  assert.deepEqual(Object.keys(lock.packages), ["colour", "plot", "tables"]);
  const { sha256, ...plot } = lock.packages.plot;
  assert.deepEqual(plot, { version: "1.0-2", license: "GPL-3", needs: ["colour", "tables"] });

  const { r, packages } = first.index();
  assert.equal(r.folder, "r/0.6.1");
  assert.deepEqual(
    r.files.map(({ file, length }) => [file, length]),
    [
      ["r/0.6.1/webr.js", 6],
      ["r/0.6.1/webr-worker.js", 6],
      ["r/0.6.1/R.js", 6],
      ["r/0.6.1/R.wasm", 1],
      ["r/0.6.1/libRblas.so", 7],
    ],
  );
  assert.equal(String(first.read(`${r.folder}/R.wasm`)), "R");
  const file = `packages/plot-1.0-2-${sha256.slice(0, 8)}.gz`;
  assert.deepEqual(packages.plot, { file, size: first.read(file).length, needs: ["colour", "tables"] });
  // Seven files of R, three packages, the index and the sources.
  assert.equal(first.files(), 12);
  assert.match(String(first.read("SOURCES.txt")), /webr\/tree\/v0\.6\.1\n\ncolour 2\.1, MIT \+ file LICENSE\n  https:/);

  const second = site(t, first.lock());
  requests.length = 0;
  assert.equal((await second.fetch()).status, 0);
  assert.equal(second.lock(), first.lock());
  assert.deepEqual(second.index(), first.index());
  assert.equal(requests.length, 4);
  assert.ok(!requests.some(({ url }) => /latest|PACKAGES/.test(url)));

  // Nothing is missing now.
  assert.equal((await second.fetch()).status, 0);
  assert.equal(requests.length, 4);
});

test("a build that is not the one in the lock file is refused, unless the site still has the right one", async (t) => {
  const first = site(t, '{ "wanted": ["colour"] }');
  serve(t, { repository: "code" });
  await first.fetch("--update");

  const second = site(t, first.lock());
  serve(t, { repository: "built again" });
  const refusal = await second.fetch();
  assert.equal(refusal.status, 1);
  assert.match(refusal.said, /^Failed to fetch R: colour 2\.1 is not the build in the lock file\. Run/);

  const requests = serve(t, { repository: "built again", site: "code" });
  assert.equal((await second.fetch("--mirror", "https://site.example/webr")).status, 0);
  assert.deepEqual(
    requests.map(({ url }) => url),
    [`https://site.example/webr/${first.index().packages.colour?.file}`],
  );
  assert.deepEqual(second.index(), first.index());
});

test("a site that does not have a package, or has another build, is no obstacle", async (t) => {
  const first = site(t, '{ "wanted": ["colour"] }');
  serve(t, { repository: "code" });
  await first.fetch("--update");
  for (const online of [undefined, "old"]) {
    const other = site(t, first.lock());
    const requests = serve(t, { repository: "code", site: online });
    assert.equal((await other.fetch("--mirror", "https://site.example/webr/")).status, 0);
    assert.equal(requests.length, 3);
  }
});

test("versions that are not used any more are removed, and other files stay", async (t) => {
  const project = site(t, '{ "wanted": ["colour"] }');
  serve(t, { repository: "code" });
  await project.fetch("--update");
  const [old = ""] = project.packages();
  assert.match(old, /^colour-2\.1-[\da-f]{8}\.gz$/);
  project.addPackageFile("notes.gz");

  serve(t, { repository: "new code" }, INDEX.replace("Version: 2.1", "Version: 2.2"));
  await project.fetch("--update");
  const [now = "", ...others] = project.packages();
  assert.match(now, /^colour-2\.2-[\da-f]{8}\.gz$/);
  assert.deepEqual(others, ["notes.gz"]);
});

test("the command says what is wrong", async (t) => {
  const empty = site(t, '{ "wanted": [] }');
  assert.match((await empty.fetch()).said, /names no versions yet\. Run this with --update once\.$/);

  const requests = answerFetches(t, () => new Response("", { status: 503 }));
  const answer = await empty.fetch("--update");
  assert.equal(answer.status, 1);
  assert.equal(answer.said, "Failed to fetch R: https://registry.npmjs.org/webr/latest did not come: HTTP 503");
  assert.equal(requests.length, 3);

  const other = site(t, JSON.stringify({ webr: { version: "0.6.1", integrity: "sha512-other" }, packages: {} }));
  serve(t, {});
  assert.match((await other.fetch()).said, /webR 0\.6\.1 is not the build in the lock file$/);
});
