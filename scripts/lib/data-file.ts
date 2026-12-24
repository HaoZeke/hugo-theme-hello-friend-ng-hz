// Data files for the build that a command keeps: an object with an entry for each address or page.

import { existsSync, readFileSync } from "node:fs";
import { isRecord } from "../../assets/js/lib/json.ts";
import { replaceFile } from "./files.ts";

/** The entries of a data file. Without the file there are none. */
export function readEntries(path: string): Map<string, unknown> {
  if (!existsSync(path)) return new Map();
  const file: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(file) || Array.isArray(file)) throw new Error(`${path} must have an object in it`);
  return new Map(Object.entries(file));
}

/** Each entry has its own line, so that a comparison of two versions shows what is new. */
export function writeEntries(path: string, entries: Map<string, unknown>): void {
  const lines = [...entries]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, entry]) => `  ${JSON.stringify(name)}: ${JSON.stringify(entry)}`);
  replaceFile(path, `{\n${lines.join(",\n")}\n}\n`);
}
