(() => {
  let liveRegion;

  function announce(message) {
    if (!liveRegion) {
      liveRegion = document.createElement("span");
      liveRegion.className = "screen-reader-text";
      liveRegion.setAttribute("role", "status");
      liveRegion.setAttribute("aria-live", "polite");
      liveRegion.setAttribute("aria-atomic", "true");
      document.body.appendChild(liveRegion);
    }
    liveRegion.textContent = "";
    requestAnimationFrame(() => { liveRegion.textContent = message; });
  }

  function bindCopy(button, read, target) {
    if (!button || !target) return;
    const label = button.textContent;
    let timer;
    button.hidden = false;
    button.addEventListener("click", async () => {
      clearTimeout(timer);
      const text = read();
      try {
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
          throw new Error("Clipboard API unavailable");
        }
        await navigator.clipboard.writeText(text);
        button.textContent = "Copied";
        announce("Copied to clipboard");
      } catch {
        const prevFocus = document.activeElement;
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.setAttribute("aria-hidden", "true");
        area.tabIndex = -1;
        area.className = "clipboard-proxy";
        document.body.appendChild(area);
        let ok = false;
        try {
          area.focus({ preventScroll: true });
          area.select();
          ok = document.execCommand("copy");
        } finally {
          area.remove();
          if (prevFocus && typeof prevFocus.focus === "function" && prevFocus.isConnected) {
            prevFocus.focus({ preventScroll: true });
          }
        }
        if (ok) {
          button.textContent = "Copied";
          announce("Copied to clipboard");
        } else {
          const selection = window.getSelection();
          if (selection) {
            const range = document.createRange();
            range.selectNodeContents(target);
            selection.removeAllRanges();
            selection.addRange(range);
          }
          button.textContent = "Copy manually";
          announce("Text selected; copy manually");
        }
      }
      timer = setTimeout(() => { button.textContent = label; }, 2500);
    });
  }

  document.querySelectorAll(".highlight").forEach(block => {
    // A block with a header bar keeps its button there; any other block holds it itself.
    const header = block.parentElement?.querySelector(":scope > .code-block__header");
    if ((header || block).querySelector(":scope > .copy-code-button")) return;
    const code = block.querySelector(".lntd:last-child code") || block.querySelector("pre code");
    if (!code) return;
    const button = document.createElement("button");
    button.className = "copy-code-button";
    button.type = "button";
    button.textContent = "Copy";
    button.setAttribute("aria-label", "Copy code to clipboard");
    if (header) header.append(button);
    else block.prepend(button);
    bindCopy(button, () => {
      const copy = code.cloneNode(true);
      copy.querySelectorAll(".ln, .lnt").forEach(n => n.remove());
      return copy.textContent;
    }, code);
  });

  document.querySelectorAll(".post-code, .cite-this-page").forEach(box => {
    const code = box.querySelector("[data-code-checkout], .cite-this-page__bibtex");
    if (!code) return;
    bindCopy(
      box.querySelector(".post-code__copy, .cite-this-page__copy"),
      () => code.textContent,
      code,
    );
  });
})();
