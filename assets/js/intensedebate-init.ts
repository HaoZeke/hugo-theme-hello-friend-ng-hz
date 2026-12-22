// Names the account for the script of IntenseDebate, which loads after this. IntenseDebate
// documents this as an inline script, which a strict Content-Security-Policy refuses.

import { serviceId } from "./lib/urls.ts";

declare global {
  interface Window {
    idcomments_acct?: string;
    idcomments_post_id?: string | undefined;
    idcomments_post_url?: string | undefined;
  }
}

const id = serviceId(document.currentScript?.dataset.intensedebateId);
if (id) {
  window.idcomments_acct = id;
  // Its script fills in these two when they have no value, but they have to exist.
  window.idcomments_post_id ??= undefined;
  window.idcomments_post_url ??= undefined;
}
