(() => {
  const bar = document.querySelector("[data-archive-filter]");
  if (!bar) return;

  if (document.querySelector(".navPagi, .pagination, .pagelist, [data-paginate]")) {
    bar.hidden = true;
    return;
  }

  const root = bar.closest("main") || document;
  const entries = Array.from(root.querySelectorAll(".archive-entry"));
  const years = Array.from(root.querySelectorAll(".archive-year"));
  if (entries.length < 2 || !years.length) return;
  const chips = Array.from(bar.querySelectorAll("[data-filter-kind]"));
  const input = bar.querySelector("[data-archive-filter-input]");
  const status = bar.querySelector("[data-archive-filter-status]");
  const empty = root.querySelector("[data-archive-filter-empty]");

  const hasCode = entries.some((el) => el.dataset.hasCode === "true");
  const hasSeries = entries.some((el) => el.dataset.inSeries === "true");

  for (const chip of chips) {
    const kind = chip.dataset.filterKind;
    if (kind === "code") chip.hidden = !hasCode;
    if (kind === "series") chip.hidden = !hasSeries;
  }

  bar.hidden = false;

  let activeKind = "all";

  function applyFilter() {
    const rawQuery = input ? input.value.trim().toLowerCase() : "";
    const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];
    const filtering = activeKind !== "all" || tokens.length > 0;

    let visibleTotal = 0;

    for (const yearEl of years) {
      const yearEntries = Array.from(yearEl.querySelectorAll(".archive-entry"));
      let visibleInYear = 0;

      for (const entry of yearEntries) {
        let match = true;
        if (activeKind === "code" && entry.dataset.hasCode !== "true") {
          match = false;
        } else if (activeKind === "series" && entry.dataset.inSeries !== "true") {
          match = false;
        }
        if (match && tokens.length > 0) {
          const hay = entry.dataset.filterText || "";
          for (const tok of tokens) {
            if (!hay.includes(tok)) {
              match = false;
              break;
            }
          }
        }
        entry.hidden = !match;
        if (match) {
          visibleInYear += 1;
          visibleTotal += 1;
        }
      }

      yearEl.hidden = visibleInYear === 0;
      const countEl = yearEl.querySelector(".archive-year__count");
      if (countEl) {
        const total = countEl.dataset.yearTotal || String(yearEntries.length);
        countEl.textContent = filtering ? `(${visibleInYear}/${total})` : `(${total})`;
      }
    }

    if (empty) {
      empty.hidden = visibleTotal > 0;
    }

    if (status) {
      if (!filtering) {
        status.textContent = "";
      } else if (visibleTotal === 0) {
        status.textContent = "No matches";
      } else {
        status.textContent = `Showing ${visibleTotal} of ${entries.length}`;
      }
    }
  }

  for (const chip of chips) {
    chip.addEventListener("click", () => {
      activeKind = chip.dataset.filterKind || "all";
      for (const c of chips) {
        c.setAttribute("aria-pressed", String(c === chip));
      }
      applyFilter();
    });
  }

  if (input) {
    input.addEventListener("input", applyFilter);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && input.value) {
        event.preventDefault();
        input.value = "";
        applyFilter();
      }
    });
  }
})();
