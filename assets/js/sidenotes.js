(() => {
  const mq = matchMedia("(min-width: 75rem)");
  if (!mq.matches) return;
  for (const el of document.querySelectorAll("details.sidenote")) {
    el.open = true;
  }
})();
