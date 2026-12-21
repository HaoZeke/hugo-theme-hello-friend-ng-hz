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
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && narrow.matches && !menu.hidden) {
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
})();
