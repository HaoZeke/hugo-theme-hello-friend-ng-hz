// Keep the ordinary search link available if the widget or its stylesheet fails.
// Loads first-party Hugo Pipe DocSearch assets (or explicit HTTPS overrides) on demand.
(() => {
  const LOAD_TIMEOUT_MS = 8000;
  const SRI_RE = /^sha(?:256|384|512)-[A-Za-z0-9+/]+=*(?:\s+sha(?:256|384|512)-[A-Za-z0-9+/]+=*)*$/;
  const UNSAFE_URL_RE = /[\x00-\x1f\x7f\\]/;

  const container = document.getElementById("docsearch-footer");
  const fallback = container ? container.querySelector("a") : null;
  const quickTriggers = Array.from(document.querySelectorAll("[data-quick-search]")).filter(
    el => el !== fallback
  );
  if (!container && !document.getElementById("search-query")) return;
  let pending = null;
  let algoliaDown = false;
  let returnTo = null;
  let wasActive = false;
  let observerStarted = false;

  function httpOrigin() {
    return typeof location !== "undefined" && /^https?:\/\//.test(location.origin)
      ? location.origin
      : "";
  }

  function resolveSameOriginUrl(raw) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed || trimmed.startsWith("//") || UNSAFE_URL_RE.test(trimmed)) return "";
    const origin = httpOrigin();
    if (!origin) return "";
    try {
      const parsed = new URL(trimmed, origin);
      if (
        parsed.origin === origin &&
        /^https?:$/.test(parsed.protocol) &&
        !parsed.username &&
        !parsed.password
      ) {
        return parsed.href;
      }
    } catch {
      return "";
    }
    return "";
  }

  function resolveAssetUrl(raw) {
    const candidate = typeof raw === "string" ? raw.trim() : "";
    if (!candidate || candidate.startsWith("//") || UNSAFE_URL_RE.test(candidate)) {
      return null;
    }
    const origin = httpOrigin();
    try {
      const parsed = origin ? new URL(candidate, origin) : new URL(candidate);
      if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
        return null;
      }
      const sameOrigin = Boolean(origin) && parsed.origin === origin;
      if (!sameOrigin && parsed.protocol !== "https:") {
        return null;
      }
      return { href: parsed.href, sameOrigin };
    } catch {
      return null;
    }
  }

  function resolveIntegrity(raw) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) return "";
    return SRI_RE.test(trimmed) ? trimmed : null;
  }

  function getSearchUrl(trigger) {
    const fromContainer = container ? resolveSameOriginUrl(container.dataset.searchUrl) : "";
    if (fromContainer) return fromContainer;
    const fromFallback = fallback
      ? resolveSameOriginUrl(fallback.getAttribute("href") || fallback.href)
      : "";
    if (fromFallback) return fromFallback;
    const triggerEl = trigger || quickTriggers[0];
    const fromTrigger = triggerEl && triggerEl.getAttribute
      ? resolveSameOriginUrl(triggerEl.getAttribute("href") || triggerEl.href)
      : "";
    if (fromTrigger) return fromTrigger;
    return resolveSameOriginUrl("/search/") || "/search/";
  }

  function buildMissingResultsUrl(searchUrl, query) {
    const safeBase = resolveSameOriginUrl(searchUrl) || resolveSameOriginUrl("/search/");
    let pathname = "/search/";
    if (safeBase) {
      try {
        pathname = new URL(safeBase).pathname;
      } catch {
        pathname = "/search/";
      }
    }
    const q = typeof query === "string" ? query.trim() : "";
    return q ? pathname + "?q=" + encodeURIComponent(q) : pathname;
  }

  function extractAlgoliaQuery(requests) {
    const list = Array.isArray(requests)
      ? requests
      : requests && Array.isArray(requests.requests)
        ? requests.requests
        : [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      if (typeof item.query === "string" && item.query.trim()) return item.query.trim();
      if (item.params && typeof item.params.query === "string" && item.params.query.trim()) {
        return item.params.query.trim();
      }
    }
    const input = document.querySelector(".DocSearch-Input");
    return input && typeof input.value === "string" ? input.value.trim() : "";
  }

  function navigate(url) {
    const safe = resolveSameOriginUrl(url) || resolveSameOriginUrl("/search/") || "/search/";
    window.location.assign(safe);
  }

  function isModalActive() {
    const body = document.body;
    if (!body) return false;
    if (body.classList && typeof body.classList.contains === "function") {
      return body.classList.contains("DocSearch--active");
    }
    const cls = typeof body.className === "string"
      ? body.className
      : typeof body.getAttribute === "function"
        ? body.getAttribute("class") || ""
        : "";
    return /\bDocSearch--active\b/.test(cls);
  }

  function focusSearchInput(el) {
    if (!el || typeof el.focus !== "function") return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
    if (el.value && typeof el.select === "function") el.select();
  }

  function rememberFocus(trigger) {
    const candidate = trigger || (typeof document !== "undefined" ? document.activeElement : null);
    if (candidate && typeof candidate.focus === "function") {
      returnTo = candidate;
    }
  }

  function watchModalClose() {
    if (observerStarted || typeof MutationObserver !== "function" || !document.body) return;
    observerStarted = true;
    wasActive = isModalActive();
    const observer = new MutationObserver(() => {
      const active = isModalActive();
      if (wasActive && !active) {
        const target = returnTo;
        returnTo = null;
        if (target) {
          const dest =
            target.isConnected === false && target === fallback && container
              ? container.querySelector(".DocSearch-Button")
              : target;
          if (dest && dest.isConnected !== false && typeof dest.focus === "function") {
            try {
              dest.focus({ preventScroll: true });
            } catch {
              dest.focus();
            }
          }
        }
      }
      wasActive = active;
    });
    observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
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

  function openSearch(trigger) {
    if (!container) return;
    const searchUrl = getSearchUrl(trigger);
    if (algoliaDown || (typeof navigator !== "undefined" && navigator.onLine === false)) {
      navigate(searchUrl);
      return;
    }
    const existingButton = container.querySelector(".DocSearch-Button");
    if (existingButton) {
      rememberFocus(trigger);
      watchModalClose();
      existingButton.click();
      return;
    }
    if (pending) return;

    const appId = (container.dataset.application || "").trim();
    const indexName = (container.dataset.index || "").trim();
    const apiKey = (container.dataset.key || "").trim();
    const cssAsset = resolveAssetUrl(container.dataset.docsearchCss);
    const jsAsset = resolveAssetUrl(container.dataset.docsearchJs);
    const cssIntegrity = resolveIntegrity(container.dataset.docsearchCssIntegrity);
    const jsIntegrity = resolveIntegrity(container.dataset.docsearchJsIntegrity);
    if (
      !appId ||
      !indexName ||
      !apiKey ||
      !cssAsset ||
      !jsAsset ||
      cssIntegrity === null ||
      jsIntegrity === null
    ) {
      navigate(searchUrl);
      return;
    }

    const cssAttrs = { rel: "stylesheet", href: cssAsset.href };
    if (cssIntegrity) cssAttrs.integrity = cssIntegrity;
    if (!cssAsset.sameOrigin) {
      cssAttrs.crossOrigin = "anonymous";
      cssAttrs.referrerPolicy = "no-referrer";
    }

    const jsAttrs = { src: jsAsset.href };
    if (jsIntegrity) jsAttrs.integrity = jsIntegrity;
    if (!jsAsset.sameOrigin) {
      jsAttrs.crossOrigin = "anonymous";
      jsAttrs.referrerPolicy = "no-referrer";
    }

    rememberFocus(trigger);
    container.setAttribute("aria-busy", "true");
    let timeoutId = null;
    const loadAssets = Promise.all([
      load("link", cssAttrs),
      load("script", jsAttrs)
    ]);
    const withTimeout = typeof setTimeout === "function"
      ? Promise.race([
          loadAssets,
          new Promise((_, reject) => {
            timeoutId = setTimeout(
              () => reject(new Error("DocSearch load timed out")),
              LOAD_TIMEOUT_MS
            );
          })
        ])
      : loadAssets;

    pending = withTimeout.then(() => {
      if (timeoutId !== null && typeof clearTimeout === "function") {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (typeof window.docsearch !== "function") {
        throw new Error("DocSearch script did not initialize");
      }
      window.docsearch({
        container: "#docsearch-footer",
        appId,
        indexName,
        apiKey,
        placeholder: "Search posts and snippets",
        getMissingResultsUrl: ({ query } = {}) => buildMissingResultsUrl(searchUrl, query),
        transformSearchClient(client) {
          if (!client || typeof client.search !== "function") return client;
          const origSearch = client.search.bind(client);
          return Object.assign(Object.create(Object.getPrototypeOf(client)), client, {
            search(...args) {
              if (algoliaDown) {
                const query = extractAlgoliaQuery(args[0]);
                navigate(buildMissingResultsUrl(searchUrl, query));
                return Promise.reject(new Error("Algolia search unavailable"));
              }
              return Promise.resolve()
                .then(() => origSearch(...args))
                .catch(err => {
                  algoliaDown = true;
                  const query = extractAlgoliaQuery(args[0]);
                  navigate(buildMissingResultsUrl(searchUrl, query));
                  throw err;
                });
            }
          });
        },
        translations: {
          modal: {
            noResultsScreen: {
              reportMissingResultsText: "Not in Algolia yet?",
              reportMissingResultsLinkText: "Search the local offline archive"
            },
            errorScreen: {
              titleText: "Unable to reach Algolia",
              helpText: "You may be offline or blocked. Use the local archive at /search/."
            }
          }
        }
      });
      const button = container.querySelector(".DocSearch-Button");
      if (!button) {
        throw new Error("DocSearch button did not mount");
      }
      button.setAttribute("aria-label", "Search");
      button.setAttribute("aria-keyshortcuts", "Control+k Meta+k /");
      watchModalClose();
      button.click();
    }).catch(() => {
      returnTo = null;
      navigate(searchUrl);
    }).finally(() => {
      if (timeoutId !== null && typeof clearTimeout === "function") {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      pending = null;
      container.removeAttribute("aria-busy");
    });
  }

  function isPlainClick(event) {
    return (
      !event.defaultPrevented &&
      (event.button === undefined || event.button === 0) &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey
    );
  }

  document.addEventListener("click", event => {
    if (!isPlainClick(event)) return;
    const target = event.target;
    const link = target && typeof target.closest === "function"
      ? target.closest(".DocSearch-Help a")
      : null;
    if (!link) return;
    const href = link.href || (typeof link.getAttribute === "function" ? link.getAttribute("href") : "");
    const safe = resolveSameOriginUrl(href);
    if (!safe) return;
    event.preventDefault();
    navigate(safe);
  });

  if (fallback) {
    fallback.addEventListener("click", event => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      if (algoliaDown || (typeof navigator !== "undefined" && navigator.onLine === false)) {
        const search = document.getElementById("search-query");
        if (search) {
          focusSearchInput(search);
          return;
        }
        navigate(getSearchUrl(fallback));
        return;
      }
      openSearch(fallback);
    });
  }

  for (const trigger of quickTriggers) {
    trigger.addEventListener("click", event => {
      if (!isPlainClick(event)) return;
      const search = document.getElementById("search-query");
      if (search) {
        event.preventDefault();
        focusSearchInput(search);
        return;
      }
      if (!container) return;
      event.preventDefault();
      openSearch(trigger);
    });
  }

  function singleKeyShortcutsEnabled() {
    try {
      return typeof localStorage === "undefined" || localStorage.getItem("hf-shortcuts") !== "off";
    } catch {
      return true;
    }
  }

  function isEditableTarget(el) {
    return Boolean(
      el &&
      (el.isContentEditable ||
        (typeof el.closest === "function" &&
          el.closest("input, textarea, select, [contenteditable], [role=textbox], [role=searchbox], [role=combobox]")))
    );
  }

  function hasOpenModal() {
    if (isModalActive()) return true;
    if (document.querySelector("dialog[open]") || document.querySelector(".DocSearch-Modal")) return true;
    try {
      if (document.querySelector(':popover-open, [aria-modal="true"]')) return true;
    } catch {
      try {
        if (document.querySelector('[aria-modal="true"]')) return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  if (typeof window.addEventListener === "function") {
    window.addEventListener("online", () => {
      algoliaDown = false;
    });
    window.addEventListener("pageshow", event => {
      if (event && event.persisted) {
        pending = null;
        if (container) container.removeAttribute("aria-busy");
      }
    });
    window.addEventListener(
      "keydown",
      event => {
        if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) {
          return;
        }
        if (String(event.key || "") !== "/") return;
        if (isEditableTarget(event.target)) return;
        const search = document.getElementById("search-query");
        const modalOpen = hasOpenModal();
        const shortcutsOn = singleKeyShortcutsEnabled();
        if (!shortcutsOn || modalOpen || search) {
          if (search && shortcutsOn && !modalOpen && !event.repeat) {
            event.preventDefault();
            focusSearchInput(search);
          }
          event.stopImmediatePropagation();
        }
      },
      true
    );
  }

  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey) return;
    if (hasOpenModal()) return;
    if (isEditableTarget(event.target)) return;
    const key = String(event.key || "");
    const shortcut = (event.ctrlKey || event.metaKey) && key.toLowerCase() === "k";
    const slash =
      key === "/" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      singleKeyShortcutsEnabled();
    if (!shortcut && !slash) return;
    const search = document.getElementById("search-query");
    const button = container ? container.querySelector(".DocSearch-Button") : null;
    if ((algoliaDown || (typeof navigator !== "undefined" && navigator.onLine === false)) && !search) {
      if (!container && !quickTriggers.length) return;
      event.preventDefault();
      if (typeof event.stopPropagation === "function") event.stopPropagation();
      navigate(getSearchUrl(fallback || quickTriggers[0]));
      return;
    }
    if (button && shortcut) {
      rememberFocus(null);
      return; // The loaded widget handles this key.
    }
    if (!search && !button && !container) return;
    event.preventDefault();
    if (search) focusSearchInput(search);
    else if (button) {
      rememberFocus(null);
      watchModalClose();
      button.click();
    } else {
      openSearch(null);
    }
  });
})();
