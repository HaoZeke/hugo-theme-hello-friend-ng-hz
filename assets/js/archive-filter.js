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

  const msgNoMatches = (status && status.dataset.msgNoMatches) || "No matches";
  const msgShowing = (status && status.dataset.msgShowing) || "Showing {visible} of {total}";
  const msgAll = (status && status.dataset.msgAll) || "Showing all {total} entries";

  const hasCode = entries.some((el) => el.dataset.hasCode === "true");
  const hasSeries = entries.some((el) => el.dataset.inSeries === "true");

  for (const chip of chips) {
    const kind = chip.dataset.filterKind;
    if (kind === "code") chip.hidden = !hasCode;
    if (kind === "series") chip.hidden = !hasSeries;
  }
  // "All" on its own would be a button that does nothing.
  const group = bar.querySelector(".archive-filter__chips");
  if (group) group.hidden = !hasCode && !hasSeries;

  bar.hidden = false;

  const STATUS_DEBOUNCE_MS = 250;
  let activeKind = "all";
  let wasFiltering = false;
  let statusTimer = 0;

  function setStatus(message, immediate, onDone) {
    if (!status) return;
    clearTimeout(statusTimer);
    if (immediate) {
      status.textContent = message;
      if (onDone) onDone();
    } else {
      statusTimer = setTimeout(() => {
        status.textContent = message;
        if (onDone) onDone();
      }, STATUS_DEBOUNCE_MS);
    }
  }

  function applyFilter(immediate = false) {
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
          const hay = (entry.dataset.filterText || entry.textContent || "").toLowerCase();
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
      if (filtering) {
        wasFiltering = true;
        const message = visibleTotal === 0
          ? msgNoMatches
          : msgShowing
              .replace("{visible}", String(visibleTotal))
              .replace("{total}", String(entries.length));
        setStatus(message, immediate);
      } else if (wasFiltering) {
        const message = msgAll.replace("{total}", String(entries.length));
        setStatus(message, immediate, () => {
          wasFiltering = false;
        });
      } else {
        setStatus("", immediate);
      }
    }
  }

  for (const chip of chips) {
    chip.addEventListener("click", () => {
      activeKind = chip.dataset.filterKind || "all";
      for (const c of chips) {
        c.setAttribute("aria-pressed", String(c === chip));
      }
      applyFilter(false);
    });
  }

  if (input) {
    input.addEventListener("input", () => applyFilter(false));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && input.value) {
        event.preventDefault();
        input.value = "";
        applyFilter(false);
      }
    });
  }

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) applyFilter(true);
  });

  applyFilter(true);
})();
