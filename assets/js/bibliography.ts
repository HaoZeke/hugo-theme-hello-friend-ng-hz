// Entry point for per-post bibliography drawers ([data-bib-drawer]).

import { mountBibliographyDrawer } from "./lib/bibliography.ts";

for (const drawer of document.querySelectorAll<HTMLElement>("[data-bib-drawer]")) {
  mountBibliographyDrawer(drawer);
}
