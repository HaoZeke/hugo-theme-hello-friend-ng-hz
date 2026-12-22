// Names the site for Clicky's own script, which loads after this. Clicky documents this
// as an inline script, which a strict Content-Security-Policy refuses.

declare global {
  interface Window {
    clicky_site_ids?: number[];
  }
}

const id = document.currentScript?.dataset.clickyId?.trim() ?? "";
if (/^\d+$/.test(id)) (window.clicky_site_ids ??= []).push(Number(id));

export {};
