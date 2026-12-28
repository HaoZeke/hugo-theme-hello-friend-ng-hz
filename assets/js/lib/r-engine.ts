// R in the page. webR runs it in a worker, with the files that scripts/fetch-webr.ts has put into
// the site: https://docs.r-wasm.org/webr/latest/

import { t, tn } from "./i18n.ts";
import { importModule, once, withTimeout } from "./once.ts";
import { type PackedFolder, type RFile, type RIndex, type RPackageFile, unpack } from "./r-files.ts";
import { type Piece, type Report, type StartEngine, StoppedError } from "./run-engine.ts";
import { StatusError } from "./service.ts";

/** What this theme uses of webR. */
interface WebRModule {
  WebR: new (options: { baseUrl: string; channelType: number; interactive: boolean }) => WebR;
  /** The other ways to talk to the worker need headers that a site has to send with every page. */
  ChannelType: { PostMessage: number };
}

interface WebR {
  init(): Promise<void>;
  close(): void;
  FS: {
    mkdir(path: string): Promise<unknown>;
    mount(type: "WORKERFS", options: { packages: PackedFolder[] }, path: string): Promise<void>;
  };
  /** Keeps the objects that R returns, until they are thrown away together. */
  Shelter: new () => Promise<Shelter>;
}

interface Shelter {
  captureR(code: string, options: typeof AS_IN_A_CONSOLE): Promise<Captured>;
  purge(): Promise<void>;
}

interface Captured {
  /** One entry for each line. */
  output: { type: string; data: unknown }[];
  images: ImageBitmap[];
}

/** Values are printed, and an error ends the code, but not R. Plots have the size that knitr gives them. */
const AS_IN_A_CONSOLE = {
  withAutoprint: true,
  captureStreams: true,
  captureConditions: false,
  captureGraphics: { width: 672, height: 480, bg: "white" },
};

const LIBRARY = "/usr/lib/R/library";
/** How long R can take to start once its files are there, in milliseconds. */
const PATIENCE = 120_000;

const COMMENTS = /^\s*#.*$/gm;
/** The ways to name a package: library(dplyr), dplyr::filter, and "dplyr", alone or in a list. */
const PACKAGE_NAMES = /\b(?:library|require)\s*\(\s*([a-z][\w.]*)|\b([a-z][\w.]*)::|["']([a-z][\w.]*)["']/gi;

type Packages = Map<string, RPackageFile>;

/** R, once it has started. */
interface Running {
  webR: WebR;
  shelter: Shelter;
}

/** R from a folder of this site. `always` are packages that the code needs and does not name. */
export function rEngine(folder: string, always: readonly string[]): StartEngine {
  const loadIndex = once(async () => {
    // Its name never changes, so the browser has to ask whether its copy is still right.
    const response = await fetch(new URL("index.json", folder), { cache: "no-cache" });
    if (!response.ok) throw new StatusError(response.status);
    const { r, packages }: RIndex = await response.json();
    return { r, packages: new Map(Object.entries(packages)) };
  });
  const loadWebR = once(async (failures) => {
    const { r } = await loadIndex();
    const baseUrl = new URL(`${r.folder}/`, folder).href;
    return { baseUrl, ...(await importModule<WebRModule>(`${baseUrl}webr.js`, failures)) };
  });

  async function start(signal: AbortSignal): Promise<Running> {
    const { baseUrl, WebR, ChannelType } = await loadWebR();
    signal.throwIfAborted();
    const webR = new WebR({ baseUrl, channelType: ChannelType.PostMessage, interactive: false });
    signal.addEventListener("abort", () => webR.close());
    await webR.init();
    return { webR, shelter: await new webR.Shelter() };
  }

  return () => {
    const stopping = new AbortController();
    const { signal } = stopping;
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(new StoppedError("R was stopped")));
    });
    stopped.catch(() => undefined); // Nobody has to wait for it.
    const mounted = new Set<string>();
    let r: Running | undefined;

    async function prepare(code: string, report: Report): Promise<void> {
      if (!r) report(t("codeBlockLoadingR", "Loading R"));
      const index = await loadIndex();
      const core = r ? [] : index.r.files;
      const wanted = withNeeds([...always, ...namesIn(code)], index.packages);
      const missing = [...wanted].filter(([name]) => !mounted.has(name));

      const what = [r ? "" : "R", countOf(missing)].filter(Boolean).join(` ${t("codeBlockAnd", "and")} `);
      const size = [...core, ...missing.map(([, file]) => file)].reduce((sum, file) => sum + file.size, 0);
      let loaded = 0;
      const load = ({ file, size: part, length = part }: RFile): Promise<Blob> =>
        download(new URL(file, folder), signal, (bytes) => {
          loaded += bytes * (part / length);
          report(
            t("codeBlockLoadingProgress", "Loading {what}: {loaded} of {size} MB", {
              what,
              loaded: megabytes(loaded, size),
              size: megabytes(size, size),
            }),
            loaded / size,
          );
        });

      // The worker says nothing when a file of R does not come. So the page loads them all, and can tell
      // how much has come. The worker then takes them from the cache of the browser.
      const coreLoads = Promise.all(core.map(load));
      const starting = coreLoads.then(() => r ?? withTimeout(start(signal), PATIENCE));
      starting.catch(() => undefined);
      const packageLoads = missing.map(async ([name, file]) => ({ name, packed: await load(file) }));
      const [packages] = await Promise.all([Promise.all(packageLoads), coreLoads]);
      if (!r) report(t("codeBlockStartingR", "Starting R"));
      r = await starting;
      for (const { name, packed } of packages) {
        const path = `${LIBRARY}/${name}`;
        await r.webR.FS.mkdir(path);
        await r.webR.FS.mount("WORKERFS", { packages: [await unpack(packed)] }, path);
        mounted.add(name);
      }
    }

    async function run(code: string): Promise<Piece[]> {
      if (!r) throw new Error("R has not started");
      const captured = await r.shelter.captureR(code, AS_IN_A_CONSOLE);
      await r.shelter.purge();
      return piecesOf(captured);
    }

    return {
      prepare: (code, report) => Promise.race([prepare(code, report), stopped]),
      run: (code) => Promise.race([run(code), stopped]),
      stop: () => stopping.abort(),
    };
  };
}

/** What can be a package in this code. Most of it is not one. */
function namesIn(code: string): string[] {
  const matches = [...code.replace(COMMENTS, "").matchAll(PACKAGE_NAMES)];
  return matches.map(([, attached, prefix, quoted]) => attached ?? prefix ?? quoted ?? "");
}

/** The packages with these names, and all that they need. A site has only those of its own articles. */
function withNeeds(names: readonly string[], packages: Packages): Packages {
  const found: Packages = new Map();
  const add = (name: string): void => {
    const file = packages.get(name);
    if (!file || found.has(name)) return;
    found.set(name, file);
    file.needs.forEach(add);
  };
  names.forEach(add);
  return found;
}

function countOf(packages: unknown[]): string {
  if (!packages.length) return "";
  return tn("codeBlockPackageCount", packages.length, { one: "1 package", other: "{count} packages" });
}

/** Small downloads have a digit more, so that readers see them move. */
function megabytes(bytes: number, size: number): string {
  return (bytes / 1e6).toFixed(size < 1e7 ? 1 : 0);
}

/** Loads a file, and tells how many bytes of it have come. */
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

/** Puts lines of the same kind together. The plots come last, because webR does not say when they were drawn. */
function piecesOf({ output, images }: Captured): Piece[] {
  const pieces: Piece[] = [];
  let kind: "output" | "message" | "error" = "output";
  for (const { type, data } of output) {
    const line = String(data);
    // Nothing runs after an error. What comes then is the rest of its text.
    if (kind !== "error") kind = type === "stdout" ? "output" : line.startsWith("Error: ") ? "error" : "message";
    const last = pieces.at(-1);
    if (last?.kind === kind) last.text += `\n${line}`;
    else pieces.push({ kind, text: line });
  }
  return [...pieces, ...images.map((image): Piece => ({ kind: "plot", image }))];
}
