(() => {
  let liveRegion;

  function createLiveRegion() {
    const region = document.createElement("span");
    region.className = "screen-reader-text";
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "true");
    document.body.appendChild(region);
    return region;
  }

  function announce(message) {
    liveRegion.textContent = "";
    requestAnimationFrame(() => { liveRegion.textContent = message; });
  }

  function bindCopy(button, read, target) {
    if (!button || !target) return;
    // A screen reader announces changes only in a region that was there before them.
    liveRegion ||= createLiveRegion();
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
    // Line numbers in a table come first, as a code element of their own.
    const code = [...block.querySelectorAll("pre code")].at(-1);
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
      // With inline styles (noClasses), line numbers have no class.
      copy.querySelectorAll('.ln, .lnt, [style*="user-select:none"]').forEach(n => n.remove());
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
