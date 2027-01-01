// Python in the page. Pyodide runs in a same-origin Web Worker with the files that
// scripts/fetch-pyodide.ts has put into the site, so the browser asks nobody else.

import { t, tn } from "./i18n.ts";
import { once, withTimeout } from "./once.ts";
import type { PyFile, PyIndex, PyPackageFile } from "./py-files.ts";
import { type Piece, type Report, type StartEngine, StoppedError } from "./run-engine.ts";
import { StatusError } from "./service.ts";
import { trustedScriptURL } from "./trusted-types.ts";

/** How long Python can take to start once its files are there, in milliseconds. */
const PATIENCE = 120_000;

const COMMENTS = /#[^\n]*/g;
const IMPORT_STMT = /(?:^|[;\n])[ \t]*(?:import[ \t]+([\w., \t]+)|from[ \t]+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)[ \t]+import\b)/g;

export type PyPlotFormat = "auto" | "svg" | "png";

export interface PyEngineOptions {
  plotFormat?: PyPlotFormat;
  loadIndex?: () => Promise<PyIndex>;
}

type Packages = Map<string, PyPackageFile>;

interface WorkerOutputPiece {
  kind: "output" | "message" | "error";
  text: string;
}

interface WorkerRichPiece {
  kind: "svg" | "html";
  svg?: string;
  html?: string;
  title?: string;
}

type WorkerReply =
  | { id: number; kind: "ok" }
  | {
      id: number;
      kind: "result";
      output: WorkerOutputPiece[];
      plots: (ArrayBuffer | ImageBitmap)[];
      plotTitles?: string[];
      rich?: WorkerRichPiece[];
    }
  | { id: number; kind: "error"; message: string };

interface Pending {
  resolve: (reply: WorkerReply) => void;
  reject: (error: Error) => void;
}

interface Running {
  call: (message: Record<string, unknown>) => Promise<WorkerReply>;
  close: () => void;
}

/** Fetches the site's Pyodide index.json from the same-origin folder. */
export async function fetchPyIndex(folder: string): Promise<PyIndex> {
  const response = await fetch(new URL("index.json", folder), { cache: "no-cache" });
  if (!response.ok) throw new StatusError(response.status);
  return (await response.json()) as PyIndex;
}

/** Top-level Python module names imported by `code`. Comments are ignored. */
export function pyImportsIn(code: string): string[] {
  const names = new Set<string>();
  const stripped = code.replace(COMMENTS, "");
  for (const match of stripped.matchAll(IMPORT_STMT)) {
    const imports = match[1];
    const fromModule = match[2];
    if (imports) {
      for (const part of imports.split(",")) {
        const cleaned = part.trim().replace(/\s+as\s+\w+$/, "").trim();
        const root = cleaned.split(".")[0];
        if (root && /^[A-Za-z_]\w*$/.test(root)) names.add(root);
      }
    }
    if (fromModule) {
      const root = fromModule.split(".")[0];
      if (root && /^[A-Za-z_]\w*$/.test(root)) names.add(root);
    }
  }
  return [...names];
}

/** Python from a folder of this site. `always` are packages that the code needs and does not name. */
export function pyEngine(folder: string, always: readonly string[], options: PyEngineOptions = {}): StartEngine {
  const plotFormat: PyPlotFormat = options.plotFormat ?? "auto";
  const fetchRawIndex = options.loadIndex ?? once(() => fetchPyIndex(folder));
  const loadIndex = once(async () => {
    const { py, packages } = await fetchRawIndex();
    const map: Packages = new Map(Object.entries(packages));
    const byImport = new Map<string, string>();
    for (const [name, entry] of map) {
      byImport.set(name, name);
      for (const mod of entry.imports) byImport.set(mod, name);
    }
    return { py, packages: map, byImport };
  });

  async function start(signal: AbortSignal): Promise<Running> {
    const { py } = await loadIndex();
    signal.throwIfAborted();
    const workerUrl = new URL(py.worker, folder).href;
    const indexUrl = new URL(`${py.folder}/`, folder).href;
    const worker = new Worker(trustedScriptURL(workerUrl), { type: "module" });
    let nextId = 1;
    const pending = new Map<number, Pending>();

    const failAll = (error: Error): void => {
      for (const entry of pending.values()) entry.reject(error);
      pending.clear();
    };
    const close = (): void => {
      worker.terminate();
      failAll(new StoppedError("Python was stopped"));
    };
    signal.addEventListener("abort", close);

    worker.addEventListener("message", (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      if (!reply || typeof reply.id !== "number") return;
      const entry = pending.get(reply.id);
      if (!entry) return;
      pending.delete(reply.id);
      if (reply.kind === "error") entry.reject(new Error(reply.message || "Python worker error"));
      else entry.resolve(reply);
    });
    worker.addEventListener("error", (event: ErrorEvent) => {
      failAll(new Error(event.message || "Python worker failed"));
    });
    worker.addEventListener("messageerror", () => {
      failAll(new Error("Python worker message failed"));
    });

    const call = (message: Record<string, unknown>): Promise<WorkerReply> =>
      new Promise((resolve, reject) => {
        if (signal.aborted) {
          reject(new StoppedError("Python was stopped"));
          return;
        }
        const id = nextId++;
        pending.set(id, { resolve, reject });
        worker.postMessage({ ...message, id });
      });

    await call({ kind: "init", indexUrl });
    return { call, close };
  }

  return () => {
    const stopping = new AbortController();
    const { signal } = stopping;
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(new StoppedError("Python was stopped")));
    });
    stopped.catch(() => undefined);
    const loaded = new Set<string>();
    let py: Running | undefined;

    async function prepare(code: string, report: Report): Promise<void> {
      if (!py) report(t("codeBlockLoadingPython", "Loading Python"));
      const index = await loadIndex();
      const core = py ? [] : index.py.files;
      const wantedNames = [...always, ...pyImportsIn(code)]
        .map((name) => index.byImport.get(name))
        .filter((name): name is string => Boolean(name));
      const wanted = withNeeds(wantedNames, index.packages);
      const missing = [...wanted].filter(([name]) => !loaded.has(name));

      const what = [py ? "" : "Python", countOf(missing)].filter(Boolean).join(` ${t("codeBlockAnd", "and")} `);
      const size = [...core, ...missing.map(([, file]) => file)].reduce((sum, file) => sum + file.size, 0);
      let bytesLoaded = 0;
      const load = ({ file, size: part, length = part }: PyFile): Promise<Blob> =>
        download(new URL(file, folder), signal, (bytes) => {
          bytesLoaded += bytes * (part / length);
          if (size > 0) {
            report(
              t("codeBlockLoadingProgress", "Loading {what}: {loaded} of {size} MB", {
                what,
                loaded: megabytes(bytesLoaded, size),
                size: megabytes(size, size),
              }),
              bytesLoaded / size,
            );
          }
        });

      const coreLoads = Promise.all(core.map(load));
      const starting = coreLoads.then(() => py ?? withTimeout(start(signal), PATIENCE));
      starting.catch(() => undefined);
      const wheelLoads = missing.map(async ([name, file]) => {
        await load(file);
        return { name, url: new URL(file.file, folder).href };
      });
      const [wheels] = await Promise.all([Promise.all(wheelLoads), coreLoads]);
      if (!py) report(t("codeBlockStartingPython", "Starting Python"));
      py = await starting;
      if (wheels.length) {
        await py.call({ kind: "load", urls: wheels.map(({ url }) => url) });
        for (const { name } of wheels) loaded.add(name);
      }
    }

    async function run(code: string): Promise<Piece[]> {
      if (!py) throw new Error("Python has not started");
      const reply = await py.call({ kind: "run", code, plotFormat });
      if (reply.kind !== "result") throw new Error("Unexpected Python worker reply");
      return piecesOf(reply.output, reply.plots, reply.plotTitles, reply.rich);
    }

    return {
      prepare: (code, report) => Promise.race([prepare(code, report), stopped]),
      run: (code) => Promise.race([run(code), stopped]),
      stop: () => stopping.abort(),
    };
  };
}

function withNeeds(names: readonly string[], packages: Packages): Packages {
  const found: Packages = new Map();
  const add = (name: string): void => {
    const file = packages.get(name);
    if (!file || found.has(name)) return;
    for (const need of file.needs) add(need);
    found.set(name, file);
  };
  names.forEach(add);
  return found;
}

function countOf(packages: unknown[]): string {
  if (!packages.length) return "";
  return tn("codeBlockPackageCount", packages.length, { one: "1 package", other: "{count} packages" });
}

function megabytes(bytes: number, size: number): string {
  return (bytes / 1e6).toFixed(size < 1e7 ? 1 : 0);
}

async function download(url: URL, signal: AbortSignal, add: (bytes: number) => void): Promise<Blob> {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new StatusError(response.status);
  const count = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      add(chunk.length);
      controller.enqueue(chunk);
    },
  });
  return new Response(response.body.pipeThrough(count)).blob();
}

async function piecesOf(
  output: readonly WorkerOutputPiece[],
  plots: readonly (ArrayBuffer | ImageBitmap)[],
  plotTitles: readonly string[] = [],
  rich: readonly WorkerRichPiece[] = [],
): Promise<Piece[]> {
  const pieces: Piece[] = [];
  for (const { kind, text } of output) {
    const last = pieces.at(-1);
    if (last && last.kind === kind) last.text += `\n${text}`;
    else pieces.push({ kind, text });
  }
  for (const [index, raw] of plots.entries()) {
    const title = plotTitles[index]?.trim();
    if (isImageBitmap(raw)) {
      pieces.push({ kind: "plot", image: raw, ...(title ? { title } : {}) });
    } else if (typeof createImageBitmap === "function") {
      const image = await createImageBitmap(new Blob([raw], { type: "image/png" }));
      pieces.push({ kind: "plot", image, ...(title ? { title } : {}) });
    }
  }
  for (const item of rich) {
    const title = item.title?.trim();
    if (item.kind === "svg" && item.svg) {
      pieces.push({ kind: "svg", svg: item.svg, ...(title ? { title } : {}) });
    } else if (item.kind === "html" && item.html) {
      pieces.push({ kind: "html", html: item.html, ...(title ? { title } : {}) });
    }
  }
  return pieces;
}

function isImageBitmap(value: unknown): value is ImageBitmap {
  return (
    typeof value === "object" &&
    value !== null &&
    "width" in value &&
    "height" in value &&
    "close" in value &&
    typeof (value as ImageBitmap).close === "function"
  );
}
