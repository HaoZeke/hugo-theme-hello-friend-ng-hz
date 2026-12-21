// The reading toggle consumes sentence boundaries stored on each paragraph.
// The browser loads Snapper only for prose without usable offsets.
(function () {
  var STORAGE_KEY = "sembr";
  var STYLE_ID = "snapper-sembr-style";
  var SKIP_TAGS = { CODE: 1, PRE: 1, KBD: 1, SAMP: 1, SCRIPT: 1, STYLE: 1, SVG: 1, MATH: 1, "MJX-CONTAINER": 1, BUTTON: 1 };
  // Standalone TeX and its typeset replacement occupy the same single position.
  var TEX = /\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$|\\begin\{(align|equation|gather|multline)\*?\}[\s\S]*?\\end\{\1\*?\}/g;
  var SENTENCE_END = /[.!?:。！？؟]["')\]}»›”’]*\s*$/;
  if (typeof document === "undefined") {
    module.exports = { collect, rawOffset, maySplit, sentenceBreaks, preparedBreaks };
    return;
  }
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
      '[data-sembr="on"] .snapper-br>span{display:none;}';
    document.head.appendChild(s);
  }

  function attrValue(el, name) {
    if (el.getAttribute) return el.getAttribute(name);
    var hit = (el.attrs || []).find(function (item) { return item.name === name; });
    return hit ? hit.value : null;
  }

  // Build and browser traverse the same paragraph, including inline links.
  // One placeholder keeps code, math, and footnote markers (before and after
  // Littlefoot replaces <sup id="fnref:..."> with <span class="littlefoot">)
  // opaque to the sentence formatter.
  function collect(p) {
    var nodes = [];
    var text = "";
    function visit(el) {
      if (el.nodeName === "#text") {
        var raw = el.data === undefined ? el.value : el.data;
        var spans = [];
        var removed = 0;
        var plain = raw.replace(TEX, function (tex, environment, at) {
          spans.push({ at: at - removed, extra: tex.length - 1 });
          removed += tex.length - 1;
          return "\ufffc";
        });
        nodes.push({ node: el, start: text.length, length: plain.length, spans: spans });
        text += plain;
        return;
      }
      if (!el.childNodes) return;
      var tag = el.nodeName.toUpperCase();
      var classes = attrValue(el, "class");
      var id = attrValue(el, "id");
      if (
        SKIP_TAGS[tag] ||
        (tag === "SUP" && /^fnref:/.test(id || "")) ||
        /(?:^|\s)(?:littlefoot|footnote-ref|katex|MathJax|no-sembr|snapper-br)(?:\s|$)/.test(classes || "")
      ) {
        text += "\ufffc";
        return;
      }
      for (var i = 0; i < el.childNodes.length; i++) visit(el.childNodes[i]);
    }
    visit(p);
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

  function maySplit(text) {
    return /[.!?:。！？؟]["')\]}»›”’]*\s+\S/.test(text);
  }

  // A page can supply the formatter's whitespace offsets at publication.
  // Fall back to live formatting if the text no longer matches its offsets.
  function preparedBreaks(text, data) {
    if (!data || !/^\d+(,\d+)*$/.test(data)) return null;
    var positions = data.split(",").map(Number);
    if (positions.shift() !== text.length) return null;
    var previous = 0;
    for (var i = 0; i < positions.length; i++) {
      var pos = positions[i];
      if (pos <= previous || pos >= text.length || !/\S\s/.test(text.slice(pos - 1, pos + 1))) return null;
      previous = pos;
    }
    return positions;
  }

  function rawOffset(part, index) {
    var offset = index;
    for (var i = 0; i < part.spans.length && part.spans[i].at < index; i++) {
      offset += part.spans[i].extra;
    }
    return offset;
  }

  function splitParagraph(p, parts, breaks) {
    p.dataset.snapperDone = "1";
    var preline = p.dataset.snapperPreline === "1";
    var index = 0;
    for (var i = 0; i < parts.nodes.length && index < breaks.length; i++) {
      var part = parts.nodes[i];
      var value = part.node.data;
      var last = 0;
      var fragment = document.createDocumentFragment();
      while (index < breaks.length && breaks[index] < part.start + part.length) {
        var offset = rawOffset(part, breaks[index++] - part.start);
        var match = value.slice(offset).match(/^\s+/);
        if (!match) continue;
        var space = match[0];
        if (preline && space.indexOf("\n") !== -1) continue;
        fragment.appendChild(document.createTextNode(value.slice(last, offset)));
        var br = document.createElement("span");
        br.className = "snapper-br";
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
    var all = document.querySelectorAll("article p, .post-content p, .content p, .yue p");
    var keep = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].closest("header, footer, nav, pre, table, figure, .no-sembr, .post-code, .byline, .packages-catalog, .search-container, #search-results, .webmentions-container, .littlefoot-footnote, .littlefoot__popover")) keep.push(all[i]);
    }
    return keep;
  }

  function wasmUrl() {
    if (!wasmSource) return null;
    try {
      var u = new URL(wasmSource, document.baseURI);
      if (u.origin !== location.origin || !/^https?:$/.test(u.protocol)) return null;
      return u.href;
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
    var pending = [];
    paragraphs().forEach(function (p) {
      if (p.dataset.snapperDone === "1") return;
      var parts = collect(p);
      if (isPreSnapped(parts.text)) p.dataset.snapperPreline = "1";
      if (!maySplit(parts.text)) return;
      var positions = preparedBreaks(parts.text, p.dataset.snapperCuts);
      if (positions) splitParagraph(p, parts, positions);
      else pending.push(p);
    });
    if (!pending.length) return;
    loadFormatter().then(function (format) {
      if (!format || root.getAttribute("data-sembr") !== "on") return;
      pending.forEach(function (p) {
        if (!p.isConnected || p.dataset.snapperDone === "1") return;
        var parts = collect(p);
        try {
          splitParagraph(p, parts, sentenceBreaks(parts.text, format));
        } catch (e) {
          // Keep the original text when a paragraph cannot be formatted.
        }
      });
    });
  }

  function syncButtons(on) {
    var buttons = document.querySelectorAll(".sembr-toggle");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].hidden = false;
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

  function hasRelevantNode(changes) {
    var selectors = "p, .sembr-toggle";
    for (var i = 0; i < changes.length; i++) {
      var added = changes[i].addedNodes;
      for (var j = 0; j < added.length; j++) {
        var node = added[j];
        if (node.nodeType === 1 && (node.matches(selectors) || node.querySelector(selectors))) {
          return true;
        }
      }
    }
    return false;
  }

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
    if (typeof MutationObserver !== "undefined" && document.body) {
      var queued = false;
      new MutationObserver(function (changes) {
        if (queued || !hasRelevantNode(changes)) return;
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
