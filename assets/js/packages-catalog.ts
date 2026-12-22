// The catalog of packages: its filter, the repositories with write access, and links that
// open the parts they lead to.

import { fragmentTarget } from "./lib/dom.ts";
import { mountPackageFilter } from "./lib/package-filter.ts";
import { mountWriteAccess } from "./lib/write-access-panel.ts";

const catalogs = document.querySelectorAll<HTMLElement>("[data-packages-catalog]");
openTarget(location.hash);
for (const catalog of catalogs) {
  mountPackageFilter(catalog, catalogs.length === 1);
  for (const section of catalog.querySelectorAll<HTMLDetailsElement>("details[data-write-access]")) {
    mountWriteAccess(section);
  }
  catalog.addEventListener("click", ({ target }) => {
    // When the address has this fragment already, there is no "hashchange" event.
    const link = target instanceof Element && target.closest<HTMLAnchorElement>("a[href^='#']");
    if (link) openTarget(link.hash);
  });
}
window.addEventListener("hashchange", () => openTarget(location.hash));

/** Opens the part of a catalog that a fragment names, and everything around it. */
function openTarget(hash: string): void {
  const target = fragmentTarget(hash);
  if (!target?.closest("[data-packages-catalog]")) return;
  let group = target.querySelector<HTMLDetailsElement>(":scope > details") ?? target.closest("details");
  while (group) {
    group.open = true;
    group = group.parentElement?.closest("details") ?? null;
  }
}
