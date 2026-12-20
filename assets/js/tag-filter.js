(() => {
  const field = document.querySelector("#tag-query");
  if (!field) return;
  const groups = Array.from(document.querySelectorAll("#tag-list section"), section => ({
    section,
    entries: Array.from(section.querySelectorAll("li"), item => {
      const link = item.querySelector("a");
      return { item, name: [link.firstElementChild.textContent, link.dataset.tag].join(" ").toLowerCase() };
    })
  }));
  const browse = document.querySelectorAll("[data-tag-browse]");
  const count = document.querySelector("#tag-count");

  function filterTags() {
    const query = field.value.trim().toLowerCase();
    let matches = 0;
    for (const {section, entries} of groups) {
      let visible = 0;
      for (const {item, name} of entries) {
        item.hidden = !name.includes(query);
        if (!item.hidden) visible++;
      }
      section.hidden = visible === 0;
      matches += visible;
    }
    browse.forEach(el => { el.hidden = Boolean(query); });
    count.textContent = !query ? "" : matches === 0 ? "No matching tags" :
      matches === 1 ? "1 matching tag" : matches + " matching tags";
  }
  field.addEventListener("input", filterTags);
  field.closest(".topic-filter").hidden = false;
  window.addEventListener("pageshow", filterTags);
  filterTags();
})();
