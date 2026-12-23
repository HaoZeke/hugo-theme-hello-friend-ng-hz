// Files for a test to work on, and the commands that work on them.

import { type SpawnSyncReturns, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

/** Makes a folder with these files. It is removed again when the test ends. */
export function folderWith(t: TestContext, files: Record<string, string> = {}): string {
  const folder = mkdtempSync(join(tmpdir(), "test-"));
  t.after(() => rmSync(folder, { recursive: true }));
  for (const [name, text] of Object.entries(files)) {
    const path = join(folder, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return folder;
}

/** Runs one of the scripts in this folder's parent as a command, which has to end by itself. */
export function runScript(name: string, ...options: string[]): SpawnSyncReturns<string> {
  const script = fileURLToPath(new URL(`../${name}`, import.meta.url));
  const result = spawnSync(process.execPath, [script, ...options], { encoding: "utf8" });
  if (result.status === null) {
    const { signal, error, stderr } = result;
    throw new Error(`${name} ended with ${signal ?? error}: ${stderr}`);
  }
  return result;
}
