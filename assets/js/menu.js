// Without scripting the links take a full row in the header.
const menuButton = document.getElementById("toggleMenu");
const menu = document.getElementById("menu");

if (menuButton && menu) {
  const header = menu.closest(".header");
  const narrow = matchMedia(getComputedStyle(document.body).getPropertyValue("--tabletWidth").trim());
  const setMenu = open => {
    menuButton.hidden = !narrow.matches;
    menu.hidden = narrow.matches && !open;
    menuButton.setAttribute("aria-expanded", String(narrow.matches && open));
  };

  header.classList.add("has-menu-toggle");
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
  document.addEventListener("click", closeOutside);
  document.addEventListener("focusin", closeOutside);
}
