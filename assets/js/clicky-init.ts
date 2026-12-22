// Loads Clicky once the page has the ID of the site, which its script looks for as soon as it
// runs. Clicky documents this as an inline script, which a strict Content-Security-Policy refuses.

import { addScript } from "./lib/load-file.ts";

declare global {
  interface Window {
    clicky_site_ids?: number[];
  }
}

const { clickyId = "", clickyIntegrity }: DOMStringMap = document.currentScript?.dataset ?? {};
if (/^\d+$/.test(clickyId.trim())) {
  (window.clicky_site_ids ??= []).push(Number(clickyId));
  addScript("https://static.getclicky.com/js", clickyIntegrity, "strict-origin-when-cross-origin");
}
