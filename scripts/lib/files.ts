// Files of a site, on disk.

import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** The HTML files in a folder and in the folders below it. It does not follow symbolic links. */
export function htmlFilesIn(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return htmlFilesIn(path);
    return entry.isFile() && entry.name.endsWith(".html") ? [path] : [];
  });
}

/** Writes a file in one step, so that nobody finds half of it and the old content stays when this fails. */
export function replaceFile(path: string, content: string | Uint8Array): void {
  const draft = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  const mode = statSync(path, { throwIfNoEntry: false })?.mode ?? 0o666;
  try {
    writeFileSync(draft, content, { flag: "wx", mode });
    renameSync(draft, path);
  } finally {
    rmSync(draft, { force: true });
  }
}
