(() => {
  const section = document.getElementById("not-found-suggestions");
  const list = document.getElementById("not-found-suggestions-list");
  if (!section || !list) return;
  if (!section.hasAttribute("aria-live")) {
    section.setAttribute("aria-live", "polite");
  }

  const input = document.getElementById("not-found-search-input");
  const rawIndex = (section.dataset.index || "").trim();
  if (!rawIndex) return;

  const STOPWORDS = new Set([
    "posts", "post", "blog", "snippets", "snippet", "tags", "tag",
    "categories", "category", "series", "page", "pages", "index",
    "html", "htm", "amp", "en", "fr", "the", "and", "for", "with"
  ]);

  function safeLocalUrl(raw) {
    if (typeof raw !== "string" || !raw.trim() || raw.trim().startsWith("//")) return "";
    try {
      const parsed = new URL(raw.trim(), location.origin);
      if (parsed.origin === location.origin && /^https?:$/.test(parsed.protocol) && !parsed.username && !parsed.password) {
        return parsed.href;
      }
    } catch {
      return "";
    }
    return "";
  }

  function tokenize(text) {
    return String(text || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  }

  function extractQueryTokens(pathname) {
    let decoded = pathname || "";
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // Keep raw pathname when malformed percent-encoding is present.
    }
    const rawTokens = tokenize(decoded);
    const filtered = rawTokens.filter(t => t.length >= 2 && !STOPWORDS.has(t) && !/^(?:19|20)\d{2}$/.test(t) && !/^\d{1,2}$/.test(t));
    if (filtered.length) return filtered;
    return rawTokens.filter(t => t.length >= 2 && t !== "html" && t !== "index");
  }

  function bigrams(str) {
    const clean = str.replace(/[^a-z0-9]/g, "");
    const out = new Map();
    if (clean.length < 2) return out;
    for (let i = 0; i < clean.length - 1; i++) {
      const bg = clean.slice(i, i + 2);
      out.set(bg, (out.get(bg) || 0) + 1);
    }
    return out;
  }

  function diceSimilarity(a, b) {
    const bgA = bigrams(a);
    const bgB = bigrams(b);
    let sizeA = 0;
    let sizeB = 0;
    let overlap = 0;
    for (const v of bgA.values()) sizeA += v;
    for (const v of bgB.values()) sizeB += v;
    if (!sizeA || !sizeB) return 0;
    for (const [k, v] of bgA.entries()) {
      const bv = bgB.get(k);
      if (bv) overlap += Math.min(v, bv);
    }
    return (2 * overlap) / (sizeA + sizeB);
  }

  function scoreRow(row, queryTokens, slugText) {
    const titleText = String(row.title || "").toLowerCase();
    const linkText = String(row.link || "").toLowerCase();
    const slugTokens = new Set(tokenize(linkText));
    const titleTokens = new Set(tokenize(titleText));
    const tagStr = Array.isArray(row.tags) ? row.tags.join(" ") : typeof row.tags === "string" ? row.tags : "";
    const catStr = Array.isArray(row.categories) ? row.categories.join(" ") : typeof row.categories === "string" ? row.categories : "";
    const taxTokens = new Set([
      ...tokenize(tagStr),
      ...tokenize(catStr)
    ]);
    const bodyText = String(row.contents || "").toLowerCase();

    let score = 0;
    for (const token of queryTokens) {
      if (slugTokens.has(token)) score += 6;
      else if (linkText.includes(token)) score += 3.5;

      if (titleTokens.has(token)) score += 5;
      else if (titleText.includes(token)) score += 2.5;

      if (taxTokens.has(token)) score += 3;
      else if (token.length >= 4 && bodyText.includes(token)) score += 0.75;
    }

    const linkParts = linkText.split("/").filter(Boolean);
    const entrySlug = linkParts[linkParts.length - 1] || "";
    const simSlug = diceSimilarity(slugText, entrySlug);
    const simTitle = diceSimilarity(slugText, titleText);
    score += Math.max(simSlug * 8, simTitle * 6);

    return score;
  }

  const queryTokens = extractQueryTokens(location.pathname);
  if (!queryTokens.length) return;

  if (input && !input.value.trim()) {
    input.value = queryTokens.join(" ");
  }

  const indexUrl = safeLocalUrl(rawIndex);
  if (!indexUrl) return;
  const slugText = queryTokens.join(" ");

  fetch(indexUrl, { credentials: "same-origin" })
    .then(res => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then(rows => {
      if (!Array.isArray(rows) || !rows.length) return;
      const ranked = rows
        .map(row => ({ row, score: scoreRow(row, queryTokens, slugText) }))
        .filter(item => item.score >= 1.8)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      if (!ranked.length) return;

      const frag = document.createDocumentFragment();
      for (const { row } of ranked) {
        const href = safeLocalUrl(row.link);
        if (!href) continue;
        const li = document.createElement("li");
        li.className = "not-found-suggestions__item";

        const a = document.createElement("a");
        a.className = "not-found-suggestions__link";
        a.href = href;
        a.textContent = row.title || row.link;
        li.appendChild(a);

        const metaParts = [row.date, row.section].filter(Boolean);
        if (metaParts.length) {
          const meta = document.createElement("span");
          meta.className = "not-found-suggestions__meta";
          meta.textContent = metaParts.join(" · ");
          li.appendChild(meta);
        }

        frag.appendChild(li);
      }

      if (frag.childElementCount > 0) {
        list.replaceChildren(frag);
        section.hidden = false;
      }
    })
    .catch(() => {
      // Progressive enhancement: leave fallback 404 search form intact.
    });
})();
