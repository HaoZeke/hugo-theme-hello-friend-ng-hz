// Native accessible code block folding without third-party dependencies.
(() => {
  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function init() {
    const blocks = document.querySelectorAll(".highlight");
    if (!blocks.length) return;
    const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const threshold = 23 * rootSize;
    let seq = 0;

    blocks.forEach(block => {
      if (block.dataset.codefoldBound === "1" || block.hasAttribute("data-folded")) return;
      if (block.scrollHeight <= threshold) return;
      block.dataset.codefoldBound = "1";
      seq += 1;
      if (!block.id) {
        let id = "code-example-" + seq;
        while (document.getElementById(id)) {
          seq += 1;
          id = "code-example-" + seq;
        }
        block.id = id;
      }
      const label = "Code example " + seq;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button fold";
      button.setAttribute("aria-controls", block.id);

      function show(expanded) {
        block.toggleAttribute("data-folded", !expanded);
        if (expanded) {
          block.removeAttribute("tabindex");
          block.removeAttribute("role");
          block.removeAttribute("aria-label");
        } else {
          block.tabIndex = 0;
          block.setAttribute("role", "region");
          block.setAttribute("aria-label", label);
        }
        const action = expanded ? "Collapse code" : "Expand code";
        button.setAttribute("aria-expanded", String(expanded));
        button.textContent = action;
        button.setAttribute("aria-label", action + ", " + label.toLowerCase());
      }

      show(false);
      button.addEventListener("click", () => {
        const expand = block.hasAttribute("data-folded");
        show(expand);
        if (!expand && typeof block.scrollIntoView === "function") {
          block.scrollIntoView({
            behavior: reduceMotion() ? "auto" : "smooth",
            block: "nearest",
          });
        }
      });

      const parent = block.closest(".highlight-wrapper") || block;
      parent.after(button);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
