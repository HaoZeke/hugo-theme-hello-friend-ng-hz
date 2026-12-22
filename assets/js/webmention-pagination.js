(() => {
  function visiblePages(current, total) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const keep = new Set([1, total, current - 1, current, current + 1].filter(p => p >= 1 && p <= total));
    if (current <= 3) { keep.add(2); keep.add(3); keep.add(4); }
    if (current >= total - 2) { keep.add(total - 3); keep.add(total - 2); keep.add(total - 1); }
    const sorted = [...keep].sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < sorted.length; i++) {
      if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push("ellipsis");
      out.push(sorted[i]);
    }
    return out;
  }

  function init() {
    const container = document.getElementById("webmentions");
    if (!container) return;

    const repliesContainer = container.querySelector(".webmentions__conversation");
    const paginationControls = container.querySelector(".webmentions__pagination");
    const statusRegion = container.querySelector("[data-webmentions-status]");
    if (!repliesContainer || !paginationControls) return;

    const replies = repliesContainer.querySelectorAll(".webmention");
    const parsedPerPage = Number.parseInt(container.dataset.perPage || "", 10);
    const REPLIES_PER_PAGE = Number.isInteger(parsedPerPage) && parsedPerPage > 0 ? parsedPerPage : 5;
    const totalPages = Math.ceil(replies.length / REPLIES_PER_PAGE);

    if (totalPages <= 1) {
      paginationControls.hidden = true;
      return;
    }

    let currentPage = 1;

    const makeButton = (text, attrs) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "button";
      btn.textContent = text;
      for (const [k, v] of Object.entries(attrs)) btn.setAttribute(k, v);
      return btn;
    };

    const prevButton = makeButton("← Newer", { "data-prev": "", "aria-label": "Newer webmentions" });
    const nextButton = makeButton("Older →", { "data-next": "", "aria-label": "Older webmentions" });
    const pagesGroup = document.createElement("div");
    pagesGroup.className = "webmentions__pagination__pages";

    paginationControls.replaceChildren(prevButton, pagesGroup, nextButton);
    paginationControls.hidden = false;

    const renderPageButtons = page => {
      const hadPageFocus = pagesGroup.contains(document.activeElement);
      const items = visiblePages(page, totalPages);
      const frag = document.createDocumentFragment();
      let activeBtn = null;
      for (const item of items) {
        if (item === "ellipsis") {
          const gap = document.createElement("span");
          gap.className = "webmentions__pagination__ellipsis";
          gap.setAttribute("aria-hidden", "true");
          gap.textContent = "…";
          frag.appendChild(gap);
          continue;
        }
        const btn = makeButton(String(item), { "data-page": String(item), "aria-label": `Page ${item}` });
        if (item === page) {
          btn.classList.add("button--active");
          btn.setAttribute("aria-current", "page");
          activeBtn = btn;
        }
        frag.appendChild(btn);
      }
      pagesGroup.replaceChildren(frag);
      if (hadPageFocus && activeBtn) activeBtn.focus();
      return activeBtn;
    };

    const showPage = (page, announce = false) => {
      const start = (page - 1) * REPLIES_PER_PAGE;
      const end = start + REPLIES_PER_PAGE;

      replies.forEach((reply, index) => {
        reply.hidden = index < start || index >= end;
      });

      const activeBtn = renderPageButtons(page);

      const disablePrev = page === 1;
      const disableNext = page === totalPages;
      if (disablePrev && document.activeElement === prevButton && activeBtn) {
        activeBtn.focus();
      } else if (disableNext && document.activeElement === nextButton && activeBtn) {
        activeBtn.focus();
      }
      prevButton.disabled = disablePrev;
      nextButton.disabled = disableNext;

      if (announce && statusRegion) {
        statusRegion.textContent = `Showing webmentions page ${page} of ${totalPages}`;
      }
    };

    paginationControls.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn || btn.disabled) return;
      if (btn.hasAttribute("data-page")) {
        currentPage = Number(btn.dataset.page);
      } else if (btn.hasAttribute("data-prev")) {
        currentPage = Math.max(1, currentPage - 1);
      } else if (btn.hasAttribute("data-next")) {
        currentPage = Math.min(totalPages, currentPage + 1);
      } else {
        return;
      }
      showPage(currentPage, true);
    });

    showPage(1, false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
