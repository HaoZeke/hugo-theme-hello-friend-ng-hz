// Externalized IntenseDebate initializer for strict CSP.
(() => {
  const ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
  const script = document.currentScript;
  const id = script && script.dataset ? (script.dataset.intensedebateId || "").trim() : "";
  if (!id || !ID_RE.test(id)) return;
  window.idcomments_acct = id;
  if (!("idcomments_post_id" in window)) window.idcomments_post_id = undefined;
  if (!("idcomments_post_url" in window)) window.idcomments_post_url = undefined;
})();
