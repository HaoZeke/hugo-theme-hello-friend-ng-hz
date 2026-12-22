// The menu of a narrow screen, which a button in the header opens. Without this script its
// links have a row of their own.

import { byId, isPlainKey, onReturn, placeAfterKey } from "./lib/dom.ts";

const NARROW = "(max-width: 900px)";

/** From the token "--tabletWidth", which holds a media query, or only a width. */
function narrowScreen(): MediaQueryList {
  const token = getComputedStyle(document.documentElement).getPropertyValue("--tabletWidth").trim();
  const query = matchMedia(/^[\d.]/.test(token) ? `(max-width: ${token})` : token || NARROW);
  return query.media === "not all" ? matchMedia(NARROW) : query; // What a browser makes of a mistake.
}

function mountMenu(button: HTMLElement, menu: HTMLElement): void {
  const narrow = narrowScreen();
  const links = (): HTMLElement[] => [...menu.querySelectorAll<HTMLElement>("a[href]")];
  const isOpen = (): boolean => narrow.matches && !menu.hidden;
  const show = (open: boolean): void => {
    button.hidden = !narrow.matches;
    menu.hidden = narrow.matches && !open;
    button.setAttribute("aria-expanded", String(isOpen()));
  };
  const close = (): void => show(false);
  const closeFromOutside = ({ target }: Event): void => {
    if (isOpen() && target instanceof Node && !menu.contains(target) && !button.contains(target)) close();
  };

  menu.closest(".header")?.classList.add("has-menu-toggle");
  close();
  narrow.addEventListener("change", () => {
    const hadFocus = menu.contains(document.activeElement);
    close();
    if (hadFocus && menu.hidden) button.focus();
  });
  onReturn(close);

  button.addEventListener("click", () => show(!isOpen()));
  button.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" || !isPlainKey(event)) return;
    event.preventDefault();
    show(true);
    links()[0]?.focus();
  });
  menu.addEventListener("keydown", (event) => {
    if (!isOpen() || !isPlainKey(event)) return;
    const row = links();
    const place = placeAfterKey(event.key, row.findIndex((link) => link === document.activeElement), row.length);
    if (place === undefined) return;
    event.preventDefault();
    row[place]?.focus();
  });
  menu.addEventListener("click", ({ target }) => {
    const link = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
    // A link to a part of this page loads nothing, so the menu would stay in the way.
    if (link && link.href.split("#")[0] === location.href.split("#")[0]) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !isOpen() || !isPlainKey(event)) return;
    event.preventDefault();
    close();
    button.focus();
  });
  document.addEventListener("click", closeFromOutside);
  document.addEventListener("focusin", closeFromOutside);
}

const button = byId("toggleMenu");
const menu = byId("menu");
if (button && menu) mountMenu(button, menu);
