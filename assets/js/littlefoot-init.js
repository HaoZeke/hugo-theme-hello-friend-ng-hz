// Externalized legacy Littlefoot initializer (only loaded when params.footnotes = "littlefoot").
(() => {
  function init() {
    if (window.littlefoot && typeof window.littlefoot.default === "function") {
      window.littlefoot.default();
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
