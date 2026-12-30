// Python (Pyodide) for the browser and its locked wheels, fetched into a self-hosted site folder.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import { gzipSync } from "node:zlib";
import type { PyIndex } from "../assets/js/lib/py-files.ts";
import { readOptions, run } from "./fetch-pyodide.ts";
import { pyPackagesIn, pyWithNeeds } from "./lib/py-packages.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { answerFetches } from "./test-support/network.ts";
import { tarEntry, tarOf } from "./test-support/tar.ts";

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

const NUMPY_WHL = "numpy-wheel-bytes";
const SCIPY_WHL = "scipy-wheel-bytes";
const CLOUD_WHL = "cloud-wheel-bytes";

const PYODIDE_LOCK = JSON.stringify({
  info: { version: "0.27.5", python: "3.12.7" },
  packages: {
    numpy: {
      name: "numpy",
      version: "2.2.3",
      file_name: "numpy-2.2.3-cp312-cp312-pyodide.whl",
      sha256: sha256(NUMPY_WHL),
      imports: ["numpy"],
      depends: [],
    },
    scipy: {
      name: "scipy",
      version: "1.14.1",
      file_name: "scipy-1.14.1-cp312-cp312-pyodide.whl",
      sha256: sha256(SCIPY_WHL),
      imports: ["scipy"],
      depends: ["numpy", "cloud"],
    },
    cloud: {
      name: "cloud",
      version: "1.0.0",
      file_name: "cloud-1.0.0-py3-none-any.whl",
      sha256: sha256(CLOUD_WHL),
      imports: ["cloud"],
      depends: ["missingdep"],
    },
  },
});

const PYODIDE_TGZ = gzipSync(
  tarOf(
    tarEntry("package/pyodide.mjs", "export function loadPyodide() {}"),
    tarEntry("package/pyodide.asm.mjs", "asm"),
    tarEntry("package/pyodide.asm.wasm", "wasm"),
    tarEntry("package/python_stdlib.zip", "stdlib"),
    tarEntry("package/pyodide-lock.json", PYODIDE_LOCK),
    tarEntry("package/LICENSE", "MPL-2.0"),
    tarEntry("package/pyodide.d.ts", "types"),
  ),
);
const INTEGRITY = `sha512-${createHash("sha512").update(PYODIDE_TGZ).digest("base64")}`;

function serve(t: TestContext, wheels: Partial<Record<"repository" | "site", Record<string, string>>>) {
  return answerFetches(t, ({ host, pathname }) => {
    if (pathname === "/pyodide/latest") return Response.json({ version: "0.27.5", dist: { integrity: INTEGRITY } });
    if (pathname === "/pyodide/-/pyodide-0.27.5.tgz") return new Response(PYODIDE_TGZ);
    const file = pathname.split("/").at(-1) ?? "";
    const table = host === "site.example" ? wheels.site : wheels.repository;
    const body = table?.[file];
    if (body === undefined) return new Response("", { status: 404 });
    return new Response(body);
  });
}

function site(t: TestContext, lock: string) {
  const folder = folderWith(t, { "pyodide.lock.json": lock });
  const said: string[] = [];
  for (const level of ["log", "error"] as const) t.mock.method(console, level, (text: string) => said.push(text));
  const target = join(folder, "pyodide");
  return {
    lock: () => readFileSync(join(folder, "pyodide.lock.json"), "utf8"),
    read: (name: string) => readFileSync(join(target, name)),
    index: (): PyIndex => JSON.parse(readFileSync(join(target, "index.json"), "utf8")),
    packages: () => readdirSync(join(target, "packages")).sort(),
    addFile: (name: string) => writeFileSync(join(target, "packages", name), ""),
    fetch: async (...options: string[]) => {
      said.length = 0;
      const status = await run([target, "--lock", join(folder, "pyodide.lock.json"), ...options]);
      return { status, said: said.join("\n") };
    },
  };
}

test("readOptions parses folder, lock file, repository, and mirror flags", () => {
  const defaults = { folder: resolve("static/pyodide"), lockFile: resolve("pyodide.lock.json") };
  assert.deepEqual(readOptions([]), { ...defaults, update: false, repository: undefined, mirror: undefined });
  assert.deepEqual(
    readOptions(
      "out --lock my.json --update --repository https://wheels.example/py --mirror https://site.example/pyodide".split(
        " ",
      ),
    ),
    {
      folder: resolve("out"),
      lockFile: resolve("my.json"),
      update: true,
      repository: "https://wheels.example/py/",
      mirror: "https://site.example/pyodide/",
    },
  );
  assert.throws(() => readOptions(["a", "b"]), /Unexpected positional argument: b/);
  assert.match(runScript("fetch-pyodide.ts", "--help").stdout, /^Usage: node scripts\/fetch-pyodide\.ts \[folder\]/);
});

test("pyPackagesIn and pyWithNeeds resolve transitive wheel dependencies and respect without", () => {
  const { version, python, packages } = pyPackagesIn(PYODIDE_LOCK);
  assert.equal(version, "0.27.5");
  assert.equal(python, "3.12.7");
  const selected = pyWithNeeds(["scipy"], packages, ["cloud"]);
  assert.deepEqual(Object.keys(selected), ["numpy", "scipy"]);
  assert.deepEqual(selected.scipy?.needs, ["numpy"]);
  assert.throws(() => pyWithNeeds(["scipy"], packages, []), /does not have missingdep, which cloud needs$/);
  assert.throws(() => pyWithNeeds(["unknown"], packages, []), /does not have unknown$/);
});

test("--update locks Pyodide and wheels, generates same-origin worker, and replays deterministically", async (t) => {
  const first = site(t, '{"wanted": ["scipy"], "without": ["cloud"]}');
  const requests = serve(t, {
    repository: {
      "numpy-2.2.3-cp312-cp312-pyodide.whl": NUMPY_WHL,
      "scipy-1.14.1-cp312-cp312-pyodide.whl": SCIPY_WHL,
    },
  });
  const { status, said } = await first.fetch("--update");
  assert.equal(status, 0, said);
  assert.match(said, /^Pyodide 0\.27\.5 and 2 packages, 0\.0 MB:/);

  const index = first.index();
  assert.equal(index.py.folder, "py/0.27.5");
  assert.equal(index.py.worker, "py/0.27.5/pyodide-worker.js");
  assert.equal(index.py.python, "3.12.7");
  const workerSource = String(first.read("py/0.27.5/pyodide-worker.js"));
  assert.match(workerSource, /loadPyodide/);
  assert.match(workerSource, /_hf_capture_outputs/);
  assert.match(workerSource, /_repr_svg_/);
  assert.match(workerSource, /_repr_html_/);
  assert.equal(index.packages.scipy?.file, `packages/${sha256(SCIPY_WHL).slice(0, 8)}/scipy-1.14.1-cp312-cp312-pyodide.whl`);
  assert.equal(index.packages.scipy?.version, "1.14.1");
  assert.deepEqual(index.packages.scipy?.imports, ["scipy"]);
  assert.deepEqual(index.packages.scipy?.needs, ["numpy"]);
  assert.match(String(first.read("SOURCES.txt")), /Pyodide 0\.27\.5/);

  const second = site(t, first.lock());
  requests.length = 0;
  assert.equal((await second.fetch()).status, 0);
  assert.deepEqual(second.index(), first.index());
  assert.ok(!requests.some(({ url }) => url.endsWith("/latest")));
});

test("corrupted wheel checksums are refused unless --mirror supplies the verified build", async (t) => {
  const first = site(t, '{"wanted": ["numpy"]}');
  serve(t, { repository: { "numpy-2.2.3-cp312-cp312-pyodide.whl": NUMPY_WHL } });
  assert.equal((await first.fetch("--update")).status, 0);

  const second = site(t, first.lock());
  serve(t, { repository: { "numpy-2.2.3-cp312-cp312-pyodide.whl": "tampered" } });
  const bad = await second.fetch();
  assert.equal(bad.status, 1);
  assert.match(bad.said, /is not the build in the lock file/);

  serve(t, {
    repository: { "numpy-2.2.3-cp312-cp312-pyodide.whl": "tampered" },
    site: { "numpy-2.2.3-cp312-cp312-pyodide.whl": NUMPY_WHL },
  });
  assert.equal((await second.fetch("--mirror", "https://site.example/pyodide")).status, 0);
});
