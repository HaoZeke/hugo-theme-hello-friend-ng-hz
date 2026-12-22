(() => {
  const VALID_SORTS = new Set([
    "downloads",
    "stars",
    "citations",
    "views",
    "code",
    "dependents",
    "openssf",
    "fair",
    "prs",
    "reviews",
    "commits",
    "name"
  ]);

  function compareItems(a, b, sortBy) {
    const nameA = a.dataset.name || "";
    const nameB = b.dataset.name || "";
    if (sortBy === "name") {
      return nameA.localeCompare(nameB);
    }
    const valA = Number.parseFloat(a.dataset[sortBy] ?? "-1");
    const valB = Number.parseFloat(b.dataset[sortBy] ?? "-1");
    const numA = Number.isFinite(valA) ? valA : -1;
    const numB = Number.isFinite(valB) ? valB : -1;
    if (numB !== numA) return numB - numA;
    return nameA.localeCompare(nameB);
  }

  function initRollup(root, syncUrl) {
    if (!root || root.dataset.meerkatReady === "1") return;
    const controls = root.querySelector("[data-meerkat-controls]");
    const list = root.querySelector("[data-meerkat-list]");
    if (!controls || !list) return;

    const items = Array.from(list.children).filter(
      el => el.nodeType === 1 && el.matches("[data-meerkat-item]")
    );
    if (items.length < 2) return;

    root.dataset.meerkatReady = "1";
    controls.hidden = false;

    const input = controls.querySelector("[data-meerkat-filter]");
    const sortSelect = controls.querySelector("[data-meerkat-sort]");
    const countEl = controls.querySelector("[data-meerkat-count]");
    const catButtons = Array.from(controls.querySelectorAll("[data-meerkat-cat]"));
    const emptyBox = root.querySelector("[data-meerkat-empty]");
    const emptyMsg = root.querySelector("[data-meerkat-empty-msg]");
    const clearBtn = root.querySelector("[data-meerkat-clear]");

    const validCats = new Set(catButtons.map(btn => btn.dataset.meerkatCat || ""));
    const validSortOptions = new Set(
      sortSelect
        ? Array.from(sortSelect.options || []).map(opt => String(opt.value || "").trim().toLowerCase())
        : []
    );

    const rawDefaultSort = String(root.dataset.defaultSort || "downloads").trim().toLowerCase();
    const defaultSort = validSortOptions.has(rawDefaultSort)
      ? rawDefaultSort
      : validSortOptions.has("downloads")
        ? "downloads"
        : (Array.from(validSortOptions)[0] || "downloads");
    const itemNoun = String(root.dataset.itemNoun || "projects").trim() || "projects";

    let activeCat = "";
    let activeSort = defaultSort;

    function updateUrl(query, cat, sort) {
      if (!syncUrl) return;
      try {
        const url = new URL(location.href);
        if (query) url.searchParams.set("q", query);
        else url.searchParams.delete("q");
        if (cat) url.searchParams.set("cat", cat);
        else url.searchParams.delete("cat");
        if (sort && sort !== defaultSort) url.searchParams.set("sort", sort);
        else url.searchParams.delete("sort");
        if (url.href !== location.href && typeof history !== "undefined" && typeof history.replaceState === "function") {
          history.replaceState(null, "", url);
        }
      } catch (_) {
        // Ignore restricted history contexts.
      }
    }

    function setCategory(nextCat) {
      const normalized = validCats.has(nextCat) ? nextCat : "";
      activeCat = normalized;
      for (const btn of catButtons) {
        const isSelected = (btn.dataset.meerkatCat || "") === activeCat;
        btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
      }
    }

    function apply(shouldSyncUrl) {
      const rawQuery = input ? input.value.trim() : "";
      const words = rawQuery ? rawQuery.toLowerCase().split(/\s+/).filter(Boolean) : [];
      const sortKey = VALID_SORTS.has(activeSort) && validSortOptions.has(activeSort) ? activeSort : defaultSort;

      const sorted = items.slice().sort((a, b) => compareItems(a, b, sortKey));
      const frag = document.createDocumentFragment();
      let visible = 0;

      for (const item of sorted) {
        const catMatch = !activeCat || (item.dataset.category || "") === activeCat;
        const haystack = item.dataset.search || item.dataset.name || "";
        const textMatch = words.length === 0 || words.every(w => haystack.includes(w));
        const match = catMatch && textMatch;
        item.hidden = !match;
        if (match) visible += 1;
        frag.appendChild(item);
      }
      list.replaceChildren(frag);

      const isFiltered = Boolean(rawQuery || activeCat);
      if (countEl) {
        if (isFiltered) {
          countEl.textContent = `${visible} of ${items.length} ${itemNoun}`;
        } else if (sortKey !== defaultSort && sortSelect && sortSelect.selectedOptions && sortSelect.selectedOptions[0]) {
          countEl.textContent = `${items.length} ${itemNoun} · sorted by ${sortSelect.selectedOptions[0].textContent.trim()}`;
        } else {
          countEl.textContent = "";
        }
      }

      if (emptyBox) {
        emptyBox.hidden = !isFiltered || visible > 0;
        if (emptyMsg && !emptyBox.hidden) {
          const catLabel = activeCat
            ? ((catButtons.find(b => (b.dataset.meerkatCat || "") === activeCat)?.dataset.meerkatCatLabel) || activeCat)
            : "";
          if (rawQuery && catLabel) {
            emptyMsg.textContent = `No ${itemNoun} in “${catLabel}” match “${rawQuery}”.`;
          } else if (rawQuery) {
            emptyMsg.textContent = `No ${itemNoun} match “${rawQuery}”.`;
          } else {
            emptyMsg.textContent = `No ${itemNoun} in “${catLabel}”.`;
          }
        }
      }

      if (shouldSyncUrl) updateUrl(rawQuery, activeCat, sortKey);
    }

    if (syncUrl && typeof URLSearchParams === "function") {
      try {
        const params = new URLSearchParams(location.search);
        const initQ = (params.get("q") || "").trim();
        const initCat = (params.get("cat") || "").trim().toLowerCase();
        const initSort = (params.get("sort") || "").trim().toLowerCase();
        if (input && initQ) input.value = initQ;
        if (initCat && validCats.has(initCat)) setCategory(initCat);
        if (initSort && VALID_SORTS.has(initSort) && validSortOptions.has(initSort)) {
          activeSort = initSort;
          if (sortSelect) sortSelect.value = initSort;
        }
      } catch (_) {
        // Ignore malformed URLs.
      }
    }

    if (input) {
      input.addEventListener("input", () => apply(true));
      input.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === "Escape") {
          if (input.value) {
            event.preventDefault();
            input.value = "";
            apply(true);
          } else if (activeCat) {
            event.preventDefault();
            setCategory("");
            apply(true);
          }
        } else if (event.key === "ArrowDown") {
          const firstVisible = Array.from(list.children).find(el => !el.hidden);
          const link = firstVisible ? firstVisible.querySelector(".meerkat-project__name a, a") : null;
          if (link && typeof link.focus === "function") {
            event.preventDefault();
            link.focus();
          }
        }
      });
    }

    if (sortSelect) {
      sortSelect.addEventListener("change", () => {
        const next = String(sortSelect.value || "").trim().toLowerCase();
        activeSort = validSortOptions.has(next) ? next : defaultSort;
        apply(true);
      });
    }

    for (const btn of catButtons) {
      btn.addEventListener("click", () => {
        const next = btn.dataset.meerkatCat || "";
        setCategory(next === activeCat ? "" : next);
        apply(true);
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        if (input) input.value = "";
        setCategory("");
        apply(true);
        if (input && typeof input.focus === "function") {
          try {
            input.focus({ preventScroll: true });
          } catch (_) {
            input.focus();
          }
        }
      });
    }

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pageshow", event => {
        if (event && event.persisted) apply(false);
      });
    }

    apply(false);
  }

  function boot() {
    const rollups = Array.from(document.querySelectorAll("[data-meerkat-rollup]"));
    const primaryRollups = rollups.filter(el => el.dataset.meerkatEmbedded !== "1");
    const syncTarget = primaryRollups.length === 1 ? primaryRollups[0] : null;
    for (const root of rollups) {
      initRollup(root, root === syncTarget);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
