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

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initTableScroll);
  } else {
    initTableScroll();
  }
})();
