// The reading toggle consumes sentence boundaries stored on each paragraph,
// loads Snapper WASM when configured, or falls back to a pure-JS splitter.
(function () {
  var STORAGE_KEY = "sembr";
  var TOGGLE_SELECTOR = ".sembr-toggle, [data-sembr-toggle]";
  var SKIP_TAGS = { CODE: 1, PRE: 1, KBD: 1, SAMP: 1, SCRIPT: 1, STYLE: 1, SVG: 1, MATH: 1, "MJX-CONTAINER": 1, BUTTON: 1 };
  // Standalone TeX and its typeset replacement occupy the same single position.
  var TEX = /\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$|\\begin\{(align|alignat|eqnarray|equation|flalign|gather|multline)\*?\}[\s\S]*?\\end\{\1\*?\}/g;
  var SENTENCE_END = /[.!?:。！？؟]["')\]}»›”’」』】》〉）]*\s*$/;
  var IDEOGRAPHIC_BREAK_END = /[。！？؟]+["')\]}»›”’」』】》〉）]*$/;
  var ABBREV = /^(?:dr|prof|mr|mrs|ms|st|fig|figs|eq|eqs|sec|ch|no|vol|rev|gen|col|lt|sr|jr|vs|etc|al|e\.g|i\.e|cf|ca|ehf|inc|ltd|co|corp|dept|univ|jan|feb|mar|apr|aug|sept|oct|nov|dec|pp|ed|eds|ref|refs|est|approx|viz)$/i;
  var LANG_ABBREV = {
    de: { "z.b": 1, "u.a": 1, usw: 1, bzw: 1, "d.h": 1, nr: 1, str: 1, abs: 1, bsp: 1, ca: 1, ggf: 1, inkl: 1 },
    fr: { m: 1, mme: 1, mlle: 1, env: 1, av: 1, bd: 1, "c.-à-d": 1, ex: 1 },
    is: { "t.d": 1, "o.fl": 1, "o.s.frv": 1, "m.a": 1, "þ.e": 1, bls: 1, gr: 1 },
    pl: { np: 1, itp: 1, itd: 1, tzw: 1, ok: 1, ul: 1, nr: 1, r: 1, w: 1, tys: 1, mln: 1 }
  };

  if (typeof document === "undefined") {
    module.exports = { collect, rawOffset, maySplit, sentenceBreaks, preparedBreaks, simpleBreaks, splitParagraph };
    return;
  }

  var root = document.documentElement;
  var script = document.currentScript;

  function readOpt(name) {
    var val = script && script.getAttribute ? script.getAttribute(name) : null;
    if (val !== null && val !== undefined && val !== "") return val;
    val = root.getAttribute(name);
    return val !== null && val !== undefined && val !== "" ? val : null;
  }

  function parseBoolOpt(name) {
    var raw = readOpt(name);
    if (raw === null) return null;
    var norm = raw.trim().toLowerCase();
    if (norm === "true" || norm === "1" || norm === "yes" || norm === "on") return true;
    if (norm === "false" || norm === "0" || norm === "no" || norm === "off") return false;
    return null;
  }

  function parseIntOpt(name) {
    var raw = readOpt(name);
    if (raw === null || !/^\d+$/.test(raw.trim())) return null;
    var num = parseInt(raw.trim(), 10);
    return Number.isFinite(num) && num >= 0 ? num : null;
  }

  function parseExtraAbbr(raw) {
    if (!raw) return [];
    return raw.split(/[,\s]+/).map(function (item) { return item.trim(); }).filter(Boolean);
  }

  var wasmSource = readOpt("data-snapper-wasm");
  var defaultOn = readOpt("data-sembr-default") === "on";
  var rawEngine = (readOpt("data-snapper-engine") || "auto").trim().toLowerCase();
  var engine = (rawEngine === "precomputed" || rawEngine === "wasm" || rawEngine === "js" || rawEngine === "auto")
    ? rawEngine
    : "auto";
  var langOpt = (readOpt("data-snapper-lang") || "").trim().toLowerCase();
  var clauseBreaksOpt = parseBoolOpt("data-snapper-clause-breaks");
  var lowercaseStartsOpt = parseBoolOpt("data-snapper-lowercase-starts");
  var maxWidthOpt = parseIntOpt("data-snapper-max-width");
  var extraAbbrRaw = parseExtraAbbr(readOpt("data-snapper-extra-abbr"));
  var extraAbbrMap = Object.create(null);
  (function () {
    var langKey = langOpt.split(/[-_]/)[0];
    var langTable = LANG_ABBREV[langKey];
    if (langTable) {
      for (var k in langTable) {
        if (Object.prototype.hasOwnProperty.call(langTable, k)) extraAbbrMap[k] = 1;
      }
    }
    for (var i = 0; i < extraAbbrRaw.length; i++) {
      var clean = extraAbbrRaw[i].replace(/\.+$/, "").toLowerCase();
      if (clean) extraAbbrMap[clean] = 1;
    }
  })();
  var loading = null;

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
        /(?:^|\s)(?:littlefoot|footnote-ref|footnote-popover|katex|MathJax|no-sembr|snapper-br)(?:\s|$)/.test(classes || "")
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

  function isAbbreviation(before, customMap) {
    var match = before.match(/([A-Za-zÀ-ÖØ-öø-ÿ.]+)$/);
    if (!match) return false;
    var word = match[1];
    var normalized = word.replace(/\.+$/, "").toLowerCase();
    if (ABBREV.test(word) || ABBREV.test(normalized)) return true;
    if (customMap && customMap[normalized]) return true;
    if (/^[A-Za-z]$/.test(word)) return true;
    if (/^(?:[A-Za-z]\.){1,3}[A-Za-z]$/.test(word)) return true;
    return false;
  }

  // Pure-JS fallback sentence splitter so semantic line breaks work with zero build step.
  function simpleBreaks(text, options) {
    var opts = options || {};
    var useClause = opts.clauseBreaks === true;
    var allowLower = opts.lowercaseStarts;
    var customMap = opts.extraAbbrMap || null;
    var re = useClause
      ? /(?:([.!?;:]["')\]}»›”’]*)(\s+)|([。！？؟]+["')\]}»›”’」』】》〉）]*)(\s*))(?=\S)/g
      : /(?:([.!?]["')\]}»›”’]*)(\s+)|([。！？؟]+["')\]}»›”’」』】》〉）]*)(\s*))(?=\S)/g;
    var breaks = [];
    var match;
    while ((match = re.exec(text))) {
      var token = match[1] || match[3];
      var punct = token[0];
      if (punct === ".") {
        var before = text.slice(0, match.index);
        if (/\d$/.test(before) && /^\d/.test(text[re.lastIndex])) continue;
        if (isAbbreviation(before, customMap) || before.endsWith(".")) continue;
        if (allowLower !== true && /^[a-z]/.test(text.slice(re.lastIndex))) continue;
      }
      breaks.push(match.index + token.length);
    }
    return breaks;
  }

  // Positions in text where the formatter put a line break. Only its
  // whitespace decisions are used: the formatter sees plain text, so its
  // output is never written back, and a paragraph whose words change is
  // left alone.
  function sentenceBreaks(text, format) {
    var start = text.search(/\S/);
    if (start === -1) return [];
    var source = text.trim().replace(/\s+/g, " ");
    var output = format(source).trim();
    var te = text.length;
    while (te > start && /\s/.test(text[te - 1])) te--;
    var breaks = [];
    var ti = start;
    var oi = 0;
    while (ti < te && oi < output.length) {
      var tSpace = /\s/.test(text[ti]);
      var oSpace = /\s/.test(output[oi]);
      if (!tSpace && !oSpace) {
        if (text[ti] !== output[oi]) return [];
        ti++;
        oi++;
        continue;
      }
      if (tSpace && oSpace) {
        var gapIndex = ti;
        while (ti < te && /\s/.test(text[ti])) ti++;
        var hasNewline = false;
        while (oi < output.length && /\s/.test(output[oi])) {
          if (output[oi] === "\n") hasNewline = true;
          oi++;
        }
        if (hasNewline) breaks.push(gapIndex);
        continue;
      }
      if (!tSpace && oSpace) {
        var hasNewlineIns = false;
        while (oi < output.length && /\s/.test(output[oi])) {
          if (output[oi] === "\n") hasNewlineIns = true;
          oi++;
        }
        if (!hasNewlineIns) return [];
        if (!IDEOGRAPHIC_BREAK_END.test(text.slice(0, ti))) return [];
        breaks.push(ti);
        continue;
      }
      return [];
    }
    if (ti !== te || oi !== output.length) return [];
    return breaks;
  }

  function maySplit(text, clauseBreaks) {
    if (/[。！？؟]+["')\]}»›”’」』】》〉）]*\s*\S/.test(text)) return true;
    if (clauseBreaks === true) return /[.!?;:]["')\]}»›”’]*\s+\S/.test(text);
    return /[.!?:]["')\]}»›”’]*\s+\S/.test(text);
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
      if (pos <= previous || pos >= text.length) return null;
      var validGap = /\S\s/.test(text.slice(pos - 1, pos + 1));
      var validIdeographic = !validGap && IDEOGRAPHIC_BREAK_END.test(text.slice(0, pos)) && /\S/.test(text[pos]);
      if (!validGap && !validIdeographic) return null;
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
    var doc = p.ownerDocument || document;
    p.dataset.snapperDone = "1";
    var preline = p.dataset.snapperPreline === "1";
    var index = 0;
    for (var i = 0; i < parts.nodes.length && index < breaks.length; i++) {
      var part = parts.nodes[i];
      var value = part.node.data;
      var last = 0;
      var changed = false;
      var fragment = doc.createDocumentFragment();
      while (index < breaks.length && breaks[index] < part.start + part.length) {
        var breakPos = breaks[index++];
        var offset = rawOffset(part, breakPos - part.start);
        var match = value.slice(offset).match(/^\s+/);
        var space = match ? match[0] : "";
        if (!space && !IDEOGRAPHIC_BREAK_END.test(parts.text.slice(0, breakPos))) continue;
        if (preline && space.indexOf("\n") !== -1) continue;
        var prefix = value.slice(last, offset);
        if (prefix) fragment.appendChild(doc.createTextNode(prefix));
        // Keep the original inter-sentence whitespace as visible text so
        // screen readers never glue adjacent sentences together.
        if (space) fragment.appendChild(doc.createTextNode(space));
        var br = doc.createElement("span");
        br.className = "snapper-br";
        br.setAttribute("aria-hidden", "true");
        fragment.appendChild(br);
        last = offset + space.length;
        changed = true;
      }
      if (changed) {
        var tail = value.slice(last);
        if (tail) fragment.appendChild(doc.createTextNode(tail));
        part.node.parentNode.replaceChild(fragment, part.node);
      }
    }
  }

  function paragraphs() {
    var all = document.querySelectorAll("article p, .post-content p, .content p, .yue p");
    var keep = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].closest("header, footer, nav, pre, table, figure, dialog, template, noscript, .no-sembr, .post-code, .byline, .packages-catalog, .search-container, #search-results, .webmentions-container, .footnote-popover, .littlefoot-footnote, .littlefoot__popover, .meerkat-rollup, .meerkat-contributions, .meerkat-filter-empty, .ook-shelf, .collections-controls, .collections-empty, .command-palette, .post-freshness, .cite-this-page, .ttech-comments, .babbler-comments, .babbler-exports, .site-services, .syndication, .article-terms, .series-summary, .series-index, .series-position, .archive-filter")) keep.push(all[i]);
    }
    return keep;
  }

  function resolveWasmUrl(candidate) {
    var raw = typeof candidate === "string" ? candidate.trim() : "";
    if (!raw) return null;
    try {
      var u = new URL(raw, document.baseURI);
      if (u.origin !== location.origin || !/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password) return null;
      return u.href;
    } catch (e) {
      return null;
    }
  }

  function hasWasmCandidate() {
    if (window.__snapperWasm) {
      if (typeof window.__snapperWasm === "function") return true;
      if (typeof window.__snapperWasm === "object" && typeof window.__snapperWasm.formatText === "function") return true;
      if (typeof window.__snapperWasm === "string" && resolveWasmUrl(window.__snapperWasm)) return true;
    }
    return !!resolveWasmUrl(wasmSource);
  }

  function buildWasmFormatter(api) {
    var config = new api.WasmConfig();
    if (clauseBreaksOpt === true && typeof config.set_clause_breaks !== "function") {
      if (typeof config.free === "function") config.free();
      return null;
    }
    if (lowercaseStartsOpt === true && typeof config.set_lowercase_starts !== "function") {
      if (typeof config.free === "function") config.free();
      return null;
    }
    config.set_format(api.WasmFormat.Plaintext);
    if (langOpt && typeof config.set_lang === "function") {
      config.set_lang(langOpt);
    }
    if (clauseBreaksOpt !== null && typeof config.set_clause_breaks === "function") {
      config.set_clause_breaks(clauseBreaksOpt);
    }
    if (lowercaseStartsOpt !== null && typeof config.set_lowercase_starts === "function") {
      config.set_lowercase_starts(lowercaseStartsOpt);
    }
    if (maxWidthOpt !== null && typeof config.set_max_width === "function") {
      config.set_max_width(maxWidthOpt);
    }
    if (typeof config.add_abbreviation === "function") {
      for (var i = 0; i < extraAbbrRaw.length; i++) {
        config.add_abbreviation(extraAbbrRaw[i]);
      }
    }
    return function (text) { return api.formatText(text, config); };
  }

  // Resolves to a function that formats plain text, or to null when the
  // module is not configured or does not load. A failed load can be
  // retried by the next activation.
  function loadFormatter() {
    if (loading) return loading;
    var globalWasm = window.__snapperWasm;
    if (typeof globalWasm === "function") {
      loading = Promise.resolve(function (text) {
        return globalWasm(text, {
          lang: langOpt || undefined,
          clauseBreaks: clauseBreaksOpt,
          lowercaseStarts: lowercaseStartsOpt,
          maxWidth: maxWidthOpt,
          extraAbbreviations: extraAbbrRaw.slice()
        });
      });
      return loading;
    }
    if (globalWasm && typeof globalWasm === "object" && typeof globalWasm.formatText === "function" && globalWasm.WasmConfig) {
      var initGlobal = typeof globalWasm.default === "function" ? Promise.resolve(globalWasm.default()) : Promise.resolve();
      loading = initGlobal.then(function () {
        return buildWasmFormatter(globalWasm);
      }).catch(function () {
        loading = null;
        return null;
      });
      return loading;
    }

    var url = resolveWasmUrl(typeof globalWasm === "string" ? globalWasm : wasmSource);
    if (!url) {
      return Promise.resolve(null);
    }
    loading = import(url).then(function (api) {
      return Promise.resolve(api.default()).then(function () {
        return buildWasmFormatter(api);
      });
    }).catch(function () {
      loading = null;
      return null;
    });
    return loading;
  }

  function applySimple(list) {
    var jsOpts = {
      clauseBreaks: clauseBreaksOpt === true,
      lowercaseStarts: lowercaseStartsOpt,
      extraAbbrMap: extraAbbrMap
    };
    list.forEach(function (p) {
      if (!p.isConnected || p.dataset.snapperDone === "1") return;
      var parts = collect(p);
      splitParagraph(p, parts, simpleBreaks(parts.text, jsOpts));
    });
    root.dataset.sembrActiveEngine = "js";
  }

  function applyParagraphs() {
    var pending = [];
    var usedPrecomputed = false;
    paragraphs().forEach(function (p) {
      if (p.dataset.snapperDone === "1") return;
      var parts = collect(p);
      if (isPreSnapped(parts.text)) p.dataset.snapperPreline = "1";
      if (!p.dataset.snapperCuts && maxWidthOpt === null && !maySplit(parts.text, clauseBreaksOpt === true)) return;

      if (engine === "js") {
        pending.push(p);
        return;
      }

      if (engine === "auto" || engine === "precomputed") {
        var positions = preparedBreaks(parts.text, p.dataset.snapperCuts);
        if (positions) {
          splitParagraph(p, parts, positions);
          usedPrecomputed = true;
          return;
        }
      }

      if (engine !== "precomputed") pending.push(p);
    });

    if (engine === "precomputed") {
      root.dataset.sembrActiveEngine = "precomputed";
      return;
    }

    if (engine === "js") {
      if (pending.length) applySimple(pending);
      else root.dataset.sembrActiveEngine = "js";
      return;
    }

    if (!pending.length) {
      if (usedPrecomputed) {
        root.dataset.sembrActiveEngine = "precomputed";
      } else if (!root.dataset.sembrActiveEngine) {
        root.dataset.sembrActiveEngine = engine === "wasm" ? "wasm" : (hasWasmCandidate() ? "wasm" : "js");
      }
      return;
    }

    if (engine === "auto" && !hasWasmCandidate()) {
      applySimple(pending);
      return;
    }

    loadFormatter().then(function (format) {
      if (root.getAttribute("data-sembr") !== "on") return;
      if (!format) {
        if (engine === "auto" || engine === "wasm") applySimple(pending);
        return;
      }
      pending.forEach(function (p) {
        if (!p.isConnected || p.dataset.snapperDone === "1") return;
        var parts = collect(p);
        try {
          splitParagraph(p, parts, sentenceBreaks(parts.text, format));
        } catch (e) {
          // Keep the original text when a paragraph cannot be formatted.
        }
      });
      root.dataset.sembrActiveEngine = "wasm";
    });
  }

  function syncButtons(on) {
    var buttons = document.querySelectorAll(TOGGLE_SELECTOR);
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].hidden = false;
      buttons[i].setAttribute("aria-pressed", on ? "true" : "false");
      var state = buttons[i].querySelector(".sembr-state");
      if (state && state.textContent !== (on ? "on" : "off")) state.textContent = on ? "on" : "off";
    }
  }

  function setSembr(on, persist) {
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
    var selectors = "p, " + TOGGLE_SELECTOR;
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

  function readSavedState() {
    var saved = null;
    try {
      saved = window.localStorage.getItem(STORAGE_KEY);
    } catch (e) {}
    return saved === "on" || (saved !== "off" && defaultOn);
  }

  function init() {
    setSembr(readSavedState(), false);

    document.addEventListener("click", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(TOGGLE_SELECTOR) : null;
      if (btn) window.toggleSembr();
    });

    if (typeof window.addEventListener === "function") {
      window.addEventListener("storage", function (e) {
        if (!e || (e.key !== null && e.key !== STORAGE_KEY)) return;
        setSembr(readSavedState(), false);
      });
      window.addEventListener("pageshow", function (e) {
        if (e && e.persisted) setSembr(readSavedState(), false);
      });
    }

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
