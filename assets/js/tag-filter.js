(() => {
  const field = document.querySelector("#tag-query");
  if (!field) return;
  const tagList = document.querySelector("#tag-list");
  const sortSelect = document.querySelector("#tag-sort");
  const rankedList = document.querySelector("#tag-ranked");
  let orderCounter = 0;
  const groups = Array.from(document.querySelectorAll("#tag-list section"), section => {
    const list = section.querySelector("ul");
    const entries = Array.from(section.querySelectorAll("li"), item => {
      const link = item.querySelector("a");
      const label = link && link.firstElementChild ? link.firstElementChild.textContent : "";
      const slug = link ? link.dataset.tag || "" : "";
      const countVal = Number.parseInt(item.dataset.count || "", 10);
      return {
        item,
        link,
        order: orderCounter++,
        count: Number.isFinite(countVal) ? countVal : 0,
        sortName: String(item.dataset.name || label).toLowerCase(),
        name: [label, slug].join(" ").toLowerCase()
      };
    });
    return { section, list, entries };
  });
  const rankedEntries = groups.flatMap(g => g.entries).slice().sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    const cmp = a.sortName.localeCompare(b.sortName);
    return cmp !== 0 ? cmp : a.order - b.order;
  });

  const browse = document.querySelectorAll("[data-tag-browse]");
  const count = document.querySelector("#tag-count");
  const emptyBox = document.querySelector("#tag-empty");
  const emptyMsg = document.querySelector("#tag-empty-msg");
  const clearBtn = document.querySelector("#tag-clear");
  const topicFilter = field.closest(".topic-filter");
  const totalTags = rankedEntries.length;
  const STATUS_DEBOUNCE_MS = 250;
  let placedMode = "alpha";
  let statusTimer = 0;
  let wasFiltered = false;

  // Debounced so that screen readers announce the settled result, not every keystroke.
  function setStatus(message, immediate) {
    if (!count) return;
    clearTimeout(statusTimer);
    if (immediate) {
      count.textContent = message;
    } else {
      statusTimer = setTimeout(() => { count.textContent = message; }, STATUS_DEBOUNCE_MS);
    }
  }

  function currentSort() {
    if (sortSelect && rankedList && sortSelect.value === "count") return "count";
    return "alpha";
  }

  function appendBatch(parent, items) {
    if (typeof document.createDocumentFragment === "function") {
      const frag = document.createDocumentFragment();
      for (const node of items) frag.appendChild(node);
      parent.appendChild(frag);
    } else {
      for (const node of items) parent.appendChild(node);
    }
  }

  function placeItems(mode) {
    if (!rankedList || mode === placedMode) return;
    if (mode === "count") {
      appendBatch(rankedList, rankedEntries.map(entry => entry.item));
    } else {
      for (const { list, entries } of groups) {
        if (!list) continue;
        appendBatch(list, entries.map(entry => entry.item));
      }
    }
    placedMode = mode;
  }

  function syncUrl(raw, mode) {
    try {
      const url = new URL(location.href);
      url.searchParams.delete("q");
      url.searchParams.delete("sort");
      if (raw) url.searchParams.set("q", raw);
      if (mode === "count") url.searchParams.set("sort", "count");
      if (url.href !== location.href && typeof history !== "undefined" && typeof history.replaceState === "function") {
        history.replaceState(null, "", url.href);
      }
    } catch (_) {
      // Ignore restricted history contexts.
    }
  }

  function filterTags(fromUser = false) {
    const raw = field.value.trim();
    const query = raw.toLowerCase();
    const words = query ? query.split(/\s+/).filter(Boolean) : [];
    const matchesTag = name => words.length === 0 || words.every(word => name.includes(word));
    const mode = currentSort();
    placeItems(mode);

    let matches = 0;
    if (mode === "count" && rankedList) {
      if (tagList) tagList.hidden = true;
      for (const { section } of groups) section.hidden = true;
      for (const { item, name } of rankedEntries) {
        item.hidden = !matchesTag(name);
        if (!item.hidden) matches++;
      }
      rankedList.hidden = matches === 0;
    } else {
      if (rankedList) rankedList.hidden = true;
      if (tagList) tagList.hidden = false;
      for (const { section, entries } of groups) {
        let visible = 0;
        for (const { item, name } of entries) {
          item.hidden = !matchesTag(name);
          if (!item.hidden) visible++;
        }
        section.hidden = visible === 0;
        matches += visible;
      }
    }

    browse.forEach(el => {
      const isJump = Boolean(el.classList && el.classList.contains("topic-jump"));
      el.hidden = Boolean(query) || (isJump && mode === "count");
    });

    const noMatch = Boolean(query) && matches === 0;
    if (emptyBox) {
      emptyBox.hidden = !noMatch;
      if (emptyMsg) {
        emptyMsg.textContent = noMatch ? "No tags match “" + raw + "”." : "";
      }
    }
    let message = "";
    if (query) {
      wasFiltered = true;
      message = matches === 0 ? "No matching tags" :
        matches === 1 ? "1 matching tag" : matches + " matching tags";
    } else if (mode === "count") {
      message = "Sorted by most entries";
    } else if (wasFiltered) {
      message = totalTags === 1 ? "Showing 1 tag" : "Showing all " + totalTags + " tags";
    }
    setStatus(message, !fromUser);
    if (fromUser) syncUrl(raw, mode);
  }

  function firstVisibleLink() {
    if (currentSort() === "count" && rankedList) {
      for (const { item, link } of rankedEntries) {
        if (!item.hidden && link) return link;
      }
      return null;
    }
    for (const { section, entries } of groups) {
      if (section.hidden) continue;
      for (const { item, link } of entries) {
        if (!item.hidden && link) return link;
      }
    }
    return null;
  }

  try {
    const params = new URLSearchParams(location.search);
    if (!field.value) {
      const initial = params.get("q");
      if (initial) field.value = initial;
    }
    if (sortSelect && rankedList) {
      const initialSort = (params.get("sort") || "").trim().toLowerCase();
      if (initialSort === "count") sortSelect.value = "count";
    }
  } catch (_) {
    // Ignore malformed query string.
  }

  field.addEventListener("input", () => filterTags(true));
  if (sortSelect) {
    sortSelect.addEventListener("change", () => filterTags(true));
  }
  field.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape" && field.value) {
      event.preventDefault();
      field.value = "";
      filterTags(true);
    } else if (event.key === "ArrowDown") {
      const first = firstVisibleLink();
      if (first) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      field.value = "";
      filterTags(true);
      field.focus();
    });
  }
  if (topicFilter) topicFilter.hidden = false;
  window.addEventListener("pageshow", event => { if (event.persisted) filterTags(false); });
  filterTags(false);
})();
