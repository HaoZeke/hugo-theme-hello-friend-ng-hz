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

  function filterTags() {
    const query = field.value.trim().toLowerCase();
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
    if (count) {
      count.textContent = !query ? "" : matches === 0 ? "No matching tags" :
        matches === 1 ? "1 matching tag" : matches + " matching tags";
    }
  }
  field.addEventListener("input", filterTags);
  if (topicFilter) topicFilter.hidden = false;
  window.addEventListener("pageshow", event => { if (event.persisted) filterTags(); });
  filterTags();
})();
