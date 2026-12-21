#!/usr/bin/env node
// Fetch webmentions from webmention.io and write per-page Hugo data files.
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_API_ENDPOINT = "https://webmention.io/api/mentions.jf2";
const DEFAULT_DATA_DIR = "data/webmentions";
const DEFAULT_SINCE_DAYS = 30;
const DEFAULT_PER_PAGE = 500;
const DEFAULT_MAX_PAGES = 20;
const MAX_PAGES_LIMIT = 100;
const DEFAULT_MAX_MENTIONS = 25_000;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const MAX_SLUG_LENGTH = 200;
const SAFE_SLUG_RE = /^[A-Za-z0-9._-]+$/;
const DOMAIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const ALLOWED_WM_PROPS = new Set(["like-of", "repost-of", "bookmark-of", "rsvp", "in-reply-to", "mention-of"]);
const ALLOWED_RSVP = new Set(["yes", "no", "maybe", "interested"]);
const BAD_URL_CHARS_RE = /[\x00-\x1f\x7f\s\\<>"'`]/;

const USAGE = `Usage: node scripts/fetch-webmentions.mjs [options]

Fetch Webmentions from webmention.io (JF2) and merge them into per-page JSON
files under data/webmentions/ for static Hugo rendering.

Options:
  --domain <host>       Target site domain (or env WEBMENTIONS_DOMAIN)
  --token <secret>      webmention.io API token (or env WEBMENTIONS_TOKEN)
  --out, --data-dir <d> Output directory (default: data/webmentions or WEBMENTIONS_DIR)
  --since <iso>         Only fetch mentions received since ISO-8601 timestamp
  --since-days <n>      Only fetch mentions from the last N days (default: 30)
  --all                 Fetch complete history (ignores --since / --since-days)
  --per-page <n>        Mentions requested per API page (1..1000, default: 500)
  --max-pages <n>       Maximum API pages to fetch (1..${MAX_PAGES_LIMIT}, default: ${DEFAULT_MAX_PAGES})
  --base-path <path>    Optional site baseURL subpath to strip (e.g. /blog)
  --no-www              Do not accept www.<domain> targets
  --strict              Exit non-zero when domain or token is missing
  -h, --help            Show this help message`;

export function redactSecret(message, secret) {
  let text = String(message ?? "");
  if (!secret) return text;
  const encoded = encodeURIComponent(secret);
  if (encoded !== secret) text = text.replaceAll(encoded, "[REDACTED]");
  return text.replaceAll(secret, "[REDACTED]");
}

export function normalizeBasePath(value) {
  if (!value) return "";
  const trimmed = String(value).trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? "/" + trimmed : "";
}

function sanitizeHttpUrl(raw, { httpsOnly = false, maxLen = 2048 } = {}) {
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  if (!s || s.length > maxLen || BAD_URL_CHARS_RE.test(s)) return "";
  try {
    const u = new URL(s);
    const okScheme = httpsOnly
      ? u.protocol === "https:"
      : u.protocol === "https:" || u.protocol === "http:";
    if (!okScheme || !u.hostname || u.username || u.password) return "";
    return u.toString();
  } catch {
    return "";
  }
}

const NAMED_HTML_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeHtmlEntities(text) {
  return text.replace(/&(?:#x([0-9a-fA-F]+)|#([0-9]+)|([a-zA-Z]+));/g, (full, hex, dec, named) => {
    if (named) {
      const mapped = NAMED_HTML_ENTITIES[named.toLowerCase()];
      return mapped !== undefined ? mapped : full;
    }
    const cp = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10);
    if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      return "";
    }
    return String.fromCodePoint(cp);
  });
}

function stripHtml(html) {
  return decodeHtmlEntities(
    String(html)
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function cleanText(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").trim().slice(0, maxLen);
}

function mentionKey(wm) {
  if (!wm || typeof wm !== "object") return null;
  const id = wm["wm-id"];
  if (typeof id === "number" && Number.isFinite(id)) return String(id);
  if (typeof id === "string" && id.trim()) return id.trim();
  return null;
}

export function sanitizeMention(wm) {
  if (!wm || typeof wm !== "object" || wm["wm-private"]) return null;
  const key = mentionKey(wm);
  if (!key) return null;

  const rawProp = wm["wm-property"];
  let prop = "mention-of";
  if (rawProp !== undefined && rawProp !== null && rawProp !== "") {
    if (typeof rawProp !== "string") return null;
    prop = rawProp.trim();
    if (!ALLOWED_WM_PROPS.has(prop)) return null;
  }

  const rawId = wm["wm-id"];
  const normalizedId =
    typeof rawId === "number" && Number.isFinite(rawId) ? rawId : key.slice(0, 128);
  const authorIn = wm.author && typeof wm.author === "object" && !Array.isArray(wm.author) ? wm.author : {};
  const contentIn = wm.content && typeof wm.content === "object" && !Array.isArray(wm.content) ? wm.content : {};
  const text =
    cleanText(contentIn.text, 4000) ||
    cleanText(typeof contentIn.html === "string" ? stripHtml(contentIn.html) : "", 4000);

  const author = {};
  const authorName = cleanText(authorIn.name, 200);
  const authorUrl = sanitizeHttpUrl(authorIn.url);
  const authorPhoto = sanitizeHttpUrl(authorIn.photo, { httpsOnly: true });
  if (authorName) author.name = authorName;
  if (authorUrl) author.url = authorUrl;
  if (authorPhoto) author.photo = authorPhoto;

  const out = {
    "wm-id": normalizedId,
    "wm-property": prop,
  };
  const wmTarget = sanitizeHttpUrl(wm["wm-target"]);
  const wmReceived = cleanText(wm["wm-received"], 64);
  const published = cleanText(wm.published, 64);
  const itemUrl = sanitizeHttpUrl(wm.url);
  if (wmTarget) out["wm-target"] = wmTarget;
  if (wmReceived) out["wm-received"] = wmReceived;
  if (published) out.published = published;
  if (itemUrl) out.url = itemUrl;
  if (Object.keys(author).length > 0) out.author = author;
  if (text) out.content = { text };

  const rsvp = cleanText(wm.rsvp, 16).toLowerCase();
  if (prop === "rsvp" && ALLOWED_RSVP.has(rsvp)) out.rsvp = rsvp;
  return out;
}

export function parseArgs(argv, env = process.env) {
  const options = {
    help: false,
    domain: (env.WEBMENTIONS_DOMAIN || "").trim(),
    token: (env.WEBMENTIONS_TOKEN || "").trim(),
    dataDir: (env.WEBMENTIONS_DIR || DEFAULT_DATA_DIR).trim(),
    since: null,
    sinceDays: DEFAULT_SINCE_DAYS,
    all: false,
    perPage: DEFAULT_PER_PAGE,
    maxPages: DEFAULT_MAX_PAGES,
    basePath: "",
    allowWww: true,
    strict: false,
  };

  const takeValue = (arg, i) => {
    const eq = arg.indexOf("=");
    if (eq !== -1) return { value: arg.slice(eq + 1), next: i };
    if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
    return { value: argv[i + 1], next: i + 1 };
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      return { ...options, help: true };
    }
    const name = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
    if (name === "--domain") {
      const { value, next } = takeValue(arg, i);
      options.domain = value.trim();
      i = next;
    } else if (name === "--token") {
      const { value, next } = takeValue(arg, i);
      options.token = value.trim();
      i = next;
    } else if (name === "--out" || name === "--data-dir") {
      const { value, next } = takeValue(arg, i);
      if (!value.trim()) throw new Error(`${name} must not be empty`);
      options.dataDir = value.trim();
      i = next;
    } else if (name === "--since") {
      const { value, next } = takeValue(arg, i);
      const parsed = Date.parse(value);
      if (!Number.isFinite(parsed)) throw new Error(`Invalid ISO timestamp for --since: ${value}`);
      options.since = new Date(parsed).toISOString();
      i = next;
    } else if (name === "--since-days") {
      const { value, next } = takeValue(arg, i);
      if (!/^\d+$/.test(value) || Number.parseInt(value, 10) < 1) {
        throw new Error("--since-days must be a positive integer");
      }
      options.sinceDays = Number.parseInt(value, 10);
      i = next;
    } else if (arg === "--all") {
      options.all = true;
    } else if (name === "--per-page") {
      const { value, next } = takeValue(arg, i);
      if (!/^\d+$/.test(value)) throw new Error("--per-page must be an integer between 1 and 1000");
      const n = Number.parseInt(value, 10);
      if (n < 1 || n > 1000) throw new Error("--per-page must be between 1 and 1000");
      options.perPage = n;
      i = next;
    } else if (name === "--max-pages") {
      const { value, next } = takeValue(arg, i);
      if (!/^\d+$/.test(value)) {
        throw new Error(`--max-pages must be an integer between 1 and ${MAX_PAGES_LIMIT}`);
      }
      const n = Number.parseInt(value, 10);
      if (n < 1 || n > MAX_PAGES_LIMIT) {
        throw new Error(`--max-pages must be between 1 and ${MAX_PAGES_LIMIT}`);
      }
      options.maxPages = n;
      i = next;
    } else if (name === "--base-path") {
      const { value, next } = takeValue(arg, i);
      options.basePath = normalizeBasePath(value);
      i = next;
    } else if (arg === "--no-www") {
      options.allowWww = false;
    } else if (arg === "--strict") {
      options.strict = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.domain && !DOMAIN_RE.test(options.domain)) {
    throw new Error(`Invalid domain: ${options.domain}`);
  }
  options.domain = options.domain.toLowerCase();

  return options;
}

export function targetToSlug(targetUrl, domain, options = {}) {
  if (typeof targetUrl !== "string") return null;
  const trimmed = targetUrl.trim();
  if (!trimmed) return null;
  const allowWww = options.allowWww !== false;
  const basePath = normalizeBasePath(options.basePath || "");

  // Reject raw dot-segment traversal, backslashes, encoded slashes, or encoded null bytes before URL normalization resolves them.
  const rawWithoutFragmentOrQuery = trimmed.split(/[?#]/, 1)[0];
  const rawPathMatch = rawWithoutFragmentOrQuery.match(/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/]+(\/.*)?$/);
  const rawPath = rawPathMatch?.[1] || "";
  if (
    rawPath.includes("\\") ||
    /%00/i.test(rawPath) ||
    /%2f/i.test(rawPath) ||
    /%5c/i.test(rawPath) ||
    /(?:^|\/)(?:\.|%2e){2}(?:\/|$)/i.test(rawPath)
  ) {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;

  const targetHost = parsed.hostname.toLowerCase();
  const expectedHost = String(domain || "").trim().toLowerCase();
  if (!expectedHost) return null;
  const matchesHost =
    targetHost === expectedHost ||
    (allowWww && targetHost === `www.${expectedHost}`);
  if (!matchesHost) return null;

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (decodedPath.includes("\0") || decodedPath.includes("\\")) return null;
  const segments = decodedPath.split("/");
  if (segments.includes("..") || segments.includes(".")) return null;

  let relPath = decodedPath.replace(/\/+$/, "");
  if (basePath) {
    if (relPath === basePath) {
      relPath = "";
    } else if (relPath.startsWith(`${basePath}/`)) {
      relPath = relPath.slice(basePath.length);
    } else {
      return null;
    }
  }

  if (!relPath) return "index";
  const slug = relPath.replace(/\//g, "--");
  if (!slug || slug === "." || slug === ".." || slug.length > MAX_SLUG_LENGTH || !SAFE_SLUG_RE.test(slug)) {
    return null;
  }
  return slug;
}

function mentionOrder(a, b) {
  const ai = Number(a["wm-id"]);
  const bi = Number(b["wm-id"]);
  if (Number.isFinite(ai) && Number.isFinite(bi) && ai !== bi) return ai - bi;
  return String(a["wm-id"] ?? "").localeCompare(String(b["wm-id"] ?? ""));
}

export function mergeMentions(existing, incoming) {
  const byId = new Map();
  for (const item of existing) {
    const clean = sanitizeMention(item);
    if (!clean) continue;
    byId.set(mentionKey(clean), clean);
  }
  for (const item of incoming) {
    if (!item || typeof item !== "object") continue;
    const key = mentionKey(item);
    if (!key) continue;
    if (item["wm-private"]) {
      byId.delete(key);
      continue;
    }
    const clean = sanitizeMention(item);
    if (!clean) continue;
    const prev = byId.get(key);
    if (!prev) {
      byId.set(key, clean);
      continue;
    }
    const prevTs = Date.parse(prev["wm-received"] || prev.published || "") || 0;
    const nextTs = Date.parse(clean["wm-received"] || clean.published || "") || 0;
    if (nextTs >= prevTs) {
      byId.set(key, clean);
    }
  }
  return [...byId.values()].sort(mentionOrder);
}

async function readResponseLimited(res, maxBytes) {
  const contentLength = Number.parseInt(res.headers?.get?.("content-length") || "", 10);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await res.body?.cancel?.().catch(() => {});
    throw new Error("webmention.io response exceeded size limit");
  }
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const buf = Buffer.from(value);
      total += buf.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("webmention.io response exceeded size limit");
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new Error("webmention.io response exceeded size limit");
  }
  return text;
}

function validateEndpoint(endpoint, allowCustomEndpoint) {
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error("Invalid webmention API endpoint URL.");
  }
  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error("Webmention API endpoint must be a credential-free https:// URL.");
  }
  if (!allowCustomEndpoint && parsed.hostname.toLowerCase() !== "webmention.io") {
    throw new Error(`Refusing unexpected webmention API host: ${parsed.hostname}`);
  }
  return parsed.toString();
}

export async function fetchAllWebmentions({
  domain,
  token,
  since = null,
  perPage = DEFAULT_PER_PAGE,
  maxPages = DEFAULT_MAX_PAGES,
  maxMentions = DEFAULT_MAX_MENTIONS,
  endpoint = DEFAULT_API_ENDPOINT,
  allowCustomEndpoint = false,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES,
}) {
  if (!domain || !token) {
    throw new Error("Both domain and token are required to fetch webmentions.");
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("No fetch implementation available.");
  }
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 1000) {
    throw new Error("perPage must be an integer between 1 and 1000.");
  }
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_PAGES_LIMIT) {
    throw new Error(`maxPages must be an integer between 1 and ${MAX_PAGES_LIMIT}.`);
  }
  if (!Number.isInteger(maxMentions) || maxMentions < 1) {
    throw new Error("maxMentions must be a positive integer.");
  }
  const safeEndpoint = validateEndpoint(endpoint, allowCustomEndpoint);

  const all = [];
  let pagesFetched = 0;
  let lastPageCount = 0;
  let truncated = false;

  for (let page = 0; page < maxPages; page++) {
    const url = new URL(safeEndpoint);
    url.searchParams.set("domain", domain);
    url.searchParams.set("token", token);
    url.searchParams.set("per-page", String(perPage));
    url.searchParams.set("page", String(page));
    if (since) url.searchParams.set("since", since);

    let body;
    try {
      const signal =
        typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(timeoutMs)
          : undefined;
      const res = await fetchImpl(url.toString(), {
        headers: { Accept: "application/jf2+json, application/json" },
        redirect: "error",
        signal,
      });

      if (!res.ok) {
        await res.body?.cancel?.().catch(() => {});
        throw new Error(`webmention.io returned HTTP ${res.status}`);
      }

      body = await readResponseLimited(res, maxResponseBytes);
    } catch (err) {
      throw new Error(redactSecret(err?.message || err, token));
    }

    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new Error("Invalid webmention.io response: malformed JSON.");
    }
    if (!parsed || !Array.isArray(parsed.children)) {
      throw new Error("Invalid webmention.io response: missing 'children' array.");
    }

    pagesFetched++;
    lastPageCount = parsed.children.length;
    if (all.length + parsed.children.length > maxMentions) {
      all.push(...parsed.children.slice(0, maxMentions - all.length));
      truncated = true;
      break;
    }
    all.push(...parsed.children);
    if (parsed.children.length < perPage) break;
  }

  if (!truncated && pagesFetched === maxPages && lastPageCount >= perPage) {
    truncated = true;
  }

  return { mentions: all, pagesFetched, truncated };
}

export async function writeMentionsBySlug(mentions, { domain, dataDir, basePath = "", allowWww = true }) {
  const root = resolve(dataDir);
  const grouped = new Map();
  let skipped = 0;

  for (const mention of mentions) {
    if (!mention || typeof mention !== "object") {
      skipped++;
      continue;
    }
    const key = mentionKey(mention);
    if (!key) {
      skipped++;
      continue;
    }
    if (!mention["wm-private"] && !sanitizeMention(mention)) {
      skipped++;
      continue;
    }
    const slug = targetToSlug(mention["wm-target"], domain, { basePath, allowWww });
    if (!slug) {
      skipped++;
      continue;
    }
    if (!grouped.has(slug)) grouped.set(slug, []);
    grouped.get(slug).push(mention);
  }

  if (grouped.size === 0) {
    return { filesWritten: 0, filesUnchanged: 0, mentionsSaved: 0, skipped };
  }

  await mkdir(root, { recursive: true });

  let filesWritten = 0;
  let filesUnchanged = 0;
  let mentionsSaved = 0;

  for (const [slug, incoming] of grouped.entries()) {
    const filename = resolve(root, `${slug}.json`);
    const rel = relative(root, filename);
    if (rel.startsWith("..") || isAbsolute(rel)) {
      skipped += incoming.length;
      continue;
    }

    let existingRaw = null;
    let existing = [];
    try {
      existingRaw = await readFile(filename, "utf8");
      const parsed = JSON.parse(existingRaw);
      existing = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.children)
          ? parsed.children
          : [];
    } catch (err) {
      if (err?.code !== "ENOENT") throw err;
    }

    const merged = mergeMentions(existing, incoming);
    const nextRaw = JSON.stringify(merged, null, 2) + "\n";

    if (existingRaw === nextRaw) {
      filesUnchanged++;
      continue;
    }

    const tempFile = join(root, `.${slug}.${process.pid}.${Date.now()}.tmp`);
    try {
      await writeFile(tempFile, nextRaw, "utf8");
      await rename(tempFile, filename);
    } catch (err) {
      await rm(tempFile, { force: true }).catch(() => {});
      throw err;
    }
    filesWritten++;
    mentionsSaved += merged.length;
  }

  return { filesWritten, filesUnchanged, mentionsSaved, skipped };
}

export async function run(argv = process.argv.slice(2), env = process.env) {
  let opts;
  try {
    opts = parseArgs(argv, env);
  } catch (err) {
    console.error(err.message);
    console.error("Run with --help for usage.");
    return 1;
  }

  if (opts.help) {
    console.log(USAGE);
    return 0;
  }

  if (!opts.domain || !opts.token) {
    const msg =
      "WEBMENTIONS_DOMAIN and WEBMENTIONS_TOKEN (or --domain and --token) are required. Skipping webmention fetch.";
    if (opts.strict) {
      console.error(msg);
      return 1;
    }
    console.warn(msg);
    return 0;
  }

  let since = null;
  if (!opts.all) {
    if (opts.since) {
      since = opts.since;
    } else {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - opts.sinceDays);
      since = d.toISOString();
    }
  }

  try {
    const scope = since ? `since ${since}` : "full history";
    console.log(`Fetching webmentions for ${opts.domain} (${scope})...`);
    const { mentions, pagesFetched, truncated } = await fetchAllWebmentions({
      domain: opts.domain,
      token: opts.token,
      since,
      perPage: opts.perPage,
      maxPages: opts.maxPages,
    });
    if (truncated) {
      console.warn(
        `Warning: webmention fetch hit pagination/mention limit (${pagesFetched} page(s), ${mentions.length} item(s)); results may be truncated.`,
      );
    }
    if (mentions.length === 0) {
      console.log(`No webmentions returned across ${pagesFetched} page(s).`);
      return 0;
    }
    const summary = await writeMentionsBySlug(mentions, {
      domain: opts.domain,
      dataDir: opts.dataDir,
      basePath: opts.basePath,
      allowWww: opts.allowWww,
    });
    console.log(
      `Processed ${mentions.length} webmention(s) across ${pagesFetched} page(s): ` +
        `${summary.filesWritten} updated, ${summary.filesUnchanged} unchanged, ${summary.skipped} skipped.`,
    );
    return 0;
  } catch (err) {
    console.error("Webmention fetch failed:", redactSecret(err?.message || err, opts.token));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await run();
}
