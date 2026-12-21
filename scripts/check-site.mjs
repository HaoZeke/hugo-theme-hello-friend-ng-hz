// Check the pages Hugo publishes. No request should depend on a live server.
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

async function loadParse5() {
  try {
    return await import("parse5");
  } catch {
    const searchDirs = [process.cwd()];
    if (process.env.NODE_PATH) {
      for (const dir of process.env.NODE_PATH.split(delimiter).filter(Boolean)) {
        searchDirs.push(resolve(dir));
      }
    }
    for (const dir of searchDirs) {
      try {
        const req = createRequire(join(dir, "__resolve__.cjs"));
        return await import(pathToFileURL(req.resolve("parse5")).href);
      } catch {
        // Try next search directory.
      }
    }
    throw new Error("Missing `parse5` dependency. Install it (`npm i -D parse5`) or include it in NODE_PATH.");
  }
}

const { parse, parseFragment } = await loadParse5();

const DEFAULT_SECTIONS = ["posts", "snippets"];
const LABELABLE = new Set(["button", "input", "meter", "output", "progress", "select", "textarea"]);

const attr = (node, name) => node.attrs?.find(x => x.name === name)?.value;
const has = (node, name) => attr(node, "class")?.split(/\s+/).includes(name) ?? false;
const content = node => node.value ?? (node.childNodes || []).map(content).join("");
const label = node => content(node).replace(/\s+/g, " ").trim();
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function* elements(node) {
  if (node?.tagName) yield node;
  for (const child of node?.childNodes || []) yield* elements(child);
}

function links(node) {
  return [...elements(node)].filter(n => n.tagName === "a");
}

function normalizeSections(value) {
  const raw = Array.isArray(value) ? value : String(value ?? "").split(",");
  return [...new Set(raw.map(s => String(s).trim().replace(/^\/+|\/+$/g, "")).filter(Boolean))];
}

function normalizeBasePath(value) {
  if (!value) return "/";
  const cleaned = "/" + String(value).trim().replace(/^\/+|\/+$/g, "");
  return cleaned === "/" ? "/" : cleaned + "/";
}

function stripLangPrefix(path, langPrefix) {
  if (!langPrefix) return path;
  if (path === langPrefix + "/") return "/";
  if (path.startsWith(langPrefix + "/")) return path.slice(langPrefix.length);
  return path;
}

function isSeriesArchivePath(path, langPrefix = "") {
  return /^\/series\/[^/]+\/$/.test(stripLangPrefix(path, langPrefix));
}

function detectLangPrefix(groupPaths) {
  if (groupPaths.includes("/")) return "";
  const homeCandidates = groupPaths.filter(p => /^\/[A-Za-z0-9_-]+\/$/.test(p));
  if (homeCandidates.length === 1) return homeCandidates[0].slice(0, -1);
  if (homeCandidates.length > 1) {
    for (const candidate of homeCandidates) {
      const prefix = candidate.slice(0, -1);
      if (groupPaths.every(p => p === candidate || p.startsWith(candidate))) return prefix;
    }
  }
  return "";
}

function makeArticleMatcher(sections) {
  if (!sections.length) return () => false;
  const group = sections.map(escapeRegex).join("|");
  const articleRe = new RegExp(`^/(?:${group})/.+/$`);
  const paginatorRe = new RegExp(`^/(?:${group})/page/\\d+/$`);
  return (path, langPrefix = "") => {
    const stripped = stripLangPrefix(path, langPrefix);
    return articleRe.test(stripped) && !paginatorRe.test(stripped);
  };
}

function localPath(url) {
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    throw Error("Malformed URL " + url);
  }
  if (path.split("/").includes("..") || path.includes("\0") || path.includes("\\")) {
    throw Error("Unsafe URL " + url);
  }
  return path;
}

function toSitePath(url, basePath) {
  const path = localPath(url);
  if (basePath === "/") return path;
  const prefix = basePath.slice(0, -1);
  if (path === prefix) return "/";
  if (path.startsWith(basePath)) return "/" + path.slice(basePath.length);
  return null;
}

function siteUrl(sitePath, base) {
  return new URL(sitePath.replace(/^\/+/, ""), base);
}

function resolveSitePath(href, from, base, basePath) {
  if (!href) return null;
  let url;
  try {
    url = new URL(href, siteUrl(from, base));
  } catch {
    return null;
  }
  if (url.origin !== base.origin) return null;
  try {
    return toSitePath(url, basePath);
  } catch {
    return null;
  }
}

function dirSegments(pathname) {
  const parts = pathname.split("/").filter(Boolean);
  return pathname.endsWith("/") ? parts : parts.slice(0, -1);
}

function detectBasePath(locStrings, exists, excludeRootSitemap = false) {
  const first = new URL(locStrings[0]);
  const sameOrigin = [];
  for (const raw of locStrings) {
    try {
      const url = new URL(raw);
      if (url.origin === first.origin) sameOrigin.push(url);
    } catch {
      // Invalid sitemap URLs are reported during page loading.
    }
  }
  let common = dirSegments(localPath(first));
  for (const url of sameOrigin.slice(1)) {
    const segs = dirSegments(localPath(url));
    let i = 0;
    while (i < common.length && i < segs.length && common[i] === segs[i]) i++;
    common = common.slice(0, i);
    if (!common.length) break;
  }
  for (let len = common.length; len >= 0; len--) {
    const candidate = len ? "/" + common.slice(0, len).join("/") + "/" : "/";
    const rel = toSitePath(first, candidate);
    if (rel && (!excludeRootSitemap || rel !== "/sitemap.xml") && exists(rel)) return candidate;
  }
  return common.length ? "/" + common.join("/") + "/" : "/";
}

// Check prose paragraphs for split TeX display delimiters while leaving code spans alone.
function splitDisplay(paragraph) {
  const text = node => node.tagName === "code" ? "" :
    node.value ?? (node.childNodes || []).map(text).join("");
  const stack = [];
  for (const token of text(paragraph).matchAll(/(?<!\\)\\(?:([\[\]])|(begin|end)\{([a-zA-Z*]+)\})/g)) {
    const [, bracket, action, env] = token;
    if (bracket === "[" || action === "begin") stack.push(env || "]");
    else if (stack.pop() !== (env || "]")) return true;
  }
  return stack.length !== 0;
}

function sourceRow(el, name, ctx) {
  const series = has(el, "series-entry");
  const fields = [...elements(el)];
  const titles = fields.filter(node => has(node, series ? "series-part" : "archive-title"));
  const sources = fields.filter(node => has(node, series ? "series-source" : "archive-source"));
  const title = titles[0];
  const path = title && (attr(title, "aria-current") === "page"
    ? name
    : resolveSitePath(attr(title, "href"), name, ctx.base, ctx.basePath));
  if (titles.length !== 1 || !path) ctx.report(name, "missing or ambiguous article link");
  for (const link of sources) {
    let valid = false;
    const href = attr(link, "href");
    if (link.tagName === "a" && href && path && attr(link, "aria-label")?.startsWith("Code for ")) {
      try {
        const url = new URL(href, siteUrl(name, ctx.base));
        valid = url.origin === ctx.base.origin &&
          toSitePath(url, ctx.basePath) === path &&
          url.hash === "#article-code";
      } catch {
        valid = false;
      }
    }
    if (!valid) ctx.report(name, "wrong code link for " + path);
  }
  return { path, count: sources.length };
}

function normalizeAuthors(raw) {
  if (raw == null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const names = [];
  for (const entry of list) {
    if (typeof entry === "string" && entry.trim()) {
      names.push(entry.trim());
    } else if (entry && typeof entry === "object" && typeof entry.name === "string" && entry.name.trim()) {
      names.push(entry.name.trim());
    } else {
      return null;
    }
  }
  return names;
}

function sameAuthors(raw, expected) {
  const actual = normalizeAuthors(raw);
  return Array.isArray(actual) && actual.length === expected.length &&
    actual.every((name, i) => name === expected[i]);
}

function isBlogPosting(node) {
  const type = node?.["@type"];
  return type === "BlogPosting" || (Array.isArray(type) && type.includes("BlogPosting"));
}

function checkAuthors(doc, name, strictAuthors, report) {
  const names = [];
  const metadata = new Map();
  const posts = [];
  let entries = 0;
  for (const el of elements(doc)) {
    if (has(el, "h-entry")) entries++;
    if (has(el, "p-author")) names.push(label(el));
    if (el.tagName === "meta" && attr(el, "name")) {
      metadata.set(attr(el, "name"), attr(el, "content") ?? "");
    }
    if (el.tagName === "script" && attr(el, "type") === "application/ld+json") {
      try {
        const schema = JSON.parse(content(el));
        const nodes = Array.isArray(schema)
          ? schema
          : Array.isArray(schema?.["@graph"])
            ? schema["@graph"]
            : [schema];
        for (const node of nodes) {
          if (isBlogPosting(node)) posts.push(node);
        }
      } catch {
        report(name, "invalid JSON-LD");
      }
    }
  }
  if (strictAuthors) {
    if (entries !== 1 || !names.length || names.some(n => !n) ||
        metadata.get("author") !== names.join(", ")) {
      report(name, "inconsistent article byline");
    }
    if (posts.length !== 1 || !sameAuthors(posts[0].author, names)) {
      report(name, "wrong BlogPosting author");
    }
    return names;
  }
  if (names.length && names.every(Boolean)) return names;
  if (posts.length === 1) {
    const ldAuthors = normalizeAuthors(posts[0].author);
    if (ldAuthors?.length) return ldAuthors;
  }
  const metaAuthor = metadata.get("author")?.trim();
  if (metaAuthor) return metaAuthor.split(",").map(s => s.trim()).filter(Boolean);
  return [];
}

function inspect(doc, name, ctx, fragment = false) {
  const ids = new Set();
  const byId = new Map();
  const refs = [];
  const parts = [];
  const positions = new Map();
  const topics = new Map();
  const readingLists = new Map();
  const rows = [];
  const checkboxes = [];
  const labelsFor = new Set();
  const wrapped = new Set();
  let hasCheckout = false;
  const archive = isSeriesArchivePath(name, ctx.langPrefix || "");
  let main = 0;
  let headings = 0;
  let title = "";

  for (const el of elements(doc)) {
    const tag = el.tagName;
    const id = attr(el, "id");
    if (id) {
      if (ids.has(id)) ctx.report(name, "duplicate #" + id);
      ids.add(id);
      byId.set(id, el);
    }
    if (tag === "label" && label(el)) {
      const target = attr(el, "for");
      if (target) {
        labelsFor.add(target);
      } else {
        const control = [...elements(el)].find(node =>
          LABELABLE.has(node.tagName) &&
          (node.tagName !== "input" || attr(node, "type")?.toLowerCase() !== "hidden"));
        if (control) wrapped.add(control);
      }
    }
    if (tag === "input" && attr(el, "type")?.toLowerCase() === "checkbox") checkboxes.push(el);
    if (tag === "aside" && id === "article-code" && has(el, "post-code")) hasCheckout = true;
    if (has(el, "archive-entry") || has(el, "series-entry")) rows.push(sourceRow(el, name, ctx));
    if (tag === "main") main++;
    if (tag === "h1") {
      title = label(el);
      headings++;
    }
    if (tag === "img" && !attr(el, "alt")?.trim() &&
        !["presentation", "none"].includes(attr(el, "role")) && attr(el, "aria-hidden") !== "true") {
      ctx.report(name, "missing alt for " + attr(el, "src"));
    }
    if (tag === "p" && splitDisplay(el)) ctx.report(name, "split display math delimiter");
    const ref = tag === "a"
      ? attr(el, "href")
      : ["img", "source", "audio", "video"].includes(tag)
        ? attr(el, "src")
        : null;
    if (ref) refs.push(ref);
    if (archive && has(el, "series-part") && tag === "a") {
      parts.push(resolveSitePath(ref, name, ctx.base, ctx.basePath));
    }
    if (tag === "nav" && has(el, "series-index")) {
      const series = resolveSitePath(attr(links(el)[0] || {}, "href"), name, ctx.base, ctx.basePath);
      const entries = [...elements(el)].filter(node => has(node, "series-part"));
      const current = node => attr(node, "aria-current") === "page";
      if (!series || readingLists.has(series) || entries.filter(current).length !== 1) {
        ctx.report(name, "invalid reading list for " + series);
      }
      readingLists.set(
        series,
        entries.map(node => current(node) ? name : resolveSitePath(attr(node, "href"), name, ctx.base, ctx.basePath)),
      );
    }
    if (has(el, "series-position")) {
      const group = links(el);
      const series = resolveSitePath(attr(group[0] || {}, "href"), name, ctx.base, ctx.basePath);
      const adjacent = prefix => group
        .filter(a => attr(a, "aria-label")?.startsWith(prefix))
        .map(a => resolveSitePath(attr(a, "href"), name, ctx.base, ctx.basePath));
      if (!series || positions.has(series)) ctx.report(name, "invalid series navigation");
      positions.set(series, {
        position: label(el).match(/Part \d+ of \d+/)?.[0],
        previous: adjacent("Previous part,"),
        next: adjacent("Next part,"),
      });
    }
    if (has(el, "article-terms")) {
      for (const a of links(el)) {
        const termPath = resolveSitePath(attr(a, "href"), name, ctx.base, ctx.basePath);
        if (termPath) topics.set(termPath, label(a));
      }
    }
  }

  for (const box of checkboxes) {
    const id = attr(box, "id");
    const labelledBy = (attr(box, "aria-labelledby") || "").trim().split(/\s+/).filter(Boolean);
    const named = Boolean(
      attr(box, "aria-label")?.trim() ||
      attr(box, "title")?.trim() ||
      (id && labelsFor.has(id)) ||
      wrapped.has(box) ||
      labelledBy.some(ref => byId.has(ref) && label(byId.get(ref))),
    );
    if (!named) ctx.report(name, "unlabelled checkbox");
  }

  if (!fragment && (main !== 1 || headings !== 1 || !title)) {
    ctx.report(name, "expected one main and one named h1");
  }
  const authors = !fragment && ctx.isArticle(name)
    ? checkAuthors(doc, name, ctx.strictAuthors, ctx.report)
    : [];
  return { ids, refs, parts, positions, topics, title, readingLists, rows, hasCheckout, authors };
}

function checkOrder(pages, report) {
  for (const [url, { parts, positions, readingLists, rows, langPrefix }] of pages) {
    for (const { path, count } of rows) {
      const target = pages.get(path);
      if (!target || count !== Number(target.hasCheckout)) {
        report(url, "wrong code link count for " + path);
      }
    }
    if (isSeriesArchivePath(url, langPrefix || "") && !parts.length) report(url, "empty series");
    if (new Set(parts).size !== parts.length) report(url, "duplicate series entry");
    parts.forEach((part, i) => {
      const nav = pages.get(part)?.positions.get(url);
      const number = "Part " + (i + 1) + " of " + parts.length;
      if (nav?.position !== number || nav.previous.join() !== (parts[i - 1] || "") ||
          nav.next.join() !== (parts[i + 1] || "")) {
        report(url, "wrong reading order at " + part);
      }
    });
    for (const series of positions.keys()) {
      if (!pages.get(series)?.parts.includes(url)) report(url, "absent from " + series);
    }
    for (const [series, list] of readingLists) {
      const archive = pages.get(series)?.parts;
      if (!positions.has(series) || !archive || archive.length !== list.length ||
          list.some((path, i) => path !== archive[i])) {
        report(url, "wrong chapter list for " + series);
      }
    }
  }
}

function checkIndex(raw, articles, pages, base, basePath, report, langPrefix = "", labelName = "index.json") {
  let index;
  try {
    index = JSON.parse(raw);
  } catch {
    report(labelName, "invalid JSON");
    return 0;
  }
  if (!Array.isArray(index)) {
    report(labelName, "expected array");
    return 0;
  }
  const seen = new Set();
  for (const entry of index) {
    let url;
    let path = null;
    try {
      url = new URL(entry?.link, base);
      path = toSitePath(url, basePath);
    } catch {
      url = null;
    }
    const page = path ? pages.get(path) : undefined;
    const relPath = path ? stripLangPrefix(path, langPrefix) : null;
    if (!url || url.origin !== base.origin || !path || !articles.has(path) || seen.has(path) ||
        !entry.title || entry.section !== relPath.split("/")[1]) {
      report(labelName, "invalid entry " + (path ?? entry?.link));
      continue;
    }
    seen.add(path);
    const terms = Array.isArray(entry.terms) ? entry.terms : [];
    const seenTerms = new Set();
    for (const item of terms) {
      const { kind, title, path: term } = item || {};
      const termPath = resolveSitePath(term, "/", base, basePath);
      const termRel = termPath ? stripLangPrefix(termPath, langPrefix) : null;
      if (!termPath || !kind || !termRel.startsWith("/" + kind + "/") || !title ||
          seenTerms.has(termPath) || pages.get(termPath)?.title !== title ||
          page?.topics.get(termPath) !== title) {
        report(path, "inconsistent topic " + term + " in search");
      } else {
        seenTerms.add(termPath);
      }
    }
    if (page && seenTerms.size !== page.topics.size) report(path, "missing topics in search");
  }
  for (const path of articles) {
    if (!seen.has(path)) report(labelName, "missing " + path);
  }
  return seen.size;
}

function checkFeed(raw, articles, pages, ctx, checkLinks, feedLimit, labelName = "feed.json") {
  let feed;
  try {
    feed = JSON.parse(raw);
  } catch {
    ctx.report(labelName, "invalid JSON");
    return 0;
  }
  if (!Array.isArray(feed?.items)) {
    ctx.report(labelName, "expected items array");
    return 0;
  }
  const items = feed.items;
  if (feedLimit != null) {
    if (items.length !== Math.min(feedLimit, articles.size)) {
      ctx.report(labelName, "unexpected entry count");
    }
  } else if (items.length > articles.size || (articles.size > 0 && items.length === 0)) {
    ctx.report(labelName, "unexpected entry count");
  }
  const seen = new Set();
  let last = Infinity;
  for (const item of items) {
    let url;
    let path = null;
    try {
      url = new URL(item?.url, ctx.base);
      path = toSitePath(url, ctx.basePath);
    } catch {
      url = null;
    }
    const date = Date.parse(item?.date_published);
    if (!url || url.origin !== ctx.base.origin || !path || !articles.has(path) || seen.has(path) ||
        item.id !== item.url || !item.title || !item.content_html ||
        !Number.isFinite(date) || date > last) {
      ctx.report(labelName, "invalid entry " + (path ?? item?.url));
      continue;
    }
    last = date;
    seen.add(path);
    const name = labelName + " " + path;
    const expectedAuthors = pages.get(path)?.authors || [];
    if (ctx.strictAuthors) {
      if (!sameAuthors(item.authors, expectedAuthors)) ctx.report(name, "wrong feed byline");
    } else if (expectedAuthors.length && item.authors != null && !sameAuthors(item.authors, expectedAuthors)) {
      ctx.report(name, "wrong feed byline");
    }
    const fragment = inspect(parseFragment(item.content_html || ""), name, ctx, true);
    checkLinks(path, fragment.refs, name);
  }
  return seen.size;
}

function unescapeXml(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, entity) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    if (entity.startsWith("#x")) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    return String.fromCodePoint(parseInt(entity.slice(1), 10));
  }).trim();
}

function xmlText(raw) {
  const trimmed = raw.trim();
  const cdata = trimmed.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return cdata ? cdata[1].trim() : unescapeXml(trimmed);
}

function checkRss(xml, feedPath, articles, pages, base, basePath, strictAuthors, report) {
  const items = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)];
  if (!items.length) {
    if (articles.size > 0) report(feedPath, "empty RSS feed");
    return;
  }
  for (const [, body] of items) {
    const linkMatch = body.match(/<link>([\s\S]*?)<\/link>/);
    if (!linkMatch) {
      report(feedPath, "missing item link");
      continue;
    }
    let url;
    let path = null;
    try {
      url = new URL(xmlText(linkMatch[1]), base);
      path = toSitePath(url, basePath);
    } catch {
      report(feedPath, "invalid item link");
      continue;
    }
    if (url.origin !== base.origin || !path || !articles.has(path)) continue;
    const creators = [...body.matchAll(/<dc:creator>([\s\S]*?)<\/dc:creator>/g)].map(m => xmlText(m[1]));
    const expected = pages.get(path)?.authors || [];
    if (strictAuthors) {
      if (!creators.length || creators.length !== expected.length ||
          creators.some((name, i) => name !== expected[i])) {
        report(feedPath + " " + path, "wrong RSS creator");
      }
    } else if (creators.length && expected.length) {
      if (creators.length !== expected.length || creators.some((name, i) => name !== expected[i])) {
        report(feedPath + " " + path, "wrong RSS creator");
      }
    }
  }
}

export function checkSite(read, exists, options = {}) {
  const sections = options.sections !== undefined
    ? normalizeSections(options.sections)
    : DEFAULT_SECTIONS;
  const indexMode = options.indexMode ?? "auto";
  const feedMode = options.feedMode ?? "auto";
  const feedLimit = options.feedLimit ?? null;
  const shouldCheckRss = options.checkRss ?? true;
  const strictAuthors = Boolean(options.strictAuthors);

  const errors = new Set();
  const report = (name, reason) => errors.add(name + ": " + reason);
  const pages = new Map();

  if (!exists("/sitemap.xml")) {
    report("sitemap.xml", "missing sitemap.xml");
    return { pages: 0, articles: 0, index: 0, feed: 0, rss: 0, basePath: "/", errors: [...errors] };
  }

  const rootXml = read("/sitemap.xml");
  const rootFrag = parseFragment(rootXml);
  const rootElements = [...elements(rootFrag)];
  const isSitemapIndex = rootElements.some(el => el.tagName === "sitemapindex" || el.tagName === "sitemap");
  const locStrings = rootElements.filter(el => el.tagName === "loc").map(label).filter(Boolean);
  if (!locStrings.length) {
    report("sitemap.xml", "no URLs in sitemap.xml");
    return { pages: 0, articles: 0, index: 0, feed: 0, rss: 0, basePath: "/", errors: [...errors] };
  }

  let origin;
  try {
    origin = new URL(locStrings[0]).origin;
  } catch {
    report("sitemap.xml", "invalid first URL " + locStrings[0]);
    return { pages: 0, articles: 0, index: 0, feed: 0, rss: 0, basePath: "/", errors: [...errors] };
  }

  const basePath = options.basePath !== undefined
    ? normalizeBasePath(options.basePath)
    : detectBasePath(locStrings, exists, isSitemapIndex);
  const base = new URL(basePath, origin);
  const articleMatcher = makeArticleMatcher(sections);

  const groups = [];
  if (isSitemapIndex) {
    const visited = new Set(["/sitemap.xml"]);
    const queue = locStrings.map(raw => ({ source: "sitemap.xml", raw }));
    while (queue.length) {
      const { source, raw } = queue.shift();
      let url;
      let childPath = null;
      try {
        url = new URL(raw);
        childPath = toSitePath(url, basePath);
      } catch {
        url = null;
      }
      if (!url || url.origin !== base.origin || !childPath || visited.has(childPath)) {
        report(source, "invalid child sitemap " + raw);
        continue;
      }
      visited.add(childPath);
      if (!exists(childPath)) {
        report(source, "missing child sitemap " + childPath);
        continue;
      }
      const childEls = [...elements(parseFragment(read(childPath)))];
      const childIsIndex = childEls.some(el => el.tagName === "sitemapindex" || el.tagName === "sitemap");
      const childLocs = childEls.filter(el => el.tagName === "loc").map(label).filter(Boolean);
      if (childIsIndex) {
        for (const nested of childLocs) queue.push({ source: childPath, raw: nested });
      } else {
        groups.push({ source: childPath, locs: childLocs });
      }
    }
  } else {
    groups.push({ source: "sitemap.xml", locs: locStrings });
  }

  const groupStates = [];
  for (const group of groups) {
    const validEntries = [];
    for (const rawUrl of group.locs) {
      let url;
      let path = null;
      try {
        url = new URL(rawUrl);
        path = toSitePath(url, basePath);
      } catch {
        url = null;
      }
      if (!url || url.origin !== base.origin || !path || pages.has(path)) {
        report(group.source, "invalid entry " + rawUrl);
        continue;
      }
      if (!exists(path)) {
        report(group.source, "missing file for " + path);
        continue;
      }
      validEntries.push(path);
    }
    const langPrefix = isSitemapIndex ? detectLangPrefix(validEntries) : "";
    const isArticle = path => articleMatcher(path, langPrefix);
    const ctx = { base, basePath, isArticle, strictAuthors, report, langPrefix };
    const groupPages = [];
    for (const path of validEntries) {
      const inspected = inspect(parse(read(path)), path, ctx);
      inspected.langPrefix = langPrefix;
      pages.set(path, inspected);
      groupPages.push(path);
    }
    groupStates.push({ source: group.source, langPrefix, ctx, isArticle, paths: groupPages });
  }

  function checkLinks(from, refs, name) {
    for (const href of refs) {
      let url;
      try {
        url = new URL(href, siteUrl(from, base));
      } catch {
        report(name, "invalid URL " + href);
        continue;
      }
      if (url.origin !== base.origin) continue;
      let path;
      try {
        path = toSitePath(url, basePath);
      } catch {
        report(name, "unsafe URL " + href);
        continue;
      }
      if (path === null) {
        if (basePath !== "/") report(name, "missing base path " + basePath + " in " + href);
        continue;
      }
      const normalized = path.endsWith("/index.html")
        ? path.slice(0, -"index.html".length)
        : path;
      const target = pages.get(path) ?? pages.get(path + "/") ?? pages.get(normalized);
      if (!target && !exists(path)) report(name, "missing " + path);
      if (target && url.hash.length > 1) {
        let anchor;
        try {
          anchor = decodeURIComponent(url.hash.slice(1)).split(":~:text=")[0];
        } catch {
          report(name, "malformed anchor " + url.hash);
          continue;
        }
        if (anchor && !target.ids.has(anchor)) report(name, "missing " + path + "#" + anchor);
      }
    }
  }

  for (const [path, page] of pages) checkLinks(path, page.refs, path);
  checkOrder(pages, report);

  let totalArticles = 0;
  let indexCount = 0;
  let feedCount = 0;
  let rssCount = 0;

  for (const state of groupStates) {
    const { source, langPrefix, ctx, isArticle, paths } = state;
    const articles = new Set(paths.filter(isArticle));
    totalArticles += articles.size;
    const homePath = langPrefix + "/";
    if (!pages.has(homePath)) report(source, "missing home page " + homePath);

    const indexPath = `${langPrefix}/index.json`;
    const indexLabel = indexPath.slice(1);
    if (indexMode === "require") {
      if (!exists(indexPath)) report(indexLabel, "missing " + indexPath);
      else indexCount += checkIndex(read(indexPath), articles, pages, base, basePath, report, langPrefix, indexLabel);
    } else if (indexMode === "auto" && exists(indexPath)) {
      indexCount += checkIndex(read(indexPath), articles, pages, base, basePath, report, langPrefix, indexLabel);
    }

    const feedPath = `${langPrefix}/feed.json`;
    const feedLabel = feedPath.slice(1);
    if (feedMode === "require") {
      if (!exists(feedPath)) report(feedLabel, "missing " + feedPath);
      else feedCount += checkFeed(read(feedPath), articles, pages, ctx, checkLinks, feedLimit, feedLabel);
    } else if (feedMode === "auto" && exists(feedPath)) {
      feedCount += checkFeed(read(feedPath), articles, pages, ctx, checkLinks, feedLimit, feedLabel);
    }

    if (shouldCheckRss) {
      const rssPaths = [`${langPrefix}/index.xml`, ...sections.map(section => `${langPrefix}/${section}/index.xml`)];
      for (const rssPath of rssPaths) {
        if (exists(rssPath)) {
          checkRss(read(rssPath), rssPath, articles, pages, base, basePath, strictAuthors, report);
          rssCount++;
        }
      }
    }
  }

  return {
    pages: pages.size,
    articles: totalArticles,
    index: indexCount,
    feed: feedCount,
    rss: rssCount,
    basePath,
    errors: [...errors],
  };
}

const USAGE = `Usage: node scripts/check-site.mjs [publicDir] [options]

Verify HTML, accessibility, internal links, anchors, series order, and feeds
for a built Hugo site without starting a server.

Options:
  --sections <list>    Comma-separated article section prefixes (default: posts,snippets)
  --base-path <path>   Override baseURL subpath, e.g. /blog/ (auto-detected from sitemap.xml)
  --require-index      Require /index.json to exist and match articles
  --no-index           Skip /index.json validation even if present
  --require-feed       Require /feed.json to exist and match articles
  --no-feed            Skip /feed.json validation even if present
  --feed-limit <n>     Expected maximum item count in /feed.json (default: <= article count)
  --check-rss          Validate /index.xml and /<section>/index.xml when present (default)
  --no-rss             Skip RSS XML feed checks
  --strict-authors     Require h-entry, p-author, meta[name=author], JSON-LD BlogPosting, and feed author parity
  -h, --help           Show this help message`;

export function parseArgs(argv) {
  let publicDir = null;
  const options = {
    sections: DEFAULT_SECTIONS,
    indexMode: "auto",
    feedMode: "auto",
    feedLimit: null,
    checkRss: true,
    strictAuthors: false,
  };
  let indexFlag = null;
  let feedFlag = null;

  const takeValue = (arg, i) => {
    const eq = arg.indexOf("=");
    if (eq !== -1) return { value: arg.slice(eq + 1), next: i };
    if (i + 1 >= argv.length) throw Error("Missing value for " + arg);
    return { value: argv[i + 1], next: i + 1 };
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      return { help: true };
    }
    const name = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
    if (name === "--sections") {
      const { value, next } = takeValue(arg, i);
      options.sections = normalizeSections(value);
      i = next;
    } else if (name === "--base-path") {
      const { value, next } = takeValue(arg, i);
      options.basePath = normalizeBasePath(value);
      i = next;
    } else if (name === "--feed-limit") {
      const { value, next } = takeValue(arg, i);
      if (!/^\d+$/.test(value)) throw Error("--feed-limit must be a non-negative integer");
      options.feedLimit = Number.parseInt(value, 10);
      i = next;
    } else if (arg === "--require-index") {
      if (indexFlag === "skip") throw Error("Cannot combine --require-index and --no-index");
      indexFlag = "require";
      options.indexMode = "require";
    } else if (arg === "--no-index") {
      if (indexFlag === "require") throw Error("Cannot combine --require-index and --no-index");
      indexFlag = "skip";
      options.indexMode = "skip";
    } else if (arg === "--require-feed") {
      if (feedFlag === "skip") throw Error("Cannot combine --require-feed and --no-feed");
      feedFlag = "require";
      options.feedMode = "require";
    } else if (arg === "--no-feed") {
      if (feedFlag === "require") throw Error("Cannot combine --require-feed and --no-feed");
      feedFlag = "skip";
      options.feedMode = "skip";
    } else if (arg === "--check-rss") {
      options.checkRss = true;
    } else if (arg === "--no-rss") {
      options.checkRss = false;
    } else if (arg === "--strict-authors") {
      options.strictAuthors = true;
    } else if (arg.startsWith("-")) {
      throw Error("Unknown option: " + arg);
    } else if (publicDir === null) {
      publicDir = arg;
    } else {
      throw Error("Unexpected positional argument: " + arg);
    }
  }

  return { help: false, publicDir: publicDir || "public", options };
}

function main(argv) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    console.error(err.message);
    console.error("Run with --help for usage.");
    process.exitCode = 1;
    return;
  }

  if (parsed.help) {
    console.log(USAGE);
    return;
  }

  const root = resolve(parsed.publicDir);
  const file = path => {
    const clean = path.replace(/^\/+/, "");
    const name = join(root, clean, path.endsWith("/") ? "index.html" : "");
    const rel = relative(root, name);
    if (rel.startsWith("..") || isAbsolute(rel)) throw Error("Invalid site path " + name);
    return name;
  };
  const isFile = path => statSync(file(path), { throwIfNoEntry: false })?.isFile() ?? false;
  const read = path => readFileSync(isFile(path) ? file(path) : file(path + "/"), "utf8");
  const exists = path => isFile(path) || (!path.endsWith("/") && isFile(path + "/"));

  try {
    const result = checkSite(read, exists, parsed.options);
    console.log(
      `Checked ${result.pages} pages, ${result.articles} articles, ` +
      `${result.index} search entries, ${result.feed} feed items, ${result.rss} RSS feeds`,
    );
    for (const message of result.errors) console.error(message);
    if (result.errors.length) process.exitCode = 1;
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2));
}
