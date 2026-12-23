// The settings of MathJax, which loads after this.

declare global {
  interface Window {
    /** The settings. MathJax puts its own object in their place, which has what is optional here. */
    MathJax?: {
      startup: {
        /** Whether MathJax draws the formulas of the page as soon as it can. */
        typeset: boolean;
        pageReady(): Promise<void>;
        defaultPageReady?(): Promise<void>;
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

window.MathJax = {
  loader: { load: ["[tex]/unicode", "[tex]/ams", "ui/safe"] },
  tex: {
    packages: { "[+]": ["unicode", "ams"] },
    tags: "ams",
  },
  startup: {
    // The reader of a book has one chapter after the other on the page, and asks for each.
    typeset: !document.querySelector("[data-reader]"),
    async pageReady() {
      await window.MathJax?.startup.defaultPageReady?.();
      // The formulas can be wider now than what was there before.
      document.dispatchEvent(new CustomEvent("mathjax:typeset"));
    },
  },
  options: {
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

export {};
