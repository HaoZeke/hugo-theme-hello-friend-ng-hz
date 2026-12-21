// Progressive reading enhancements shared across all theme pages.
(() => {
  const SCROLL_REGION_SELECTOR =
    '.post-content .table-scroll, .content .table-scroll, .math-block, mjx-container[display="true"]';

  function initScrollRegions() {
    if (!("ResizeObserver" in window)) return;
    const syncBox = box => {
      if (!box) return;
      const overflows = box.scrollWidth > box.clientWidth + 1;
      if (overflows) {
        box.tabIndex = 0;
        if (box.classList.contains("table-scroll")) {
          box.setAttribute("role", "group");
          if (box.dataset.scrollLabel && !box.hasAttribute("aria-labelledby")) {
            box.setAttribute("aria-label", box.dataset.scrollLabel);
          }
        }
      } else {
        box.removeAttribute("tabindex");
        if (box.classList.contains("table-scroll") && !box.hasAttribute("aria-labelledby")) {
          box.removeAttribute("role");
          box.removeAttribute("aria-label");
        }
      }
    };
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) {
        const box = entry.target.closest('.table-scroll, .math-block, mjx-container[display="true"]') || entry.target;
        syncBox(box);
      }
    });
    const bindBox = box => {
      if (!box) return;
      if (box.dataset.tableScrollBound !== "1") {
        box.dataset.tableScrollBound = "1";
        observer.observe(box);
        const table = box.querySelector("table");
        if (table) observer.observe(table);
      }
      syncBox(box);
    };
    const scan = (root = document) => {
      if (root.nodeType === 1 && root.matches(SCROLL_REGION_SELECTOR)) {
        bindBox(root);
      }
      if (typeof root.querySelectorAll === "function") {
        for (const box of root.querySelectorAll(SCROLL_REGION_SELECTOR)) {
          bindBox(box);
        }
      }
    };

    scan(document);
    document.addEventListener("mathjax:typeset", () => scan(document));

    if ("MutationObserver" in window) {
      const targets = document.querySelectorAll(".post-content, .content");
      const roots = targets.length ? targets : document.querySelectorAll("main");
      if (roots.length) {
        const mo = new MutationObserver(mutations => {
          for (const mutation of mutations) {
            for (const node of mutation.addedNodes) {
              if (node.nodeType === 1) scan(node);
            }
          }
        });
        for (const root of roots) {
          mo.observe(root, { childList: true, subtree: true });
        }
      }
    }
  }

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch (_) {}
    }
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
    initScrollRegions();
    initShareCopy();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
