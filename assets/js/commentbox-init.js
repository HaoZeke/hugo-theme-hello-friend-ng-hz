// Externalized CommentBox initializer for strict CSP.
(() => {
  const ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
  const script = document.currentScript;
  const id = script && script.dataset ? (script.dataset.commentboxId || "").trim() : "";
  if (!id || !ID_RE.test(id)) return;
  function init() {
    if (typeof window.commentBox === "function") {
      window.commentBox(id);
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
