// Loads the comments of GraphComment. It documents this as an inline script, which a strict
// Content-Security-Policy refuses.

import { addScript } from "./lib/load-file.ts";
import { serviceId } from "./lib/urls.ts";

declare global {
  interface Window {
    gc_params?: { graphcomment_id: string; fixed_header_height: number };
  }
}

const settings: DOMStringMap = document.currentScript?.dataset ?? {};
const id = serviceId(settings.graphcommentsId);
if (id) {
  window.gc_params = { graphcomment_id: id, fixed_header_height: 0 };
  addScript("https://graphcomment.com/js/integration.js", settings.graphcommentsIntegrity);
}
