// Externalized legacy Littlefoot initializer (only loaded when params.footnotes = "littlefoot").
(() => {
  function init() {
    if (window.littlefoot && typeof window.littlefoot.default === "function") {
      window.littlefoot.default({
        activateOnHover: true,
        dismissOnUnhover: true,
        hoverDelay: 250,
      });
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
