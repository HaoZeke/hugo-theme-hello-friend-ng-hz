// Sticky TOC scrollspy: highlights the active heading in #toc via IntersectionObserver.
(() => {
  const toc = document.getElementById("toc");
  if (!toc) return;
  const nav = toc.querySelector("#TableOfContents");
  if (!nav) return;

  const wideQuery = window.matchMedia("(min-width: 75rem)");
  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Open the margin TOC automatically on wide viewports unless the reader closed it.
  let userToggled = false;
  const summary = toc.querySelector("summary");
  if (summary) {
    summary.addEventListener("click", () => { userToggled = true; });
  }
  const syncOpenState = () => {
    if (!userToggled && wideQuery.matches) toc.open = true;
  };
  syncOpenState();
  wideQuery.addEventListener("change", syncOpenState);

  const entries = [];
  for (const link of nav.querySelectorAll('a[href^="#"]')) {
    const raw = link.getAttribute("href");
    if (!raw || raw.length < 2) continue;
    let id;
    try {
      id = decodeURIComponent(raw.slice(1));
    } catch {
      continue;
    }
    const target = document.getElementById(id);
    if (target) entries.push({ id, link, target });
  }
  if (!entries.length) return;

  let activeId = null;

  function scrollTocLinkIntoView(link) {
    if (!toc.open || !wideQuery.matches) return;
    const scroller = nav.scrollHeight > nav.clientHeight ? nav : toc;
    if (scroller.scrollHeight <= scroller.clientHeight) return;
    const sRect = scroller.getBoundingClientRect();
    const lRect = link.getBoundingClientRect();
    const pad = 16;
    let nextTop = null;
    if (lRect.top < sRect.top + pad) {
      nextTop = scroller.scrollTop + (lRect.top - sRect.top) - pad;
    } else if (lRect.bottom > sRect.bottom - pad) {
      nextTop = scroller.scrollTop + (lRect.bottom - sRect.bottom) + pad;
    }
    if (nextTop === null) return;
    const clamped = Math.max(0, nextTop);
    if (typeof scroller.scrollTo === "function") {
      scroller.scrollTo({
        top: clamped,
        behavior: reduceMotion() ? "auto" : "smooth",
      });
    } else {
      scroller.scrollTop = clamped;
    }
  }

  function setActive(id) {
    if (!id || id === activeId) return;
    activeId = id;
    for (const item of entries) {
      const current = item.id === id;
      item.link.classList.toggle("is-active", current);
      if (current) {
        item.link.setAttribute("aria-current", "location");
        scrollTocLinkIntoView(item.link);
      } else {
        item.link.removeAttribute("aria-current");
      }
    }
  }

  function pickTopmostPassed() {
    const offset = 120;
    let current = entries[0].id;
    for (const item of entries) {
      if (item.target.getBoundingClientRect().top <= offset) {
        current = item.id;
      } else {
        break;
      }
    }
    setActive(current);
  }

  if (typeof IntersectionObserver === "function") {
    const visible = new Set();
    const observer = new IntersectionObserver(
      records => {
        for (const record of records) {
          if (record.isIntersecting) visible.add(record.target.id);
          else visible.delete(record.target.id);
        }
        if (visible.size > 0) {
          const first = entries.find(item => visible.has(item.id));
          if (first) {
            setActive(first.id);
            return;
          }
        }
        pickTopmostPassed();
      },
      { rootMargin: "0px 0px -70% 0px", threshold: 0 },
    );
    for (const item of entries) observer.observe(item.target);
  }

  pickTopmostPassed();
  window.addEventListener("hashchange", () => {
    if (!location.hash) return;
    let hash = "";
    try {
      hash = decodeURIComponent(location.hash.slice(1));
    } catch {
      return;
    }
    if (entries.some(item => item.id === hash)) setActive(hash);
  });
})();
