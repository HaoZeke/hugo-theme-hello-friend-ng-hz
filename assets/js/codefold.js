// Native accessible code block folding without third-party dependencies.
(() => {
  const MIN_FOLD_LINES = 18;
  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function countCodeLines(block) {
    const code = [...block.querySelectorAll("pre code")].at(-1) || block.querySelector("pre");
    if (!code) return 0;
    const text = (code.textContent || "").replace(/\n$/, "");
    return text ? text.split("\n").length : 0;
  }

  function init() {
    const blocks = document.querySelectorAll(".highlight");
    if (!blocks.length) return;
    const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const threshold = 23 * rootSize;
    let seq = 0;

    blocks.forEach(block => {
      if (block.dataset.codefoldBound === "1" || block.hasAttribute("data-folded")) return;
      const visibleTooTall = block.scrollHeight > threshold;
      const hiddenTooLong = block.scrollHeight === 0 && countCodeLines(block) >= MIN_FOLD_LINES;
      if (!visibleTooTall && !hiddenTooLong) return;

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

      const wrapper = block.closest(".highlight-wrapper");
      const parts = [...block.children].filter(part => !part.matches(".copy-code-button"));

      function show(expanded) {
        block.toggleAttribute("data-folded", !expanded);
        for (const part of parts) {
          part.inert = !expanded;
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
        // The wrapper also holds the header bar.
        if (!expand) {
          (wrapper || block).scrollIntoView({
            behavior: reduceMotion() ? "auto" : "smooth",
            block: "nearest",
          });
        }
      });

      if (wrapper) wrapper.append(button);
      else block.after(button);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
