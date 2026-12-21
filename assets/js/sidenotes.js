(() => {
  if (typeof window.matchMedia !== "function") return;
  const mq = window.matchMedia("(min-width: 75rem)");

  function openAll() {
    for (const el of document.querySelectorAll("details.sidenote")) {
      el.open = true;
    }
  }

  if (mq.matches) openAll();

  const onChange = (event) => {
    if (event.matches) openAll();
  };

  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", onChange);
  } else if (typeof mq.addListener === "function") {
    mq.addListener(onChange);
  }
})();
