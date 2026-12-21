(() => {
  const field = document.querySelector("#tag-query");
  if (!field) return;
  const groups = Array.from(document.querySelectorAll("#tag-list section"), section => ({
    section,
    entries: Array.from(section.querySelectorAll("li"), item => {
      const link = item.querySelector("a");
      const label = link && link.firstElementChild ? link.firstElementChild.textContent : "";
      const slug = link ? link.dataset.tag || "" : "";
      return { item, link, name: [label, slug].join(" ").toLowerCase() };
    })
  }));
  const browse = document.querySelectorAll("[data-tag-browse]");
  const count = document.querySelector("#tag-count");
  const emptyBox = document.querySelector("#tag-empty");
  const emptyMsg = document.querySelector("#tag-empty-msg");
  const clearBtn = document.querySelector("#tag-clear");
  const topicFilter = field.closest(".topic-filter");

  function syncUrl(raw) {
    try {
      const url = new URL(location.href);
      if (raw) url.searchParams.set("q", raw);
      else url.searchParams.delete("q");
      if (url.href !== location.href && typeof history !== "undefined" && typeof history.replaceState === "function") {
        history.replaceState(null, "", url.href);
      }
    } catch (_) {
      // Ignore restricted history contexts.
    }
  }

  function filterTags(shouldSyncUrl = false) {
    const raw = field.value.trim();
    const query = raw.toLowerCase();
    let matches = 0;
    for (const { section, entries } of groups) {
      let visible = 0;
      for (const { item, name } of entries) {
        item.hidden = !name.includes(query);
        if (!item.hidden) visible++;
      }
      section.hidden = visible === 0;
      matches += visible;
    }
    browse.forEach(el => { el.hidden = Boolean(query); });
    const noMatch = Boolean(query) && matches === 0;
    if (emptyBox) {
      emptyBox.hidden = !noMatch;
      if (emptyMsg) {
        emptyMsg.textContent = noMatch ? "No tags match “" + raw + "”." : "";
      }
    }
    if (count) {
      count.textContent = !query ? "" : matches === 0 ? "No matching tags" :
        matches === 1 ? "1 matching tag" : matches + " matching tags";
    }
    if (shouldSyncUrl) syncUrl(raw);
  }

  function firstVisibleLink() {
    for (const { section, entries } of groups) {
      if (section.hidden) continue;
      for (const { item, link } of entries) {
        if (!item.hidden && link) return link;
      }
    }
    return null;
  }

  if (!field.value) {
    try {
      const initial = new URLSearchParams(location.search).get("q");
      if (initial) field.value = initial;
    } catch (_) {
      // Ignore malformed query string.
    }
  }

  field.addEventListener("input", () => filterTags(true));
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
