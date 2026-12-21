// Progressive reading enhancements shared across all theme pages.
(() => {
  function initTableScroll() {
    const tables = document.querySelectorAll(".post-content .table-scroll, .content .table-scroll");
    if (!tables.length || !("ResizeObserver" in window)) return;
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        const box = entry.target.closest(".table-scroll");
        if (!box) continue;
        if (box.scrollWidth > box.clientWidth) box.tabIndex = 0;
        else box.removeAttribute("tabindex");
      }
    });
    for (const box of tables) {
      if (box.dataset.tableScrollBound === "1") continue;
      box.dataset.tableScrollBound = "1";
      observer.observe(box);
      const table = box.querySelector("table");
      if (table) observer.observe(table);
    }
  }

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.className = "screen-reader-text";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } finally {
      area.remove();
    }
    if (!ok) throw new Error("Copy command failed");
  }

  function initShareCopy() {
    const buttons = document.querySelectorAll("button[data-share-copy]");
    if (!buttons.length) return;
    for (const btn of buttons) {
      if (btn.dataset.shareCopyBound === "1") continue;
      btn.dataset.shareCopyBound = "1";
      btn.hidden = false;
      const textEl = btn.querySelector(".sharing-icons__text");
      const defaultLabel = textEl ? textEl.textContent : "";
      const container = btn.closest(".sharing-icons");
      const status = container ? container.querySelector("[data-share-status]") : null;
      let timer;

      const announce = msg => {
        if (!status) return;
        status.textContent = "";
        requestAnimationFrame(() => {
          status.textContent = msg;
        });
      };

      btn.addEventListener("click", async () => {
        const url = btn.dataset.url || window.location.href;
        clearTimeout(timer);
        try {
          await copyText(url);
          btn.dataset.copied = "true";
          if (textEl) textEl.textContent = "Copied";
          announce("Link copied to clipboard");
        } catch (_) {
          delete btn.dataset.copied;
          announce("Could not copy link");
        }
        timer = setTimeout(() => {
          delete btn.dataset.copied;
          if (textEl) textEl.textContent = defaultLabel;
          if (status) status.textContent = "";
        }, 2500);
      });
    }
  }

  function init() {
    initTableScroll();
    initShareCopy();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
