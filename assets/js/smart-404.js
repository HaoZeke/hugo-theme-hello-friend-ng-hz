(() => {
  const section = document.getElementById("not-found-suggestions");
  const list = document.getElementById("not-found-suggestions-list");
  const status = document.getElementById("not-found-suggestions-status");
  if (!section || !list) return;

  const rawIndex = (section.dataset.index || "").trim();
  if (!rawIndex) return;

  const STOPWORDS = new Set([
    "posts", "post", "blog", "snippets", "snippet", "tags", "tag",
    "categories", "category", "series", "page", "pages", "index",
    "html", "htm", "amp", "en", "fr", "the", "and", "for", "with"
  ]);

  function safeLocalUrl(raw, baseUrl) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("//")) return "";
    try {
      const base = trimmed.startsWith("/") ? location.origin : (baseUrl || location.href);
      const parsed = new URL(trimmed, base);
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
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  }

  function extractQueryTokens(pathname) {
    const capped = String(pathname || "").slice(0, 512);
    let decoded = capped;
    try {
      decoded = decodeURIComponent(capped);
    } catch {
      // Keep raw pathname when malformed percent-encoding is present.
    }
    const rawTokens = tokenize(decoded.slice(0, 512));
    const filtered = rawTokens.filter(t => t.length >= 2 && !STOPWORDS.has(t) && !/^(?:19|20)\d{2}$/.test(t) && !/^\d{1,2}$/.test(t));
    const chosen = filtered.length
      ? filtered
      : rawTokens.filter(t => t.length >= 2 && t !== "html" && t !== "index");
    return chosen.slice(0, 16);
  }

  function bigrams(str) {
    const clean = String(str || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, "");
    const chars = Array.from(clean);
    const out = new Map();
    if (chars.length < 2) return out;
    for (let i = 0; i < chars.length - 1; i++) {
      const bg = chars[i] + chars[i + 1];
      out.set(bg, (out.get(bg) || 0) + 1);
    }
    return out;
  }

  function bigramStats(str) {
    const map = bigrams(str);
    let size = 0;
    for (const v of map.values()) size += v;
    return { map, size };
  }

  function diceSimilarity(statsA, b) {
    if (!statsA.size) return 0;
    const statsB = bigramStats(b);
    if (!statsB.size) return 0;
    let overlap = 0;
    for (const [k, v] of statsA.map.entries()) {
      const bv = statsB.map.get(k);
      if (bv) overlap += Math.min(v, bv);
    }
    return (2 * overlap) / (statsA.size + statsB.size);
  }

  function scoreRow(row, queryTokens, queryBigrams) {
    if (!row || typeof row !== "object") return 0;
    const titleText = String(row.title || "").toLowerCase();
    let rawLink = String(row.link || "");
    try {
      rawLink = decodeURIComponent(rawLink);
    } catch {
      // Keep raw link when percent-encoding is malformed.
    }
    const linkText = rawLink.toLowerCase();
    const slugTokens = new Set(tokenize(linkText));
    const titleTokens = new Set(tokenize(titleText));
    const tags = Array.isArray(row.tags) ? row.tags : [];
    const categories = Array.isArray(row.categories) ? row.categories : [];
    const taxTokens = new Set([
      ...tokenize(tags.join(" ")),
      ...tokenize(categories.join(" "))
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
    const simSlug = diceSimilarity(queryBigrams, entrySlug);
    const simTitle = diceSimilarity(queryBigrams, titleText);
    score += Math.max(simSlug * 8, simTitle * 6);

    return score;
  }

  const queryTokens = extractQueryTokens(location.pathname);
  if (!queryTokens.length) return;

  const indexUrl = safeLocalUrl(rawIndex);
  if (!indexUrl) return;
  const slugText = queryTokens.join(" ");
  const queryBigrams = bigramStats(slugText);

  fetch(indexUrl, { credentials: "same-origin" })
    .then(res => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then(rows => {
      if (!Array.isArray(rows) || !rows.length) return;
      const ranked = rows
        .filter(row => row && typeof row === "object")
        .map(row => ({ row, score: scoreRow(row, queryTokens, queryBigrams) }))
        .filter(item => item.score >= 1.8)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      if (!ranked.length) return;

      const frag = document.createDocumentFragment();
      for (const { row } of ranked) {
        const href = safeLocalUrl(row.link, indexUrl);
        if (!href) continue;
        const li = document.createElement("li");
        li.className = "not-found-suggestions__item";

        const a = document.createElement("a");
        a.className = "not-found-suggestions__link";
        a.href = href;
        a.textContent = String(row.title || row.link);
        li.appendChild(a);

        const metaParts = [row.date, row.section]
          .filter(part => typeof part === "string" || typeof part === "number")
          .map(part => String(part).trim())
          .filter(Boolean);
        if (metaParts.length) {
          const meta = document.createElement("span");
          meta.className = "not-found-suggestions__meta";
          meta.textContent = metaParts.join(" · ");
          li.appendChild(meta);
        }

        frag.appendChild(li);
      }

      const count = frag.childElementCount;
      if (count > 0) {
        list.replaceChildren(frag);
        section.hidden = false;
        if (status) {
          status.textContent = count === 1
            ? "Found 1 suggested page"
            : `Found ${count} suggested pages`;
        }
      }
    })
    .catch(() => {
      // Progressive enhancement: leave fallback 404 navigation links intact.
    });
})();
