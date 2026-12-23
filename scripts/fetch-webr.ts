#!/usr/bin/env node
// Fetches R for the browser, and the packages that the code in the articles of a site uses. With them
// readers can run that code, and their browser asks nobody but the site.

import { createHash } from "node:crypto";
import { existsSync, globSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import type { RIndex } from "../assets/js/lib/r-files.ts";
import { isCommand, messageOf, runCommand } from "./lib/command.ts";
import { replaceFile } from "./lib/files.ts";
import { type RPackage, pack, packagesIn, withNeeds } from "./lib/r-packages.ts";
import { filesInTar } from "./lib/tar.ts";

const USAGE = `Usage: node scripts/fetch-webr.ts [folder] [options]

Fetch R for the browser (webR) and the packages that your articles use, so that
readers can run the code in them. A lock file names the version and the checksum
of each, and nothing else is taken.

Options:
  --lock <file>   The lock file (default: webr.lock.json)
  --update        Put the newest versions into the lock file, and fetch those
  --mirror <url>  The same folder where the site is online. It is asked for packages
                  first, because the repository can build a version again.
  -h, --help      Show this help message

The folder is static/webr unless you name another one. Leave it out of Git.

To start, write the names of your packages into the lock file, such as
{"wanted": ["dplyr", "ggplot2"]}, and run this with --update. The packages that
those need come along. When your code does without some of them, name them in a
second list, "without", and readers download less.`;

const NPM = "https://registry.npmjs.org/webr";
const REPOSITORY = "https://repo.r-wasm.org/bin/emscripten/contrib";
const TIMEOUT_MS = 300_000;
const ATTEMPTS = 3;
const AT_ONCE = 8;

/** The files of webR that a page uses. The others are for Node, such as webr.mjs, or are types. */
const R_FILE = /^package\/(?:dist\/)?(LICENSE\.md|webr\.js|webr-worker\.js|R\.js|R\.wasm|\w+\.so|vfs\/[\w./-]+)$/;
/** The ones that a page loads before R can answer. */
const R_AT_START = ["webr.js", "webr-worker.js", "R.js", "R.wasm", "libRblas.so"];
/** This one says which version of R it is for. */
const R_VERSION = "vfs/usr/lib/R/library/translations/DESCRIPTION";

interface CommandOptions {
  folder: string;
  lockFile: string;
  update: boolean;
  mirror: string | undefined;
}

interface LockedPackage extends RPackage {
  /** The checksum of what `pack` makes of it. */
  sha256: string;
}

interface Lock {
  /** The packages that the articles use. */
  wanted: string[];
  /** Packages that others ask for, and that the articles do without. */
  without: string[];
  webr: { version: string; integrity: string };
  packages: Record<string, LockedPackage>;
}

export function readOptions(argv: string[]): CommandOptions | undefined {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      lock: { type: "string", default: "webr.lock.json" },
      update: { type: "boolean", default: false },
      mirror: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;
  const [folder = "static/webr", extra] = positionals;
  if (extra !== undefined) throw new Error(`Unexpected positional argument: ${extra}`);
  return {
    folder: resolve(folder),
    lockFile: resolve(values.lock),
    update: values.update,
    mirror: values.mirror && new URL(values.mirror).href.replace(/\/*$/, "/"),
  };
}

async function fetchAll({ folder, lockFile, update, mirror }: CommandOptions): Promise<number> {
  try {
    const known: Partial<Lock> = JSON.parse(readFileSync(lockFile, "utf8"));
    const lock = update ? await newestVersions(known, folder) : await lockedVersions(known, folder, mirror);
    if (update) replaceFile(lockFile, `${JSON.stringify(lock, null, 2)}\n`);
    const index = describe(lock, folder);
    removeOthers(folder, index);
    const packages = Object.values(index.packages);
    const megabytes = [...index.r.files, ...packages].reduce((sum, { size }) => sum + size, 0) / 1e6;
    const count = `${packages.length} ${packages.length === 1 ? "package" : "packages"}`;
    console.log(`webR ${lock.webr.version} and ${count}, ${megabytes.toFixed(1)} MB: ${folder}`);
    return 0;
  } catch (error) {
    console.error(`Failed to fetch R: ${messageOf(error)}`);
    return 1;
  }
}

/** Fetches the newest version of everything, and returns the lock file for it. */
async function newestVersions({ wanted = [], without = [] }: Partial<Lock>, folder: string): Promise<Lock> {
  const newest = JSON.parse(String(await download(`${NPM}/latest`)));
  const webr = { version: String(newest.version), integrity: String(newest.dist.integrity) };
  const repository = await fetchR(webr, folder);
  const index = packagesIn(String(await download(`${repository}/PACKAGES`)));
  const packages = await forEachPackage(withNeeds(wanted, index, without), async (name, entry) => {
    const packed = await fromRepository(repository, name, entry.version);
    const locked = { ...entry, sha256: checksum(packed) };
    save(folder, fileOf(name, locked), packed);
    return locked;
  });
  return { wanted, without, webr, packages };
}

/** Fetches what the lock file names and the folder does not have yet. */
async function lockedVersions(lock: Partial<Lock>, folder: string, mirror: string | undefined): Promise<Lock> {
  const { wanted = [], without = [], webr, packages } = lock;
  if (!webr || !packages) throw new Error("The lock file names no versions yet. Run this with --update once.");
  const repository = await fetchR(webr, folder);
  await forEachPackage(packages, async (name, entry) => {
    const file = fileOf(name, entry);
    if (existsSync(join(folder, file))) return;
    const online = mirror && (await fromMirror(mirror + file, entry.sha256));
    const packed = online || (await fromRepository(repository, name, entry.version));
    if (checksum(packed) !== entry.sha256) {
      throw new Error(`${name} ${entry.version} is not the build in the lock file. Run this with --update.`);
    }
    save(folder, file, packed);
  });
  return { wanted, without, webr, packages };
}

/** Fetches R itself, unless the folder has it. Returns the repository with the packages for its version. */
async function fetchR({ version, integrity }: Lock["webr"], folder: string): Promise<string> {
  const target = join(folder, "r", version);
  if (!existsSync(target)) {
    const archive = await download(`${NPM}/-/webr-${version}.tgz`);
    const found = `sha512-${createHash("sha512").update(archive).digest("base64")}`;
    if (found !== integrity) throw new Error(`webR ${version} is not the build in the lock file`);
    const draft = `${target}.part`;
    rmSync(draft, { recursive: true, force: true });
    for (const { path, data } of filesInTar(gunzipSync(archive))) {
      const name = R_FILE.exec(path)?.[1];
      if (!name || name.includes("..")) continue;
      mkdirSync(dirname(join(draft, name)), { recursive: true });
      writeFileSync(join(draft, name), data);
    }
    renameSync(draft, target);
  }
  const release = /^Version: (\d+\.\d+)/m.exec(readFileSync(join(target, R_VERSION), "utf8"))?.[1];
  if (!release) throw new Error(`webR ${version} does not say which version of R it has`);
  return `${REPOSITORY}/${release}`;
}

async function fromRepository(repository: string, name: string, version: string): Promise<Buffer> {
  return pack(name, gunzipSync(await download(`${repository}/${name}_${version}.tgz`)));
}

/** A package from the site itself, which does not have those that are new in the lock file. */
async function fromMirror(url: string, sha256: string): Promise<Buffer | undefined> {
  try {
    const packed = gunzipSync(await download(url));
    return checksum(packed) === sha256 ? packed : undefined;
  } catch {
    return undefined;
  }
}

/** Downloads a file. It asks again when the server does not answer, or says that it cannot. */
async function download(url: string): Promise<Buffer> {
  let problem: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      problem = new Error(`HTTP ${response.status}`);
      if (response.status < 500) break;
    } catch (error) {
      problem = error;
    }
  }
  throw new Error(`${url} did not come: ${messageOf(problem)}`, { cause: problem });
}

/** Does the work for each package, for a few of them at a time. The results stay in their order. */
async function forEachPackage<T, Result>(
  packages: Record<string, T>,
  work: (name: string, entry: T) => Promise<Result>,
): Promise<Record<string, Result>> {
  const results: [string, Result][] = [];
  const left = Object.entries(packages).entries();
  const workThrough = async (): Promise<void> => {
    for (const [place, [name, entry]] of left) results[place] = [name, await work(name, entry)];
  };
  await Promise.all(Array.from({ length: AT_ONCE }, workThrough));
  return Object.fromEntries(results);
}

/** The name changes with the content, so a browser can keep the file for good. */
function fileOf(name: string, { version, sha256 }: LockedPackage): string {
  return `packages/${name}-${version}-${sha256.slice(0, 8)}.gz`;
}

function checksum(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function save(folder: string, file: string, packed: Buffer): void {
  mkdirSync(join(folder, "packages"), { recursive: true });
  replaceFile(join(folder, file), gzipSync(packed, { level: 9 }));
}

/** Writes the index for the page, and where the sources are, because the licences ask for that. */
function describe({ webr, packages }: Lock, folder: string): RIndex {
  const r = `r/${webr.version}`;
  const atStart = R_AT_START.map((name) => {
    const content = readFileSync(join(folder, r, name));
    return { file: `${r}/${name}`, size: gzipSync(content).length, length: content.length };
  });
  const files = Object.entries(packages).map(([name, entry]) => {
    const file = fileOf(name, entry);
    return [name, { file, size: statSync(join(folder, file)).size, needs: entry.needs }] as const;
  });
  const index: RIndex = {
    r: { folder: r, files: atStart },
    packages: Object.fromEntries(files),
  };
  replaceFile(join(folder, "index.json"), JSON.stringify(index));

  const sources = Object.entries(packages).map(
    ([name, { version, license }]) =>
      `\n${name} ${version}, ${license}\n  https://cran.r-project.org/package=${name}&version=${version}\n`,
  );
  replaceFile(
    join(folder, "SOURCES.txt"),
    `R and its packages are free software. This is where the source of each of them is.

webR ${webr.version} with R, licences in ${r}/LICENSE.md
  https://github.com/r-wasm/webr/tree/v${webr.version}
${sources.join("")}`,
  );
  return index;
}

/** Removes the versions that the site does not use any more. */
function removeOthers(folder: string, { r, packages }: RIndex): void {
  const used = new Set([r.folder, ...Object.values(packages).map(({ file }) => file)].map((path) => join(path)));
  for (const path of globSync(["r/[0-9]*", "packages/*-????????.gz"], { cwd: folder })) {
    if (!used.has(path)) rmSync(join(folder, path), { recursive: true });
  }
}

export function run(argv = process.argv.slice(2)): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv), fetchAll);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
