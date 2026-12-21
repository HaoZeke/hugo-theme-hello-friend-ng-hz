// Externalized Clicky initializer for strict CSP.
(() => {
  const script = document.currentScript;
  const raw = script && script.dataset ? (script.dataset.clickyId || "").trim() : "";
  if (!raw || !/^\d+$/.test(raw)) return;
  window.clicky_site_ids = window.clicky_site_ids || [];
  window.clicky_site_ids.push(Number(raw));
})();
