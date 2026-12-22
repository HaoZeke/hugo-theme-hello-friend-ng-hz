// The settings of MathJax, which loads after this.

declare global {
  interface Window {
    MathJax?: {
      startup: {
        pageReady(): Promise<void>;
        /** MathJax has this in its own object, which takes the place of these settings. */
        defaultPageReady?(): Promise<void>;
      };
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
