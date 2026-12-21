(() => {
  const sidenotes = Array.from(document.querySelectorAll("details.sidenote"));
  if (!sidenotes.length) return;

  const autoOpened = new WeakSet();
  const userToggled = new WeakSet();
  const pendingToggle = new WeakMap();
  const printOpened = new Set();
  let printing = false;

  function setOpenProgrammatically(el, nextOpen) {
    if (el.open === nextOpen) return false;
    pendingToggle.set(el, nextOpen);
    el.open = nextOpen;
    return true;
  }

  for (const el of sidenotes) {
    el.addEventListener("toggle", () => {
      if (pendingToggle.has(el) && pendingToggle.get(el) === el.open) {
        pendingToggle.delete(el);
        return;
      }
      pendingToggle.delete(el);
      userToggled.add(el);
      autoOpened.delete(el);
    });
  }

  function syncWide(isWide) {
    if (printing) return;
    for (const el of sidenotes) {
      if (!el.isConnected || userToggled.has(el)) continue;
      if (isWide) {
        if (!el.open) {
          setOpenProgrammatically(el, true);
          autoOpened.add(el);
        }
      } else if (autoOpened.has(el)) {
        setOpenProgrammatically(el, false);
        autoOpened.delete(el);
      }
    }
  }

  if (typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(min-width: 75rem)");
    syncWide(mq.matches);

    const onChange = (event) => {
      syncWide(event.matches);
    };

    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
    } else if (typeof mq.addListener === "function") {
      mq.addListener(onChange);
    }
  }

  window.addEventListener("beforeprint", () => {
    printing = true;
    printOpened.clear();
    for (const el of sidenotes) {
      if (!el.isConnected || el.open) continue;
      printOpened.add(el);
      setOpenProgrammatically(el, true);
    }
  });

  window.addEventListener("afterprint", () => {
    for (const el of printOpened) {
      if (el.isConnected) setOpenProgrammatically(el, false);
    }
    printOpened.clear();
    printing = false;
  });
})();
