(() => {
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
    let prevButton;
    let nextButton;
    const pageButtons = [];

    const makeButton = (text, attrs) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "button";
      btn.textContent = text;
      for (const [k, v] of Object.entries(attrs)) btn.setAttribute(k, v);
      return btn;
    };

    const showPage = (page, announce = false) => {
      const start = (page - 1) * REPLIES_PER_PAGE;
      const end = start + REPLIES_PER_PAGE;

      replies.forEach((reply, index) => {
        reply.hidden = index < start || index >= end;
      });

      pageButtons.forEach((button, idx) => {
        const active = idx + 1 === page;
        button.classList.toggle("button--active", active);
        if (active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      });

      const disablePrev = page === 1;
      const disableNext = page === totalPages;
      if (disablePrev && document.activeElement === prevButton) {
        pageButtons[0].focus();
      } else if (disableNext && document.activeElement === nextButton) {
        pageButtons[totalPages - 1].focus();
      }
      prevButton.disabled = disablePrev;
      nextButton.disabled = disableNext;

      if (announce && statusRegion) {
        statusRegion.textContent = `Showing webmentions page ${page} of ${totalPages}`;
      }
    };

    const fragment = document.createDocumentFragment();
    prevButton = makeButton("← Newer", { "data-prev": "", "aria-label": "Newer webmentions" });
    nextButton = makeButton("Older →", { "data-next": "", "aria-label": "Older webmentions" });

    const pagesGroup = document.createElement("div");
    pagesGroup.className = "webmentions__pagination__pages";
    for (let i = 1; i <= totalPages; i++) {
      const btn = makeButton(String(i), { "data-page": String(i), "aria-label": `Page ${i}` });
      pageButtons.push(btn);
      pagesGroup.appendChild(btn);
    }

    fragment.append(prevButton, pagesGroup, nextButton);
    paginationControls.replaceChildren(fragment);
    paginationControls.hidden = false;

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
