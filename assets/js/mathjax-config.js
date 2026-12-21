window.MathJax = {
  loader: { load: ["[tex]/unicode", "[tex]/ams", "ui/safe"] },
  tex: {
    packages: { "[+]": ["unicode", "ams"] },
    tags: "ams",
  },
  startup: {
    pageReady() {
      return window.MathJax.startup.defaultPageReady().then(() => {
        document.dispatchEvent(new CustomEvent("mathjax:typeset"));
      });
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
