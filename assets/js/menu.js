(() => {
  // Without scripting the links take a full row in the header.
  const menuButton = document.getElementById("toggleMenu");
  const menu = document.getElementById("menu");
  if (!menuButton || !menu) return;

  const DEFAULT_MEDIA = "(max-width: 900px)";
  const parseMediaQuery = raw => {
    const cleaned = (raw || "").trim().replace(/^["']|["']$/g, "").trim();
    if (!cleaned) return null;
    const candidate = /^\d+(?:\.\d+)?(?:px|em|rem|vw|ch)$/i.test(cleaned)
      ? `(max-width: ${cleaned})`
      : cleaned;
    if (!candidate.includes("(") || !candidate.includes(")")) return null;
    const mql = matchMedia(candidate);
    if (!mql || mql.media === "not all") return null;
    return mql;
  };

  const header = menu.closest(".header");
  const tokenWidth = getComputedStyle(document.documentElement)
    .getPropertyValue("--tabletWidth");
  const narrow =
    parseMediaQuery(menu.dataset.tabletWidth) ||
    parseMediaQuery(tokenWidth) ||
    matchMedia(DEFAULT_MEDIA);
  const setMenu = open => {
    menuButton.hidden = !narrow.matches;
    menu.hidden = narrow.matches && !open;
    menuButton.setAttribute("aria-expanded", String(narrow.matches && open));
  };

  if (header) header.classList.add("has-menu-toggle");
  setMenu(false);
  narrow.addEventListener("change", () => {
    const hadFocus = menu.contains(document.activeElement);
    setMenu(false);
    if (hadFocus && menu.hidden) menuButton.focus();
  });
  menuButton.addEventListener("click", () => setMenu(menu.hidden));
  menuButton.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "ArrowDown" && narrow.matches) {
      if (menu.hidden) setMenu(true);
      const firstLink = menu.querySelector("a[href]");
      if (firstLink && typeof firstLink.focus === "function") {
        if (typeof event.preventDefault === "function") event.preventDefault();
        firstLink.focus();
      }
    }
  });
  menu.addEventListener("keydown", event => {
    if (!narrow.matches || menu.hidden) return;
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    const links = Array.from(menu.querySelectorAll("a[href]"));
    if (!links.length) return;
    let idx = links.indexOf(document.activeElement);
    if (idx < 0 && event.target && typeof event.target.closest === "function") {
      idx = links.indexOf(event.target.closest("a[href]"));
    }
    let next = null;
    if (event.key === "Home") next = links[0];
    else if (event.key === "End") next = links[links.length - 1];
    else if (event.key === "ArrowDown") next = idx < 0 ? links[0] : links[(idx + 1) % links.length];
    else if (event.key === "ArrowUp") next = idx <= 0 ? links[links.length - 1] : links[idx - 1];
    if (next && typeof next.focus === "function") {
      if (typeof event.preventDefault === "function") event.preventDefault();
      next.focus();
    }
  });
  menu.addEventListener("click", event => {
    if (!narrow.matches || menu.hidden) return;
    const target = event.target;
    const link = target && typeof target.closest === "function" ? target.closest("a[href]") : null;
    if (!link) return;
    const rawHref = link.getAttribute("href") || "";
    if (rawHref.startsWith("#")) {
      setMenu(false);
      return;
    }
    try {
      const parsed = new URL(link.href || rawHref, location.href);
      if (parsed.origin === location.origin && parsed.pathname === location.pathname && parsed.hash) {
        setMenu(false);
      }
    } catch (_) {
      // Ignore malformed URLs.
    }
  });
  document.addEventListener("keydown", event => {
    if (!event.defaultPrevented && !event.isComposing && event.key === "Escape" && narrow.matches && !menu.hidden) {
      if (typeof event.preventDefault === "function") event.preventDefault();
      setMenu(false);
      menuButton.focus();
    }
  });
  const closeOutside = event => {
    if (narrow.matches && !menu.hidden && !menu.contains(event.target) &&
        !menuButton.contains(event.target)) setMenu(false);
  };
  document.addEventListener("click", closeOutside, { passive: true });
  document.addEventListener("focusin", closeOutside, { passive: true });
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pageshow", event => {
      if (event && event.persisted) setMenu(false);
    });
  }
})();
