(() => {
  function bindCopy(button, read, target) {
    if (!button || !target) return;
    const label = button.textContent;
    let timer;
    button.hidden = false;
    button.setAttribute("aria-live", "polite");
    button.addEventListener("click", async () => {
      clearTimeout(timer);
      try {
        await navigator.clipboard.writeText(read());
        button.textContent = "Copied";
      } catch {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(target);
        selection.removeAllRanges();
        selection.addRange(range);
        button.textContent = "Copy manually";
      }
      timer = setTimeout(() => { button.textContent = label; }, 2500);
    });
  }

  document.querySelectorAll(".highlight").forEach(block => {
    const code = block.querySelector(".lntd:last-child code") || block.querySelector("pre code");
    if (!code) return;
    const button = document.createElement("button");
    button.className = "copy-code-button";
    button.type = "button";
    button.textContent = "Copy";
    const wrapper = document.createElement("div");
    wrapper.className = "highlight-wrapper";
    block.before(wrapper);
    wrapper.appendChild(block);
    block.prepend(button);
    bindCopy(button, () => {
      const copy = code.cloneNode(true);
      copy.querySelectorAll(".ln, .lnt").forEach(n => n.remove());
      return copy.textContent;
    }, code);
  });
  document.querySelectorAll(".post-code, .cite-this-page").forEach(box => {
    const code = box.querySelector("[data-code-checkout], .cite-this-page__bibtex");
    bindCopy(box.querySelector(".post-code__copy, .cite-this-page__copy"),
             () => code.textContent, code);
  });
})();
