// The settings of MathJax, which loads after this.

/** Where the worker for speech and braille has its files. */
interface WorkerFiles {
  path: string;
  worker: string;
  maps: string;
}

/** One dynamic font table entry managed by MathJax's CHTML/SVG font data. */
interface DynamicFontData {
  file: string;
  extension?: string;
  failed?: boolean;
  promise?: Promise<unknown>;
  setup?(font: DynamicFont): void;
}

/** The font instance on MathJax.startup.output.font. */
interface DynamicFont {
  dynamicFileName?(data: DynamicFontData): string;
  loadDynamicFile?(data: DynamicFontData): Promise<unknown>;
}

/** A loader package entry tracked in MathJax._.components.package.Package.packages. */
interface MathJaxPackage {
  hasFailed?: boolean;
}

/** Internal MathJax module graph exposed on MathJax._ after startup. */
interface MathJaxInternals {
  mathjax?: {
    mathjax?: {
      asyncLoad?: (file: string) => unknown;
    };
  };
  components?: {
    package?: {
      Package?: {
        packages?: Map<string, MathJaxPackage>;
        resolvePath?: (name: string, addExtension?: boolean) => string;
      };
    };
  };
}

declare global {
  interface Window {
    /** The settings. MathJax puts its own object in their place, which has what is optional here. */
    MathJax?: {
      startup: {
        /** Whether MathJax draws the formulas of the page as soon as it can. */
        typeset: boolean;
        ready(): void;
        defaultReady?(): void;
        pageReady(): Promise<void>;
        defaultPageReady?(): Promise<void>;
        /** What MathJax asks for everything that depends on the browser. */
        adaptor?: { createWorker(listener: Worker["onmessage"], files: WorkerFiles): Promise<Worker> };
        /** Output jax initialized by defaultReady(). */
        output?: { font?: DynamicFont };
        /** Retries any dynamic font files that failed transiently before the next typeset. */
        recoverDynamicFiles?(): Promise<void>;
        /** Resolves when MathJax can be used. */
        promise?: Promise<void>;
      };
      _?: MathJaxInternals;
      typesetPromise?(elements: Element[]): Promise<void>;
      typesetClear?(): void;
      texReset?(): void;
      [settings: string]: unknown;
    };
  }
}

// layouts/partials/mathjax.html knows where the files are.
const { mathjaxFonts, mathjaxWorker }: DOMStringMap = document.currentScript?.dataset ?? {};

let isUnloading = false;

window.MathJax = {
  loader: { load: ["[tex]/unicode", "ui/safe"] },
  tex: {
    packages: { "[+]": ["unicode"] },
    tags: "ams",
  },
  output: mathjaxFonts ? { fontPath: mathjaxFonts } : {},
  startup: {
    // The reader of a book has one chapter after the other on the page, and asks for each.
    typeset: !document.querySelector("[data-reader]"),
    ready() {
      const mjx = window.MathJax;
      const startup = mjx?.startup;
      startup?.defaultReady?.();
      if (mathjaxWorker && startup?.adaptor) startup.adaptor.createWorker = createWorker;
      if (mjx) guardDynamicFonts(mjx);
    },
    async pageReady() {
      try {
        await window.MathJax?.startup.defaultPageReady?.();
      } catch (error) {
        if (isUnloading) return;
        throw error;
      }
      if (isUnloading) return;
      // The formulas can be wider now than what was there before.
      document.dispatchEvent(new CustomEvent("mathjax:typeset"));
    },
  },
  options: {
    // Screen readers get a hidden MathML copy of each formula and say it in their own words. MathJax can
    // speak as well, but that keeps a page with many formulas busy for much longer. Readers turn it on
    // in the menu of a formula: "Options", "Semantic Enrichment", and then "Speech".
    menuOptions: { settings: { assistiveMml: true, enrich: false, speech: false, braille: false } },
    safeOptions: {
      allow: {
        URLs: "safe",
        classes: "safe",
        cssIDs: "safe",
        styles: "safe",
      },
      safeProtocols: {
        http: true,
        https: true,
        mailto: true,
        file: false,
        javascript: false,
        data: false,
      },
    },
  },
};

/** Starts the worker from a file of the site. MathJax would do it from a "blob:" address, which a policy can forbid. */
async function createWorker(listener: Worker["onmessage"], { path, worker, maps }: WorkerFiles): Promise<Worker> {
  const files = new URLSearchParams({ worker: `${path}/${worker}`, maps });
  const target = `${mathjaxWorker}?${files}`;
  const tt = (globalThis as { trustedTypes?: { defaultPolicy?: { createScriptURL(input: string): string } | null } })
    .trustedTypes;
  const started = new Worker(tt?.defaultPolicy ? tt.defaultPolicy.createScriptURL(target) : target);
  started.onmessage = listener;
  return started;
}

/**
 * Keeps MathJax dynamic font loads from surfacing unhandled promise rejections when a browser aborts
 * in-flight scripts during navigation or transient failures, and lets callers recover failed font tables.
 */
function guardDynamicFonts(mjx: NonNullable<Window["MathJax"]>): void {
  isUnloading = false;
  window.addEventListener?.("beforeunload", () => {
    isUnloading = true;
  });
  window.addEventListener?.("pagehide", () => {
    isUnloading = true;
  });
  window.addEventListener?.("pageshow", () => {
    isUnloading = false;
  });

  const core = mjx._?.mathjax?.mathjax;
  if (core && typeof core.asyncLoad === "function") {
    const originalAsyncLoad = core.asyncLoad.bind(core);
    core.asyncLoad = (file: string) => {
      if (isUnloading) return new Promise<never>(() => {});
      const pending = originalAsyncLoad(file);
      if (pending instanceof Promise) {
        return pending.catch((error: unknown) => {
          if (isUnloading) return new Promise<never>(() => {});
          throw error;
        });
      }
      return pending;
    };
  }

  const font = mjx.startup.output?.font;
  if (!font || typeof font.loadDynamicFile !== "function") return;
  const originalLoadDynamicFile = font.loadDynamicFile.bind(font);
  const failed = new Set<DynamicFontData>();

  font.loadDynamicFile = (data: DynamicFontData) => {
    if (isUnloading) return new Promise<never>(() => {});
    const result = originalLoadDynamicFile(data);
    // Attach a rejection observer synchronously so MathJax's retryAfter(result) throw across
    // async renderPromise() ticks does not emit an unhandledrejection before handleRetriesFor() catches it.
    result.then(
      () => {
        if (data.failed) failed.add(data);
      },
      () => {
        failed.add(data);
      },
    );
    return result;
  };

  mjx.startup.recoverDynamicFiles = async () => {
    if (isUnloading || !failed.size) return;
    const Package = mjx._?.components?.package?.Package;
    const packages = Package?.packages;
    for (const data of [...failed]) {
      const name = font.dynamicFileName?.(data);
      if (packages && name) {
        packages.delete(name);
        const resolved = Package?.resolvePath?.(name);
        if (resolved) packages.delete(resolved);
        for (const [key, pkg] of [...packages.entries()]) {
          if (pkg.hasFailed && (key === name || key.endsWith(`/${data.file}`) || key.endsWith(`/${data.file}.js`))) {
            packages.delete(key);
          }
        }
      }
      data.failed = false;
      delete data.promise;
      failed.delete(data);
      try {
        await font.loadDynamicFile?.(data);
        if (data.failed) failed.add(data);
      } catch {
        failed.add(data);
      }
    }
  };
}

export {};
