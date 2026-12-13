// Snapper semantic line breaks reader toggle
(function () {
  var STORAGE_KEY = "sembr";
  var STYLE_ID = "snapper-sembr-style";
  var ABBREV = /^(?:dr|prof|mr|mrs|ms|st|fig|figs|eq|eqs|sec|ch|no|vol|rev|gen|col|lt|sr|jr|vs|etc|al|e\.g|i\.e|cf|ca|ehf|inc|ltd|co|corp|dept|univ|jan|feb|mar|apr|aug|sept|oct|nov|dec|pp|ed|eds|ref|refs|est|approx|viz)$/i;
  var SKIP_TAGS = { CODE: 1, PRE: 1, KBD: 1, SAMP: 1, SCRIPT: 1, STYLE: 1, SVG: 1, MATH: 1, BUTTON: 1 };

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent =
      '[data-sembr="on"] [data-snapper-preline="1"]{white-space:pre-line;}' +
      '[data-sembr="on"] .snapper-br{display:block;height:0;overflow:hidden;}' +
      'button.sembr-toggle,.sembr-toggle{display:inline;width:auto;min-width:0;margin:0;padding:0 2px;border:0;border-bottom:1px dashed currentColor;border-radius:0;background:transparent;box-shadow:none;font:inherit;font-weight:inherit;line-height:inherit;color:inherit;vertical-align:baseline;appearance:none;cursor:pointer;opacity:.85;}' +
      'button.sembr-toggle:hover,.sembr-toggle:hover,[data-sembr="on"] .sembr-toggle{opacity:1;}';
    document.head.appendChild(s);
  }

  function isSkippedNode(node) {
    var el = node.parentElement;
    while (el) {
      if (SKIP_TAGS[el.tagName]) return true;
      if (el.classList && (el.classList.contains("katex") || el.classList.contains("MathJax") || el.classList.contains("no-sembr"))) {
        return true;
      }
      if (el.tagName === "P") break;
      el = el.parentElement;
    }
    return false;
  }

  function isAbbreviation(before) {
    var m = before.match(/([A-Za-z.]+)$/);
    if (!m) return false;
    var word = m[1];
    if (ABBREV.test(word)) return true;
    if (/^[A-Za-z]$/.test(word)) return true;
    if (/^(?:[A-Za-z]\.){1,3}[A-Za-z]$/.test(word)) return true;
    return false;
  }

  function isPreSnapped(raw) {
    var trimmed = raw.trim();
    if (trimmed.indexOf("\n") === -1) return false;
    var lines = trimmed.split("\n");
    for (var i = 0; i < lines.length - 1; i++) {
      var line = lines[i].trimEnd();
      if (!line) continue;
      if (!/[.!?:"')\]]$/.test(line)) return false;
    }
    return true;
  }

  function splitParagraph(p) {
    if (p.dataset.snapperDone === "1") return;
    p.dataset.snapperDone = "1";
    if (isPreSnapped(p.textContent || "")) {
      p.dataset.snapperPreline = "1";
      return;
    }

    var walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    var n;
    while ((n = walker.nextNode())) {
      if (!isSkippedNode(n) && n.nodeValue && /[.!?]/.test(n.nodeValue)) {
        nodes.push(n);
      }
    }

    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var text = node.nodeValue;
      var re = /([.!?]["')\]]*)([ \t]+)(?=[^\s]|$)/g;
      var match;
      var lastIdx = 0;
      var frag = null;

      while ((match = re.exec(text)) !== null) {
        var punct = match[1];
        var space = match[2];
        var endOfPunct = match.index + punct.length;
        var afterSpaceIdx = endOfPunct + space.length;

        if (afterSpaceIdx >= text.length && !node.nextSibling) continue;
        if (punct.charAt(0) === ".") {
          var beforeDot = text.slice(0, match.index);
          if (/\d$/.test(beforeDot) && afterSpaceIdx < text.length && /^\d/.test(text.charAt(afterSpaceIdx))) {
            continue;
          }
          if (isAbbreviation(beforeDot)) continue;
          if (/\.{2,}$/.test(beforeDot + ".")) continue;
        }

        if (!frag) frag = document.createDocumentFragment();
        frag.appendChild(document.createTextNode(text.slice(lastIdx, endOfPunct)));
        var br = document.createElement("span");
        br.className = "snapper-br";
        br.setAttribute("aria-hidden", "true");
        br.textContent = space;
        frag.appendChild(br);
        lastIdx = afterSpaceIdx;
      }

      if (frag) {
        if (lastIdx < text.length) {
          frag.appendChild(document.createTextNode(text.slice(lastIdx)));
        }
        node.parentNode.replaceChild(frag, node);
      }
    }
  }

  function applyParagraphs() {
    var paras = document.querySelectorAll("main p, article p, .post-content p, .content p");
    for (var i = 0; i < paras.length; i++) {
      var p = paras[i];
      if (p.closest("header, footer, nav, pre, table, figure, .no-sembr")) continue;
      splitParagraph(p);
    }
  }

  function syncButtons(on) {
    var buttons = document.querySelectorAll(".sembr-toggle");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute("aria-pressed", on ? "true" : "false");
      var state = buttons[i].querySelector(".sembr-state");
      if (state) state.textContent = on ? "on" : "off";
    }
  }

  function setSembr(on, persist) {
    injectStyle();
    document.documentElement.setAttribute("data-sembr", on ? "on" : "off");
    if (on) applyParagraphs();
    syncButtons(on);
    if (persist) {
      try {
        window.localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
      } catch (e) {}
    }
  }

  window.toggleSembr = function () {
    var current = document.documentElement.getAttribute("data-sembr") === "on";
    setSembr(!current, true);
  };

  function init() {
    var saved = false;
    try {
      saved = window.localStorage.getItem(STORAGE_KEY) === "on";
    } catch (e) {}
    setSembr(saved, false);

    document.addEventListener("click", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(".sembr-toggle") : null;
      if (btn) window.toggleSembr();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
