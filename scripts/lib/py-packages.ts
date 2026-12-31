// The packages of Pyodide, as pyodide-lock.json names them and as scripts/fetch-pyodide.ts locks them.

export interface PyLockPackage {
  version: string;
  fileName: string;
  sha256: string;
  imports: string[];
  needs: string[];
}

interface RawPyodideLock {
  info?: { version?: string; python?: string };
  packages?: Record<
    string,
    {
      name?: string;
      version?: string;
      file_name?: string;
      sha256?: string;
      imports?: string[];
      depends?: string[];
    }
  >;
}

const SAFE_FILE = /^[A-Za-z0-9._+-]+\.(?:whl|zip|tar(?:\.gz|\.bz2)?)$/;
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

/** Parses Pyodide's pyodide-lock.json into a validated map of packages. */
export function pyPackagesIn(json: string): { version: string; python: string; packages: Map<string, PyLockPackage> } {
  const parsed: RawPyodideLock = JSON.parse(json);
  const version = String(parsed.info?.version ?? "");
  const python = String(parsed.info?.python ?? "");
  const packages = new Map<string, PyLockPackage>();
  for (const [rawKey, entry] of Object.entries(parsed.packages ?? {})) {
    const name = rawKey.toLowerCase();
    const pkgVersion = String(entry.version ?? "");
    const fileName = String(entry.file_name ?? "");
    const sha256 = String(entry.sha256 ?? "").toLowerCase();
    if (!SAFE_NAME.test(name) || !pkgVersion || !SAFE_FILE.test(fileName) || !/^[\da-f]{64}$/.test(sha256)) {
      continue;
    }
    const imports = [...new Set((entry.imports ?? []).filter((item) => /^[A-Za-z_]\w*$/.test(item)))].sort();
    const needs = [...new Set((entry.depends ?? []).map((item) => item.toLowerCase()).filter((item) => SAFE_NAME.test(item)))].sort();
    packages.set(name, { version: pkgVersion, fileName, sha256, imports, needs });
  }
  return { version, python, packages };
}

/** The packages that were asked for, and everything that they need except what is in `without`. */
export function pyWithNeeds(
  wanted: readonly string[],
  packages: ReadonlyMap<string, PyLockPackage>,
  without: readonly string[],
): Record<string, PyLockPackage> {
  const excluded = new Set(without.map((item) => item.toLowerCase()));
  const found = new Map<string, PyLockPackage>();
  const add = (rawName: string, asker?: string): void => {
    const name = rawName.toLowerCase();
    if (found.has(name)) return;
    const entry = packages.get(name);
    if (!entry) throw new Error(`The Pyodide lock does not have ${name}${asker ? `, which ${asker} needs` : ""}`);
    const needs = entry.needs.filter((other) => !excluded.has(other));
    found.set(name, { ...entry, needs });
    for (const other of needs) add(other, name);
  };
  for (const name of wanted) add(name);
  return Object.fromEntries([...found].sort(([a], [b]) => (a < b ? -1 : 1)));
}
