// The packages of R, as a repository names them and as a page gets them.

import type { PackedFile } from "../../assets/js/lib/r-files.ts";
import { filesInTar } from "./tar.ts";

export interface RPackage {
  version: string;
  license: string;
  /** The packages that R loads together with this one. */
  needs: string[];
}

/** These come with R itself. */
const IN_R = new Set(
  "R base compiler datasets graphics grDevices grid methods parallel splines stats stats4 tcltk tools utils".split(" "),
);

/** What code does without: manuals, examples, tests and the sources for other packages. */
const NOT_FOR_CODE = /^(?:(?:help|html|doc|demo|examples|tests|tinytest|include|po)\/|NEWS)/;

/** The packages in the index of a repository. */
export function packagesIn(index: string): Map<string, RPackage> {
  const packages = new Map<string, RPackage>();
  for (const record of index.split(/\n{2,}/)) {
    // A line that starts with a space goes on with the field before it.
    const lines = record.replace(/\n\s+/g, " ").split("\n");
    const fields = new Map(lines.map((line) => [line.split(":", 1)[0], line.replace(/^[^:]*:\s*/, "")]));
    const name = fields.get("Package") ?? "";
    const version = fields.get("Version") ?? "";
    // Both become a part of an address and of a file name.
    if (!/^[\w.]+ \d[\d.-]*$/.test(`${name} ${version}`)) continue;
    const named = `${fields.get("Depends") ?? ""},${fields.get("Imports") ?? ""}`.match(/(?<=^|,)\s*[\w.]+/g) ?? [];
    const needs = new Set(named.map((other) => other.trim()).filter((other) => !IN_R.has(other)));
    packages.set(name, { version, license: fields.get("License") ?? "", needs: [...needs].sort() });
  }
  return packages;
}

/** The packages that were asked for, and everything that they need except what is in `without`. */
export function withNeeds(
  wanted: string[],
  packages: ReadonlyMap<string, RPackage>,
  without: readonly string[],
): Record<string, RPackage> {
  const found = new Map<string, RPackage>();
  const add = (name: string, asker?: string): void => {
    if (found.has(name)) return;
    const entry = packages.get(name);
    if (!entry) throw new Error(`The repository does not have ${name}${asker ? `, which ${asker} needs` : ""}`);
    const needs = entry.needs.filter((other) => !without.includes(other));
    found.set(name, { ...entry, needs });
    for (const other of needs) add(other, name);
  };
  for (const name of wanted) add(name);
  return Object.fromEntries([...found].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Packs what code needs from the archive of a package. `unpack` in r-files.ts tells the form, and reads it. */
export function pack(name: string, archive: Buffer): Buffer {
  const list: PackedFile[] = [];
  const contents: Buffer[] = [];
  let end = 0;
  for (const { path, data } of filesInTar(archive)) {
    if (!path.startsWith(`${name}/`)) continue;
    const inPackage = path.slice(name.length + 1);
    if (NOT_FOR_CODE.test(inPackage)) continue;
    list.push({ filename: `/${inPackage}`, start: end, end: end + data.length });
    contents.push(data);
    end += data.length;
  }
  const head = Buffer.from(JSON.stringify(list));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(head.length);
  return Buffer.concat([length, head, ...contents]);
}
