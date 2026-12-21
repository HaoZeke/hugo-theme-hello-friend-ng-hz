// Externalized CommentBox initializer for strict CSP.
(() => {
  const script = document.currentScript;
  const id = script && script.dataset ? (script.dataset.commentboxId || "").trim() : "";
  if (!id) return;
  function init() {
    if (typeof window.commentBox === "function") {
      window.commentBox(id);
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
