(() => {
  const root = document.querySelector("[data-collections-root]");
  if (!root) return;

  const controls = root.querySelector("[data-collections-controls]");
  const list = root.querySelector("[data-collections-list]");
  if (!controls || !list) return;

  const input = controls.querySelector("[data-collections-filter]");
  const sortSelect = controls.querySelector("[data-collections-sort]");
  const countEl = controls.querySelector("[data-collections-count]");
  const emptyBox = root.querySelector("[data-collections-empty]");
  const emptyMsg = root.querySelector("[data-collections-empty-msg]");
  const clearBtn = root.querySelector("[data-collections-clear]");

  const items = Array.from(list.querySelectorAll("[data-collections-item]"));
  if (items.length < 2) return;

  const defaultSort = String(controls.dataset.defaultSort || (sortSelect ? sortSelect.value : "alpha") || "alpha");
  const singular = String(controls.dataset.singular || "collection");
  const plural = String(controls.dataset.plural || "collections");

  const validSorts = new Set(
    sortSelect
      ? Array.from(sortSelect.options || []).map(opt => String(opt.value || ""))
      : [defaultSort]
  );

  const meta = items.map((el, idx) => ({
    el,
    order: Number(el.dataset.order || idx),
    title: String(el.dataset.title || el.textContent || "").trim().toLowerCase(),
    search: String(el.dataset.search || el.textContent || "").trim().toLowerCase(),
    count: Number(el.dataset.count || 0),
    minutes: Number(el.dataset.minutes || 0),
    updated: Number(el.dataset.updated || 0),
  }));

  const currentSort = () => {
    const val = sortSelect ? String(sortSelect.value || "").trim() : defaultSort;
    return validSorts.has(val) ? val : defaultSort;
  };

  const sortLabel = () => {
    if (!sortSelect) return "";
    const selected = sortSelect.selectedOptions && sortSelect.selectedOptions[0];
    return selected ? String(selected.textContent || "").trim() : "";
  };

  const compareBy = mode => (a, b) => {
    if (mode === "entries") {
      return (b.count - a.count) || a.title.localeCompare(b.title) || (a.order - b.order);
    }
    if (mode === "reading") {
      return (b.minutes - a.minutes) || (b.count - a.count) || a.title.localeCompare(b.title) || (a.order - b.order);
    }
    if (mode === "recent") {
      return (b.updated - a.updated) || a.title.localeCompare(b.title) || (a.order - b.order);
    }
    if (mode === "alpha") {
      return a.title.localeCompare(b.title) || (a.order - b.order);
    }
    return a.order - b.order;
  };

  const syncUrl = (raw, mode) => {
    try {
      const url = new URL(location.href);
      url.searchParams.delete("q");
      url.searchParams.delete("sort");
      if (raw) url.searchParams.set("q", raw);
      if (mode && mode !== defaultSort) url.searchParams.set("sort", mode);
      if (url.href !== location.href && typeof history !== "undefined" && typeof history.replaceState === "function") {
        history.replaceState(null, "", url.href);
      }
    } catch (_) {
      // Ignore restricted history contexts.
    }
  };

  const apply = (shouldSyncUrl = false) => {
    const raw = input ? String(input.value || "").trim() : "";
    const words = raw.toLowerCase().split(/\s+/).filter(Boolean);
    const mode = currentSort();

    const ordered = meta.slice().sort(compareBy(mode));
    const frag = document.createDocumentFragment();
    let shown = 0;

    for (const item of ordered) {
      const match = !words.length || words.every(w => item.search.includes(w));
      item.el.hidden = !match;
      if (match) shown += 1;
      frag.appendChild(item.el);
    }
    list.appendChild(frag);

    const noMatch = Boolean(words.length) && shown === 0;
    if (emptyBox) {
      emptyBox.hidden = !noMatch;
      if (emptyMsg) {
        emptyMsg.textContent = noMatch ? "No " + plural + " match “" + raw + "”." : "";
      }
    }

    if (countEl) {
      const noun = items.length === 1 ? singular : plural;
      if (words.length) {
        countEl.textContent = shown === 0
          ? "No matching " + plural
          : shown + " of " + items.length + " " + plural;
      } else if (mode !== defaultSort) {
        const label = sortLabel();
        countEl.textContent = label
          ? items.length + " " + noun + " · " + label
          : items.length + " " + noun;
      } else {
        countEl.textContent = items.length + " " + noun;
      }
    }

    if (shouldSyncUrl) syncUrl(raw, mode);
  };

  try {
    const params = new URLSearchParams(location.search);
    if (input && !input.value) {
      const q = params.get("q");
      if (q) input.value = q;
    }
    if (sortSelect) {
      const s = params.get("sort");
      if (s && validSorts.has(s)) sortSelect.value = s;
    }
  } catch (_) {
    // Ignore malformed query string.
  }

  controls.hidden = false;

  if (input) {
    input.addEventListener("input", () => apply(true));
    input.addEventListener("keydown", event => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape" && input.value) {
        event.preventDefault();
        input.value = "";
        apply(true);
      } else if (event.key === "ArrowDown") {
        const firstVisible = Array.from(list.children).find(el => !el.hidden);
        const link = firstVisible ? firstVisible.querySelector("a.collection-link, a") : null;
        if (link && typeof link.focus === "function") {
          event.preventDefault();
          link.focus();
        }
      }
    });
  }

  if (sortSelect) {
    sortSelect.addEventListener("change", () => apply(true));
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      if (input) input.value = "";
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
})();
