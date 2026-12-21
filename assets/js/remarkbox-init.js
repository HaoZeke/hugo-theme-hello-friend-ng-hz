// Externalized Remarkbox embed initializer for strict CSP.
(() => {
  const ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
  const HASH_RE = /^#[A-Za-z0-9._~:@!$&'()*+,;=%/-]+$/;
  const script = document.currentScript;
  const key = script && script.dataset ? (script.dataset.remarkboxId || "").trim() : "";
  if (!key || !ID_RE.test(key)) return;
  if (location.hostname.toLowerCase() === "my.remarkbox.com") return;

  function init() {
    const container = document.getElementById("remarkbox-div");
    if (!container) return;

    const u = new URL("https://my.remarkbox.com/embed");
    u.searchParams.set("rb_owner_key", key);
    u.searchParams.set("thread_title", document.title);
    u.searchParams.set("thread_uri", location.href);
    const rawHash = location.hash || "";
    const validHash = HASH_RE.test(rawHash) ? rawHash : "";
    if (validHash) u.hash = validHash;

    const ifrm = document.createElement("iframe");
    ifrm.id = "remarkbox-iframe";
    ifrm.className = "remarkbox-iframe";
    ifrm.src = u.toString();
    ifrm.title = "Remarkbox";
    ifrm.tabIndex = 0;
    ifrm.width = "100%";
    ifrm.height = "600";
    ifrm.loading = "lazy";
    ifrm.referrerPolicy = "no-referrer";
    ifrm.setAttribute("sandbox", "allow-scripts allow-forms allow-popups allow-same-origin");
    container.appendChild(ifrm);

    if (typeof window.iFrameResize === "function") {
      window.iFrameResize(
        {
          checkOrigin: ["https://my.remarkbox.com"],
          inPageLinks: true,
          initCallback(e) {
            if (validHash && e && e.iFrameResizer && typeof e.iFrameResizer.moveToAnchor === "function") {
              e.iFrameResizer.moveToAnchor(validHash);
            }
          }
        },
        ifrm
      );
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
