// The settings of MathJax, which loads after this.

/** Where the worker for speech and braille has its files. */
interface WorkerFiles {
  path: string;
  worker: string;
  maps: string;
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
        /** Resolves when MathJax can be used. */
        promise?: Promise<void>;
      };
      typesetPromise?(elements: Element[]): Promise<void>;
      typesetClear?(): void;
      texReset?(): void;
      [settings: string]: unknown;
    };
  }
}

// layouts/partials/mathjax.html knows where the files are.
const { mathjaxFonts, mathjaxWorker }: DOMStringMap = document.currentScript?.dataset ?? {};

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
      const startup = window.MathJax?.startup;
      startup?.defaultReady?.();
      if (mathjaxWorker && startup?.adaptor) startup.adaptor.createWorker = createWorker;
    },
    async pageReady() {
      await window.MathJax?.startup.defaultPageReady?.();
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
  const started = new Worker(`${mathjaxWorker}?${files}`);
  started.onmessage = listener;
  return started;
}

export {};
