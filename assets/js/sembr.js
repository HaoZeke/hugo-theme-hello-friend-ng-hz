// Snapper semantic line breaks reader toggle.
//
// The toggle shows one sentence per line. Sentence boundaries come from
// Snapper's formatter, compiled to WebAssembly and loaded on the first
// activation (see scripts/fetch-snapper-wasm.sh). The module URL is read
// from the data-snapper-wasm attribute of the bundle script, and the
// data-sembr-default attribute ("on") turns the toggle on until a reader
// chooses. If it is missing or fails to load,
// paragraphs that the source already wraps one sentence per line still
// switch, and the rest stay as written. Nothing throws.
(function () {
  var STORAGE_KEY = "sembr";
  var STYLE_ID = "snapper-sembr-style";
  var SKIP_TAGS = { CODE: 1, PRE: 1, KBD: 1, SAMP: 1, SCRIPT: 1, STYLE: 1, SVG: 1, MATH: 1, BUTTON: 1 };
  var SENTENCE_END = /[.!?:。！？؟]["')\]}»›”’]*\s*$/;
  var root = document.documentElement;
  var script = document.currentScript;
  var wasmSource = script && script.getAttribute("data-snapper-wasm");
  var defaultOn = !!script && script.getAttribute("data-sembr-default") === "on";
  var loading = null;

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent =
      '[data-sembr="on"] [data-snapper-preline="1"]{white-space:pre-line;}' +
      '[data-sembr="on"] .snapper-br{display:block;height:0;overflow:hidden;}' +
      '[data-sembr="on"] .snapper-br>span{display:none;}' +
      'button.sembr-toggle,.sembr-toggle{display:inline;width:auto;min-width:0;margin:0;padding:0 2px;border:0;border-bottom:1px dashed currentColor;border-radius:0;background:transparent;box-shadow:none;font:inherit;font-weight:inherit;line-height:inherit;color:inherit;vertical-align:baseline;appearance:none;cursor:pointer;opacity:1;}' +
      'button.sembr-toggle:hover,.sembr-toggle:hover,[data-sembr="on"] .sembr-toggle{opacity:1;}';
    document.head.appendChild(s);
  }

  function isSkippedNode(node) {
    var el = node.parentElement;
    while (el) {
      if (SKIP_TAGS[el.tagName]) return true;
      if (el.classList && (el.classList.contains("katex") || el.classList.contains("MathJax") || el.classList.contains("no-sembr") || el.classList.contains("snapper-br"))) {
        return true;
      }
      if (el.tagName === "P") break;
      el = el.parentElement;
    }
    return false;
  }

  // Text of a paragraph with an object-replacement character standing in
  // for code, math and other skipped nodes, plus the nodes that carry text.
  function collect(p) {
    var walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    var text = "";
    var node;
    while ((node = walker.nextNode())) {
      if (isSkippedNode(node)) {
        text += "\ufffc";
      } else {
        nodes.push({ node: node, start: text.length });
        text += node.data;
      }
    }
    return { nodes: nodes, text: text };
  }

  // A paragraph whose source already ends every line at a sentence end
  // keeps those newlines when the toggle is on.
  function isPreSnapped(text) {
    var lines = text.trim().split("\n");
    return lines.length > 1 && lines.slice(0, -1).every(function (line) {
      return !line.trim() || SENTENCE_END.test(line);
    });
  }

  // Positions in text where the formatter put a line break. Only its
  // whitespace decisions are used: the formatter sees plain text, so its
  // output is never written back, and a paragraph whose words change is
  // left alone.
  function sentenceBreaks(text, format) {
    var source = text.trim().replace(/\s+/g, " ");
    var output = format(source).trim();
    if (output.replace(/\s+/g, " ") !== source) return [];
    var spaces = output.match(/\s+/g) || [];
    var gaps = /\s+(?=\S)/g;
    gaps.lastIndex = text.search(/\S/);
    var breaks = [];
    for (var i = 0; i < spaces.length; i++) {
      var gap = gaps.exec(text);
      if (!gap) return [];
      if (spaces[i].indexOf("\n") !== -1) breaks.push(gap.index);
    }
    return breaks;
  }

  function markPreline(p) {
    if (p.dataset.snapperPreline === "1" || p.dataset.snapperDone === "1") return;
    if (isPreSnapped(collect(p).text)) p.dataset.snapperPreline = "1";
  }

  function splitParagraph(p, format) {
    if (p.dataset.snapperDone === "1") return;
    p.dataset.snapperDone = "1";
    var parts = collect(p);
    if (!parts.text.trim()) return;
    var preline = p.dataset.snapperPreline === "1";
    var breaks;
    try {
      breaks = sentenceBreaks(parts.text, format);
    } catch (e) {
      return;
    }
    var index = 0;
    for (var i = 0; i < parts.nodes.length && index < breaks.length; i++) {
      var part = parts.nodes[i];
      var value = part.node.data;
      var last = 0;
      var fragment = document.createDocumentFragment();
      while (index < breaks.length && breaks[index] < part.start + value.length) {
        var offset = breaks[index++] - part.start;
        var space = value.slice(offset).match(/^\s+/)[0];
        if (preline && space.indexOf("\n") !== -1) continue;
        fragment.appendChild(document.createTextNode(value.slice(last, offset)));
        var br = document.createElement("span");
        br.className = "snapper-br";
        br.setAttribute("aria-hidden", "true");
        // Keep the exact separator for flowing text, nonbreaking spaces included.
        var separator = document.createElement("span");
        separator.textContent = space;
        br.appendChild(separator);
        fragment.appendChild(br);
        last = offset + space.length;
      }
      if (last) {
        fragment.appendChild(document.createTextNode(value.slice(last)));
        part.node.parentNode.replaceChild(fragment, part.node);
      }
    }
  }

  function paragraphs() {
    var all = document.querySelectorAll("main p, article p, section p, .post-content p, .content p, .yue p");
    var keep = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].closest("header, footer, nav, pre, table, figure, .no-sembr, .post-code, .byline, .packages-catalog, .search-container, #search-results")) keep.push(all[i]);
    }
    return keep;
  }

  function wasmUrl() {
    if (!wasmSource) return null;
    try {
      return new URL(wasmSource, document.baseURI).href;
    } catch (e) {
      return null;
    }
  }

  // Resolves to a function that formats plain text, or to null when the
  // module is not configured or does not load. A failed load can be
  // retried by the next activation.
  function loadFormatter() {
    if (loading) return loading;
    var url = wasmUrl();
    if (!url) {
      loading = Promise.resolve(null);
      return loading;
    }
    loading = import(url).then(function (api) {
      return Promise.resolve(api.default()).then(function () {
        var config = new api.WasmConfig();
        config.set_format(api.WasmFormat.Plaintext);
        return function (text) { return api.formatText(text, config); };
      });
    }).catch(function () {
      loading = null;
      return null;
    });
    return loading;
  }

  function applyParagraphs() {
    var paras = paragraphs();
    // A menu, a single sentence or an empty list has no prose to split.
    var pending = paras.filter(function (p) {
      if (p.dataset.snapperDone === "1") return false;
      markPreline(p);
      return /[.!?:。！？؟]["')\]}»›”’]*\s+\S/.test(p.textContent);
    });
    if (!pending.length) return;
    loadFormatter().then(function (format) {
      if (!format || root.getAttribute("data-sembr") !== "on") return;
      pending.forEach(function (p) {
        if (p.isConnected) splitParagraph(p, format);
      });
    });
  }

  function syncButtons(on) {
    var buttons = document.querySelectorAll(".sembr-toggle");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute("aria-pressed", on ? "true" : "false");
      var state = buttons[i].querySelector(".sembr-state");
      if (state && state.textContent !== (on ? "on" : "off")) state.textContent = on ? "on" : "off";
    }
  }

  function setSembr(on, persist) {
    injectStyle();
    root.setAttribute("data-sembr", on ? "on" : "off");
    if (on) applyParagraphs();
    syncButtons(on);
    if (persist) {
      try {
        window.localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
      } catch (e) {}
    }
  }

  window.toggleSembr = function () {
    setSembr(root.getAttribute("data-sembr") !== "on", true);
  };

  function init() {
    var saved = null;
    try {
      saved = window.localStorage.getItem(STORAGE_KEY);
    } catch (e) {}
    setSembr(saved === "on" || (saved !== "off" && defaultOn), false);

    document.addEventListener("click", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(".sembr-toggle") : null;
      if (btn) window.toggleSembr();
    });

    // Pages that swap content or the footer in place keep working.
    if (typeof MutationObserver !== "undefined") {
      var queued = false;
      new MutationObserver(function () {
        if (queued) return;
        queued = true;
        setTimeout(function () {
          queued = false;
          var on = root.getAttribute("data-sembr") === "on";
          syncButtons(on);
          if (on) applyParagraphs();
        }, 50);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
