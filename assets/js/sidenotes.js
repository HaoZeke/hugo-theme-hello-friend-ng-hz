(() => {
  const notes = [...document.querySelectorAll("details.sidenote")];
  if (!notes.length) return;

  const mq = matchMedia("(min-width: 75rem)");
  const defaults = new Map(notes.map(el => [el, el.hasAttribute("open")]));
  const userToggled = new WeakSet();

  for (const el of notes) {
    const summary = el.querySelector("summary");
    if (summary) {
      summary.addEventListener("click", () => {
        userToggled.add(el);
      });
    }
  }

  function sync(matches) {
    for (const el of notes) {
      if (userToggled.has(el)) continue;
      el.open = matches ? true : Boolean(defaults.get(el));
    }
  }

  sync(mq.matches);
  mq.addEventListener("change", event => sync(event.matches));
})();
