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
    if (!userToggled) toc.open = wideQuery.matches;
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
    if (toc.scrollHeight <= toc.clientHeight) return;
    const tocRect = toc.getBoundingClientRect();
    const linkRect = link.getBoundingClientRect();
    let targetTop = null;
    if (linkRect.top < tocRect.top) {
      targetTop = toc.scrollTop + (linkRect.top - tocRect.top);
    } else if (linkRect.bottom > tocRect.bottom) {
      targetTop = toc.scrollTop + (linkRect.bottom - tocRect.bottom);
    }
    if (targetTop === null) return;
    const maxTop = Math.max(0, toc.scrollHeight - toc.clientHeight);
    const clamped = Math.min(maxTop, Math.max(0, targetTop));
    if (typeof toc.scrollTo === "function") {
      toc.scrollTo({ top: clamped, behavior: reduceMotion() ? "auto" : "smooth" });
    } else {
      toc.scrollTop = clamped;
    }
  }

  function setActive(id) {
    const nextId = id || null;
    if (nextId === activeId) return;
    activeId = nextId;
    for (const item of entries) {
      const current = nextId !== null && item.id === nextId;
      item.link.classList.toggle("is-active", current);
      if (current) {
        item.link.setAttribute("aria-current", "location");
        scrollTocLinkIntoView(item.link);
      } else {
        item.link.removeAttribute("aria-current");
      }
    }
  }

  const lastRects = new Map();

  function pickTopmostPassed(useLiveFallback = false) {
    const offset = 120;
    let current = null;
    for (const item of entries) {
      const rect = lastRects.get(item.id) || (useLiveFallback ? item.target.getBoundingClientRect() : null);
      if (!rect) continue;
      if (rect.top <= offset) {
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
          lastRects.set(record.target.id, record.boundingClientRect);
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
        pickTopmostPassed(false);
      },
      { rootMargin: "0px 0px -70% 0px", threshold: 0 },
    );
    for (const item of entries) observer.observe(item.target);
  }

  pickTopmostPassed(true);
  window.addEventListener("hashchange", () => {
    let hash = "";
    try {
      hash = location.hash ? decodeURIComponent(location.hash.slice(1)) : "";
    } catch {
      return;
    }
    if (entries.some(item => item.id === hash)) setActive(hash);
  });
})();
