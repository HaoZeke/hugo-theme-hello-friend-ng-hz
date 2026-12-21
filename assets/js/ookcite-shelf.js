(() => {
  function initShelf(root) {
    if (!root || root.dataset.ookShelfReady === "1") return;
    const controls = root.querySelector("[data-ook-shelf-controls]");
    const list = root.querySelector("[data-ook-shelf-list]");
    if (!controls || !list) return;
    root.dataset.ookShelfReady = "1";

    const input = controls.querySelector("[data-ook-shelf-filter]");
    const sortSelect = controls.querySelector("[data-ook-shelf-sort]");
    const countEl = controls.querySelector("[data-ook-shelf-count]");
    const emptyBox = root.querySelector("[data-ook-shelf-empty]");
    const emptyMsg = root.querySelector("[data-ook-shelf-empty-msg]");
    const clearBtn = root.querySelector("[data-ook-shelf-clear]");

    const entries = Array.from(list.querySelectorAll("[data-ook-shelf-item]"), (el, idx) => ({
      el,
      order: Number.parseInt(el.dataset.order || "", 10) || idx,
      year: Number.parseInt(el.dataset.year || "", 10) || 0,
      title: String(el.dataset.title || "").toLowerCase(),
      search: String(el.dataset.search || "").toLowerCase(),
    }));
    if (entries.length < 2) return;

    function sortEntries(mode) {
      const sorted = entries.slice();
      if (mode === "year-desc") {
        sorted.sort((a, b) => {
          const aHas = a.year > 0;
          const bHas = b.year > 0;
          if (aHas !== bHas) return aHas ? -1 : 1;
          if (a.year !== b.year) return b.year - a.year;
          const t = a.title.localeCompare(b.title);
          return t !== 0 ? t : a.order - b.order;
        });
      } else if (mode === "year-asc") {
        sorted.sort((a, b) => {
          const aHas = a.year > 0;
          const bHas = b.year > 0;
          if (aHas !== bHas) return aHas ? -1 : 1;
          if (a.year !== b.year) return a.year - b.year;
          const t = a.title.localeCompare(b.title);
          return t !== 0 ? t : a.order - b.order;
        });
      } else if (mode === "title-asc") {
        sorted.sort((a, b) => {
          const t = a.title.localeCompare(b.title);
          return t !== 0 ? t : a.order - b.order;
        });
      } else {
        sorted.sort((a, b) => a.order - b.order);
      }

      if (typeof document.createDocumentFragment === "function") {
        const frag = document.createDocumentFragment();
        for (const entry of sorted) frag.appendChild(entry.el);
        list.appendChild(frag);
      } else {
        for (const entry of sorted) list.appendChild(entry.el);
      }
      return sorted;
    }

    function apply() {
      const raw = input ? input.value.trim() : "";
      const tokens = raw ? raw.toLowerCase().split(/\s+/).filter(Boolean) : [];
      const mode = sortSelect ? sortSelect.value : "order";
      const ordered = sortEntries(mode);

      let visible = 0;
      for (const entry of ordered) {
        const matched = !tokens.length || tokens.every(tok => entry.search.includes(tok));
        entry.el.hidden = !matched;
        if (matched) visible += 1;
      }

      const noMatch = Boolean(raw) && visible === 0;
      if (emptyBox) {
        emptyBox.hidden = !noMatch;
        if (emptyMsg) {
          emptyMsg.textContent = noMatch ? "No works match “" + raw + "”." : "";
        }
      }

      if (countEl) {
        const total = entries.length;
        if (raw) {
          countEl.textContent = visible === 0 ? "No matching works" : visible + " of " + total + " works";
        } else if (mode !== "order" && sortSelect && sortSelect.selectedOptions && sortSelect.selectedOptions[0]) {
          countEl.textContent = total + " works · " + sortSelect.selectedOptions[0].textContent;
        } else {
          countEl.textContent = total + " works";
        }
      }
    }

    if (input) {
      input.addEventListener("input", apply);
      input.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === "Escape" && input.value) {
          event.preventDefault();
          input.value = "";
          apply();
        } else if (event.key === "ArrowDown") {
          const firstVisible = Array.from(list.children).find(el => !el.hidden);
          const link = firstVisible ? firstVisible.querySelector(".ook-shelf__item-title a, a") : null;
          if (link && typeof link.focus === "function") {
            event.preventDefault();
            link.focus();
          }
        }
      });
    }

    if (sortSelect) {
      sortSelect.addEventListener("change", apply);
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        if (input) input.value = "";
        apply();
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
        if (event && event.persisted) apply();
      });
    }

    controls.hidden = false;
    apply();
  }

  function initAll() {
    for (const root of document.querySelectorAll("[data-ook-shelf]")) {
      initShelf(root);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll, { once: true });
  } else {
    initAll();
  }
})();
