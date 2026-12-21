// Keep the ordinary search link available if the widget or its stylesheet fails.
// Pins Algolia DocSearch to exact v3.9.0 with verified SHA-384 Subresource Integrity hashes.
(() => {
  const DEFAULT_CSS = "https://cdn.jsdelivr.net/npm/@docsearch/css@3.9.0/dist/style.min.css";
  const DEFAULT_CSS_SRI = "sha384-XMwByx5w8uj/lIF/JzG5ifeDnUBe9BURWnnD/Hk81DBN5iGIbno8pG5acrUlEhoA";
  const DEFAULT_JS = "https://cdn.jsdelivr.net/npm/@docsearch/js@3.9.0/dist/umd/index.js";
  const DEFAULT_JS_SRI = "sha384-QhsjJ84XKaqUeM7eZpvYApdPamFboJLQg4BD2CCCSiUOL4cWzLp5caae6oW/oAXh";
  const SRI_RE = /^sha(?:256|384|512)-[A-Za-z0-9+/]+=*(?:\s+sha(?:256|384|512)-[A-Za-z0-9+/]+=*)*$/;
  const container = document.getElementById("docsearch-footer");
  const fallback = container ? container.querySelector("a") : null;
  if (!container && !document.getElementById("search-query")) return;
  let pending = null;

  function resolveHttpsUrl(raw, fallbackUrl) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) return fallbackUrl;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
        return null;
      }
      return parsed.href;
    } catch {
      return null;
    }
  }

  function resolveIntegrity(raw, fallbackIntegrity) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) return fallbackIntegrity || "";
    return SRI_RE.test(trimmed) ? trimmed : null;
  }

  function findExisting(tag, attr, value) {
    if (!value) return null;
    for (const el of document.head.querySelectorAll(tag)) {
      if (el.getAttribute(attr) === value || el[attr] === value) return el;
    }
    return null;
  }

  function load(tag, attrs) {
    const attr = attrs.href ? "href" : attrs.src ? "src" : "";
    const existing = attr ? findExisting(tag, attr, attrs[attr]) : null;
    if (existing && existing.dataset.loaded === "true") return Promise.resolve();
    if (existing) existing.remove();
    return new Promise((resolve, reject) => {
      const resource = Object.assign(document.createElement(tag), attrs);
      resource.onload = () => { resource.dataset.loaded = "true"; resolve(); };
      resource.onerror = err => { resource.remove(); reject(err); };
      if (tag === "link") document.head.prepend(resource);
      else document.head.appendChild(resource);
    });
  }

  function openSearch() {
    if (!container || !fallback || pending) return;
    const customCss = (container.dataset.docsearchCss || "").trim();
    const customJs = (container.dataset.docsearchJs || "").trim();
    const cssUrl = resolveHttpsUrl(customCss, DEFAULT_CSS);
    const jsUrl = resolveHttpsUrl(customJs, DEFAULT_JS);
    const cssIntegrity = resolveIntegrity(
      container.dataset.docsearchCssIntegrity,
      customCss ? "" : DEFAULT_CSS_SRI
    );
    const jsIntegrity = resolveIntegrity(
      container.dataset.docsearchJsIntegrity,
      customJs ? "" : DEFAULT_JS_SRI
    );
    if (!cssUrl || !jsUrl || cssIntegrity === null || jsIntegrity === null) {
      window.location.assign(fallback.href);
      return;
    }
    const cssAttrs = {
      rel: "stylesheet",
      href: cssUrl,
      crossOrigin: "anonymous",
      referrerPolicy: "no-referrer"
    };
    if (cssIntegrity) cssAttrs.integrity = cssIntegrity;
    const jsAttrs = {
      src: jsUrl,
      crossOrigin: "anonymous",
      referrerPolicy: "no-referrer"
    };
    if (jsIntegrity) jsAttrs.integrity = jsIntegrity;
    container.setAttribute("aria-busy", "true");
    pending = Promise.all([
      load("link", cssAttrs),
      load("script", jsAttrs)
    ]).then(() => {
      window.docsearch({
        container: "#docsearch-footer",
        appId: container.dataset.application,
        indexName: container.dataset.index,
        apiKey: container.dataset.key
      });
      const button = container.querySelector(".DocSearch-Button");
      if (!button) return;
      button.setAttribute("aria-label", "Search");
      button.setAttribute("aria-keyshortcuts", "Control+k Meta+k /");
      button.focus({ preventScroll: true });
      button.click();
    }).catch(() => {
      pending = null;
      window.location.assign(fallback.href);
    }).finally(() => container.removeAttribute("aria-busy"));
  }

  if (fallback) {
    fallback.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openSearch();
    });
  }

  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey) return;
    if (document.querySelector("dialog[open]")) return;
    const el = event.target;
    if (
      el &&
      (el.isContentEditable ||
        (el.closest &&
          el.closest("input, textarea, select, [contenteditable], [role=textbox], [role=searchbox], [role=combobox]")))
    ) {
      return;
    }
    const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
    const slash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!shortcut && !slash) return;
    const search = document.getElementById("search-query");
    const button = container ? container.querySelector(".DocSearch-Button") : null;
    if (button && shortcut) return; // The loaded widget handles this key.
    if (!search && !button && !fallback) return;
    event.preventDefault();
    if (search) search.focus();
    else if (button) button.click();
    else openSearch();
  });
})();
