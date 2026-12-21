#!/usr/bin/env node
// Discover external links in built Hugo HTML pages and send idempotent W3C Webmentions.
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_PUBLIC_DIR = "public";
const DEFAULT_SECTIONS = ["posts", "snippets"];
const DEFAULT_LOG_FILE = ".sent_webmentions.log";
const DEFAULT_MAX_TARGETS = 50;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;

const USAGE = `Usage: node scripts/send-webmentions.mjs [options]

Scan built Hugo HTML pages for external links, discover W3C Webmention endpoints
(HTTP Link header or HTML <link>/<a> rel="webmention"), and send form-encoded
Webmentions idempotently using a persistent sent-log file.

Options:
  --public-dir <dir>    Built Hugo output directory (default: public)
  --site-url <url>      Canonical site base URL, e.g. https://rgoswami.me (or env SITE_URL)
  --sections <list>     Comma-separated section prefixes (default: posts,snippets)
  --log <file>          Persistent TSV log of sent (source, target) pairs (default: .sent_webmentions.log)
  --max-targets <n>     Maximum new Webmentions to attempt per run (default: 50)
  --timeout-ms <n>      Per-request network timeout in milliseconds (default: 10000)
  --dry-run             Discover endpoints and report without sending or updating the log
  -h, --help            Show this help message`;

export function parseArgs(argv, env = process.env) {
  const options = {
    help: false,
    publicDir: DEFAULT_PUBLIC_DIR,
    siteUrl: (env.SITE_URL || "").trim(),
    sections: [...DEFAULT_SECTIONS],
    logFile: DEFAULT_LOG_FILE,
    maxTargets: DEFAULT_MAX_TARGETS,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    dryRun: false,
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
    if (name === "--public-dir") {
      const { value, next } = takeValue(arg, i);
      if (!value.trim()) throw new Error("--public-dir must not be empty");
      options.publicDir = value.trim();
      i = next;
    } else if (name === "--site-url") {
      const { value, next } = takeValue(arg, i);
      options.siteUrl = value.trim();
      i = next;
    } else if (name === "--sections") {
      const { value, next } = takeValue(arg, i);
      options.sections = [...new Set(
        value.split(",").map(s => s.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean),
      )];
      if (!options.sections.length) throw new Error("--sections must contain at least one section");
      i = next;
    } else if (name === "--log") {
      const { value, next } = takeValue(arg, i);
      if (!value.trim()) throw new Error("--log must not be empty");
      options.logFile = value.trim();
      i = next;
    } else if (name === "--max-targets") {
      const { value, next } = takeValue(arg, i);
      if (!/^\d+$/.test(value) || Number.parseInt(value, 10) < 1) {
        throw new Error("--max-targets must be a positive integer");
      }
      options.maxTargets = Number.parseInt(value, 10);
      i = next;
    } else if (name === "--timeout-ms") {
      const { value, next } = takeValue(arg, i);
      if (!/^\d+$/.test(value) || Number.parseInt(value, 10) < 100) {
        throw new Error("--timeout-ms must be an integer >= 100");
      }
      options.timeoutMs = Number.parseInt(value, 10);
      i = next;
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.siteUrl) {
    let parsed;
    try {
      parsed = new URL(options.siteUrl);
    } catch {
      throw new Error(`Invalid --site-url: ${options.siteUrl}`);
    }
    if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
      throw new Error(`Invalid --site-url: ${options.siteUrl}`);
    }
    options.siteUrl = parsed.href.replace(/\/+$/, "");
  }

  return options;
}

function isPublicIPv4(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a === 169 && b === 254) return false; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && parts[2] === 100) return false;
  if (a === 203 && b === 0 && parts[2] === 113) return false;
  if (a >= 224) return false; // multicast / reserved
  return true;
}

export function isPublicIp(ip) {
  const normalized = String(ip || "").trim().replace(/^\[|\]$/g, "");
  const version = isIP(normalized);
  if (version === 4) return isPublicIPv4(normalized);
  if (version !== 6) return false;

  const lower = normalized.toLowerCase();
  if (lower === "::" || lower === "::1") return false;
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice(7);
    if (isIP(mapped) === 4) return isPublicIPv4(mapped);
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = Number.parseInt(hexMatch[1], 16);
      const lo = Number.parseInt(hexMatch[2], 16);
      return isPublicIPv4(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`);
    }
    return false;
  }
  const firstGroup = lower.split(":")[0];
  const head = firstGroup ? Number.parseInt(firstGroup, 16) : 0;
  if ((head & 0xfe00) === 0xfc00) return false; // fc00::/7 ULA
  if ((head & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((head & 0xff00) === 0xff00) return false; // ff00::/8 multicast
  if (lower.startsWith("2001:db8:")) return false; // documentation
  return true;
}

export async function assertSafePublicUrl(rawUrl, lookupImpl = dnsLookup) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Unsupported scheme: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs with credentials are not allowed");
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa")
  ) {
    throw new Error(`Blocked host: ${host}`);
  }

  if (isIP(host)) {
    if (!isPublicIp(host)) throw new Error(`Blocked non-public IP: ${host}`);
    return parsed;
  }

  const records = await lookupImpl(host, { all: true });
  const list = Array.isArray(records) ? records : [records];
  if (!list.length) throw new Error(`DNS returned no records for ${host}`);
  for (const rec of list) {
    const addr = typeof rec === "string" ? rec : rec?.address;
    if (!addr || !isPublicIp(addr)) {
      throw new Error(`Blocked non-public resolved IP for ${host}: ${addr}`);
    }
  }
  return parsed;
}

function unescapeAttr(text) {
  return String(text || "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'");
}

function parseAttributes(tagSource) {
  const attrs = Object.create(null);
  const re = /([A-Za-z_:][A-Za-z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = re.exec(tagSource)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? "";
    if (!(key in attrs)) attrs[key] = unescapeAttr(val);
  }
  return attrs;
}

export function extractExternalTargets(html, sourceUrl, siteOrigin) {
  const stripped = String(html || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "");

  // Prefer the primary <article ...> body so navigation/footer links are not pinged on every post.
  const articleMatch = stripped.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const scope = articleMatch ? articleMatch[1] : stripped;

  const targets = new Set();
  const anchorRe = /<a\b([^>]*)>/gi;
  let match;
  while ((match = anchorRe.exec(scope)) !== null) {
    const attrs = parseAttributes(match[1]);
    const href = (attrs.href || "").trim();
    if (!href || href.startsWith("#") || /^(?:mailto|tel|javascript|data):/i.test(href)) continue;

    let resolved;
    try {
      resolved = new URL(href, sourceUrl);
    } catch {
      continue;
    }
    if (resolved.protocol !== "https:" && resolved.protocol !== "http:") continue;
    if (resolved.username || resolved.password) continue;
    if (resolved.origin === siteOrigin) continue;

    resolved.hash = "";
    targets.add(resolved.href);
  }
  return [...targets];
}

export function parseLinkHeaderEndpoint(headerValue, baseUrl) {
  if (!headerValue || typeof headerValue !== "string") return null;
  // Split comma-separated Link entries without breaking commas inside <...> or "...".
  const parts = [];
  let start = 0;
  let inAngles = false;
  let inQuotes = false;
  for (let i = 0; i < headerValue.length; i++) {
    const ch = headerValue[i];
    if (ch === "<" && !inQuotes) inAngles = true;
    else if (ch === ">" && !inQuotes) inAngles = false;
    else if (ch === '"' && !inAngles) inQuotes = !inQuotes;
    else if (ch === "," && !inAngles && !inQuotes) {
      parts.push(headerValue.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(headerValue.slice(start));

  for (const raw of parts) {
    const entry = raw.trim();
    const urlMatch = entry.match(/^<([^>]*)>(.*)$/);
    if (!urlMatch) continue;
    const rawHref = urlMatch[1].trim();
    const params = urlMatch[2];
    const relMatch = params.match(/;\s*rel\s*=\s*(?:"([^"]*)"|([^;\s]+))/i);
    if (!relMatch) continue;
    const tokens = (relMatch[1] ?? relMatch[2] ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.includes("webmention")) continue;
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.protocol === "https:" || resolved.protocol === "http:") return resolved.href;
    } catch {
      continue;
    }
  }
  return null;
}

export function discoverEndpointFromHtml(html, baseUrl) {
  const cleaned = String(html || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, "");

  const tagRe = /<(link|a)\b([^>]*)>/gi;
  let match;
  while ((match = tagRe.exec(cleaned)) !== null) {
    const attrs = parseAttributes(match[2]);
    if (!("href" in attrs) || !attrs.rel) continue;
    const rels = attrs.rel.toLowerCase().split(/\s+/).filter(Boolean);
    if (!rels.includes("webmention")) continue;
    try {
      const resolved = new URL(attrs.href.trim(), baseUrl);
      if (resolved.protocol === "https:" || resolved.protocol === "http:") return resolved.href;
    } catch {
      continue;
    }
  }
  return null;
}

async function readTextLimited(res, maxBytes) {
  const cl = Number.parseInt(res.headers?.get?.("content-length") || "", 10);
  if (Number.isFinite(cl) && cl > maxBytes) {
    throw new Error("Response exceeded size limit");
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
        return Buffer.concat(chunks).toString("utf8");
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  const text = await res.text();
  return text.length > maxBytes ? text.slice(0, maxBytes) : text;
}

async function safeFetchWithRedirects(url, { fetchImpl, lookupImpl, timeoutMs, method = "GET", headers = {}, body }) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertSafePublicUrl(current, lookupImpl);
    const signal =
      typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(timeoutMs)
        : undefined;
    const res = await fetchImpl(current, {
      method,
      headers,
      body,
      redirect: "manual",
      signal,
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.("location");
      if (!loc) return { res, finalUrl: current };
      current = new URL(loc, current).href;
      continue;
    }
    return { res, finalUrl: current };
  }
  throw new Error("Too many redirects");
}

export async function discoverWebmentionEndpoint(
  targetUrl,
  {
    fetchImpl = globalThis.fetch,
    lookupImpl = dnsLookup,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
  } = {},
) {
  const { res, finalUrl } = await safeFetchWithRedirects(targetUrl, {
    fetchImpl,
    lookupImpl,
    timeoutMs,
    headers: {
      Accept: "text/html, application/xhtml+xml;q=0.9, */*;q=0.1",
      "User-Agent": "hello-friend-ng-hz-webmention-sender/1.0",
    },
  });
  if (!res.ok) return null;

  const linkHeader = res.headers?.get?.("link") || "";
  const headerEndpoint = parseLinkHeaderEndpoint(linkHeader, finalUrl);
  if (headerEndpoint) {
    await assertSafePublicUrl(headerEndpoint, lookupImpl);
    return headerEndpoint;
  }

  const contentType = (res.headers?.get?.("content-type") || "").toLowerCase();
  if (contentType && !contentType.includes("html") && !contentType.includes("xhtml")) {
    return null;
  }

  const html = await readTextLimited(res, maxBytes);
  const htmlEndpoint = discoverEndpointFromHtml(html, finalUrl);
  if (!htmlEndpoint) return null;
  await assertSafePublicUrl(htmlEndpoint, lookupImpl);
  return htmlEndpoint;
}

export async function loadSentLog(logPath) {
  const sent = new Set();
  try {
    const raw = await readFile(logPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      sent.add(trimmed);
    }
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
  }
  return sent;
}

export async function appendSentLog(logPath, entries) {
  if (!entries.length) return;
  await mkdir(dirname(resolve(logPath)), { recursive: true });
  await appendFile(logPath, entries.join("\n") + "\n", "utf8");
}

async function walkHtmlFiles(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err?.code === "ENOENT") return out;
    throw err;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkHtmlFiles(full, out);
    } else if (entry.isFile() && entry.name === "index.html") {
      out.push(full);
    }
  }
  return out;
}

export async function collectArticlePages(publicDir, siteUrl, sections = DEFAULT_SECTIONS) {
  const root = resolve(publicDir);
  const base = siteUrl.replace(/\/+$/, "");
  const pages = [];

  for (const section of sections) {
    const sectionDir = join(root, section);
    const files = await walkHtmlFiles(sectionDir);
    files.sort();
    for (const filePath of files) {
      const rel = relative(root, dirname(filePath)).split("\\").join("/");
      if (!rel || rel === section || /^[^/]+\/page\/\d+$/.test(rel)) continue;
      pages.push({
        filePath,
        sourceUrl: `${base}/${rel}/`,
      });
    }
  }
  return pages;
}

export async function sendWebmentions({
  publicDir = DEFAULT_PUBLIC_DIR,
  siteUrl,
  sections = DEFAULT_SECTIONS,
  logFile = DEFAULT_LOG_FILE,
  maxTargets = DEFAULT_MAX_TARGETS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  dryRun = false,
  fetchImpl = globalThis.fetch,
  lookupImpl = dnsLookup,
} = {}) {
  if (!siteUrl) throw new Error("siteUrl is required");
  if (typeof fetchImpl !== "function") throw new Error("No fetch implementation available");

  const siteOrigin = new URL(siteUrl).origin;
  const pages = await collectArticlePages(publicDir, siteUrl, sections);
  const sentSet = await loadSentLog(logFile);
  const endpointCache = new Map();
  const newlySent = [];

  let pairsChecked = 0;
  let skippedExisting = 0;
  let sent = 0;
  let noEndpoint = 0;
  let failed = 0;

  outer: for (const page of pages) {
    const html = await readFile(page.filePath, "utf8");
    const targets = extractExternalTargets(html, page.sourceUrl, siteOrigin);

    for (const target of targets) {
      const pairKey = `${page.sourceUrl}\t${target}`;
      if (sentSet.has(pairKey)) {
        skippedExisting++;
        continue;
      }
      if (pairsChecked >= maxTargets) break outer;
      pairsChecked++;

      let endpoint;
      if (endpointCache.has(target)) {
        endpoint = endpointCache.get(target);
      } else {
        try {
          endpoint = await discoverWebmentionEndpoint(target, { fetchImpl, lookupImpl, timeoutMs });
        } catch {
          endpoint = null;
        }
        endpointCache.set(target, endpoint);
      }

      if (!endpoint) {
        noEndpoint++;
        continue;
      }

      if (dryRun) {
        sent++;
        continue;
      }

      try {
        const body = new URLSearchParams({ source: page.sourceUrl, target }).toString();
        const { res } = await safeFetchWithRedirects(endpoint, {
          fetchImpl,
          lookupImpl,
          timeoutMs,
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": "hello-friend-ng-hz-webmention-sender/1.0",
          },
          body,
        });
        if (res.status >= 200 && res.status < 300) {
          sent++;
          sentSet.add(pairKey);
          newlySent.push(pairKey);
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
    }
  }

  if (!dryRun && newlySent.length) {
    await appendSentLog(logFile, newlySent);
  }

  return {
    scannedPages: pages.length,
    pairsChecked,
    sent,
    skippedExisting,
    noEndpoint,
    failed,
  };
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

  if (!opts.siteUrl) {
    console.error("--site-url (or SITE_URL) is required.");
    return 1;
  }

  const summary = await sendWebmentions(opts);
  const mode = opts.dryRun ? " (dry-run)" : "";
  console.log(
    `Webmentions${mode}: scanned ${summary.scannedPages} page(s), checked ${summary.pairsChecked} new target(s), ` +
      `sent ${summary.sent}, skipped ${summary.skippedExisting} already sent, ` +
      `${summary.noEndpoint} without endpoint, ${summary.failed} failed.`,
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await run();
}
