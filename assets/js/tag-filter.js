(() => {
  const field = document.querySelector("#tag-query");
  if (!field) return;
  const groups = Array.from(document.querySelectorAll("#tag-list section"), section => ({
    section,
    entries: Array.from(section.querySelectorAll("li"), item => {
      const link = item.querySelector("a");
      const label = link && link.firstElementChild ? link.firstElementChild.textContent : "";
      const slug = link ? link.dataset.tag || "" : "";
      return { item, name: [label, slug].join(" ").toLowerCase() };
    })
  }));
  const browse = document.querySelectorAll("[data-tag-browse]");
  const count = document.querySelector("#tag-count");
  const topicFilter = field.closest(".topic-filter");
  const totalTags = groups.reduce((sum, g) => sum + g.entries.length, 0);
  const STATUS_DEBOUNCE_MS = 250;
  let wasFiltered = false;
  let statusTimer = 0;

  function setStatus(message, immediate, onDone) {
    if (!count) return;
    clearTimeout(statusTimer);
    if (immediate) {
      count.textContent = message;
      if (onDone) onDone();
    } else {
      statusTimer = setTimeout(() => {
        count.textContent = message;
        if (onDone) onDone();
      }, STATUS_DEBOUNCE_MS);
    }
  }

  function filterTags(immediate = false) {
    const query = field.value.trim().toLowerCase();
    const filtering = Boolean(query);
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
    browse.forEach(el => { el.hidden = filtering; });
    if (count) {
      if (filtering) {
        wasFiltered = true;
        const message = matches === 0
          ? "No matching tags"
          : matches === 1
            ? "1 matching tag"
            : matches + " matching tags";
        setStatus(message, immediate);
      } else if (wasFiltered) {
        const message = totalTags === 1
          ? "Showing 1 tag"
          : `Showing all ${totalTags} tags`;
        setStatus(message, immediate, () => {
          wasFiltered = false;
        });
      } else {
        setStatus("", immediate);
      }
    }
  }

  field.addEventListener("input", () => filterTags(false));
  field.addEventListener("keydown", event => {
    if (event.key === "Escape" && field.value) {
      event.preventDefault();
      field.value = "";
      filterTags(false);
    }
  });
  if (topicFilter) topicFilter.hidden = false;
  window.addEventListener("pageshow", event => { if (event.persisted) filterTags(true); });
  filterTags(true);
})();
