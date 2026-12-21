// Externalized Umami outbound-link tracker for strict CSP.
(() => {
  window.umami = window.umami || { track() {} };
  document.addEventListener("click", event => {
    const a = event.target && event.target.closest ? event.target.closest("a") : null;
    if (a && /^https?:$/.test(a.protocol) && a.hostname !== location.hostname) {
      window.umami.track("Outbound Link", { url: a.href });
    }
  });
})();
