(() => {
  // Without scripting the links take a full row in the header.
  const menuButton = document.getElementById("toggleMenu");
  const menu = document.getElementById("menu");
  if (!menuButton || !menu) return;

  const header = menu.closest(".header");
  const tokenWidth = getComputedStyle(document.documentElement)
    .getPropertyValue("--tabletWidth")
    .trim()
    .replace(/^["']|["']$/g, "");
  const narrow = matchMedia(menu.dataset.tabletWidth || tokenWidth || "(max-width: 900px)");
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
    if (event.key === "ArrowDown" && narrow.matches && !menu.hidden) {
      const firstLink = menu.querySelector("a[href]");
      if (firstLink && typeof firstLink.focus === "function") {
        event.preventDefault();
        firstLink.focus();
      }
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
