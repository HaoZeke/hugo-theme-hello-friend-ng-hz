(() => {
  if (typeof Readmore !== "function" || !document.querySelector(".highlight")) return;
  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  new Readmore(".highlight", {
    speed: reduceMotion() ? 0 : 75,
    heightMargin: 25,
    lessLink: '<button type="button" class="button fold">Collapse code</button>',
    moreLink: '<button type="button" class="button fold">Expand code</button>',
    afterToggle: function (trigger, element, expanded) {
      if (!expanded && element && typeof element.scrollIntoView === "function") {
        element.scrollIntoView({
          behavior: reduceMotion() ? "auto" : "smooth",
          block: "nearest",
        });
      }
    },
  });
})();
