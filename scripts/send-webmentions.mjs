#!/usr/bin/env node
// Discover external links in built Hugo HTML pages and send idempotent W3C Webmentions.
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_PUBLIC_DIR = "public";
const DEFAULT_SECTIONS = ["posts", "snippets"];
const DEFAULT_LOG_FILE = ".sent_webmentions.log";
const DEFAULT_MAX_TARGETS = 50;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 256 * 1024;
const DEFAULT_NEGATIVE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_REDIRECTS = 3;
const USER_AGENT = "hello-friend-ng-hz-webmention-sender/1.0";

const NON_PUBLIC_IPV4 = new BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
]) {
  NON_PUBLIC_IPV4.addSubnet(addr, prefix, "ipv4");
}
const NON_PUBLIC_IPV6 = new BlockList();
NON_PUBLIC_IPV6.addAddress("::", "ipv6");
NON_PUBLIC_IPV6.addAddress("::1", "ipv6");
for (const [addr, prefix] of [
  ["::ffff:0:0", 96],
  ["::", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32],
  ["2001:2::", 48],
  ["2001:10::", 28],
  ["2001:20::", 28],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
]) {
  NON_PUBLIC_IPV6.addSubnet(addr, prefix, "ipv6");
}

const HTML_ENTITIES = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
};

const USAGE = `Usage: node scripts/send-webmentions.mjs [options]

Scan built Hugo HTML pages for external links, discover W3C Webmention endpoints
(HTTP Link header or HTML <link>/<a> rel="webmention"), and send form-encoded
Webmentions idempotently using a persistent sent-log file.

Options:
  --public-dir <dir>    Built Hugo output directory (default: public)
  --site-url <url>      Canonical site base URL, e.g. https://rgoswami.me (or env SITE_URL)
  --sections <list>     Comma-separated section prefixes (default: posts,snippets)
  --log <file>          Persistent TSV log of sent pairs and negative-cache entries (default: .sent_webmentions.log)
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

function isBlockedHostname(host) {
  return (
    !host ||
    host.includes("%") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa")
  );
}

export function isPublicIp(ip) {
  const normalized = String(ip || "").trim().replace(/^\[|\]$/g, "");
  if (!normalized || normalized.includes("%")) return false;
  const version = isIP(normalized);
  if (version === 4) {
    return !NON_PUBLIC_IPV4.check(normalized, "ipv4");
  }
  if (version !== 6) return false;

  const lower = normalized.toLowerCase();
  if (lower.startsWith("::ffff:")) {
    return false;
  }
  return !NON_PUBLIC_IPV6.check(normalized, "ipv6");
}

function validatePublicUrlSyntax(rawUrl) {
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
  if (isBlockedHostname(host)) {
    const err = new Error(`Blocked host: ${host}`);
    err.code = "ERR_BLOCKED_HOST";
    throw err;
  }
  if (isIP(host) && !isPublicIp(host)) {
    const err = new Error(`Blocked non-public IP: ${host}`);
    err.code = "ERR_BLOCKED_IP";
    throw err;
  }
  return parsed;
}

export async function assertSafePublicUrl(rawUrl, lookupImpl = dnsLookup) {
  const parsed = validatePublicUrlSyntax(rawUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isIP(host)) return parsed;

  const records = await lookupImpl(host, { all: true });
  const list = Array.isArray(records) ? records : records ? [records] : [];
  if (!list.length) {
    const err = new Error(`DNS returned no records for ${host}`);
    err.code = "ENOTFOUND";
    throw err;
  }
  for (const rec of list) {
    const addr = typeof rec === "string" ? rec : rec?.address;
    if (!addr || !isPublicIp(addr)) {
      const err = new Error(`Blocked non-public resolved IP for ${host}: ${addr}`);
      err.code = "ERR_BLOCKED_IP";
      throw err;
    }
  }
  return parsed;
}

export function createSafeLookup(lookupImpl = dnsLookup) {
  return function safeLookup(hostname, options, cb) {
    let opts = options;
    let callback = cb;
    if (typeof opts === "function") {
      callback = opts;
      opts = {};
    }
    const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
    if (isBlockedHostname(host)) {
      const err = new Error(`Blocked host: ${host}`);
      err.code = "ERR_BLOCKED_HOST";
      callback(err);
      return;
    }

    const wantAll = Boolean(opts && opts.all);
    const wantedFamily = opts && (opts.family === 4 || opts.family === 6) ? opts.family : 0;

    const ipVer = isIP(host);
    if (ipVer) {
      if (!isPublicIp(host)) {
        const err = new Error(`Blocked non-public IP: ${host}`);
        err.code = "ERR_BLOCKED_IP";
        callback(err);
        return;
      }
      if (wantedFamily && ipVer !== wantedFamily) {
        const err = new Error(`No matching address family for ${host}`);
        err.code = "ENOTFOUND";
        callback(err);
        return;
      }
      if (wantAll) callback(null, [{ address: host, family: ipVer }]);
      else callback(null, host, ipVer);
      return;
    }

    Promise.resolve()
      .then(() => lookupImpl(host, { all: true }))
      .then(records => {
        const list = Array.isArray(records) ? records : records ? [records] : [];
        if (!list.length) {
          const err = new Error(`DNS returned no records for ${host}`);
          err.code = "ENOTFOUND";
          throw err;
        }
        const normalized = [];
        for (const rec of list) {
          const addr = typeof rec === "string" ? rec : rec?.address;
          const fam = (typeof rec === "object" && rec?.family) || isIP(addr || "");
          if (!addr || !isPublicIp(addr) || (fam !== 4 && fam !== 6)) {
            const err = new Error(`Blocked non-public resolved IP for ${host}: ${addr}`);
            err.code = "ERR_BLOCKED_IP";
            throw err;
          }
          normalized.push({ address: addr, family: fam });
        }
        const filtered = wantedFamily ? normalized.filter(r => r.family === wantedFamily) : normalized;
        if (!filtered.length) {
          const err = new Error(`No matching address family for ${host}`);
          err.code = "ENOTFOUND";
          throw err;
        }
        if (wantAll) callback(null, filtered);
        else callback(null, filtered[0].address, filtered[0].family);
      })
      .catch(err => callback(err));
  };
}

export function unescapeAttr(text) {
  return String(text || "").replace(
    /&(?:amp|lt|gt|quot|#39|#x27);/gi,
    m => HTML_ENTITIES[m.toLowerCase()] ?? m,
  );
}

export function stripBlock(str, openToken, closeToken, { caseInsensitive = false, tagMode = false } = {}) {
  const input = String(str || "");
  if (!input) return "";
  const haystack = caseInsensitive ? input.toLowerCase() : input;
  const needleOpen = caseInsensitive ? openToken.toLowerCase() : openToken;
  const needleClose = caseInsensitive ? closeToken.toLowerCase() : closeToken;

  const chunks = [];
  let pos = 0;

  while (pos < input.length) {
    const start = haystack.indexOf(needleOpen, pos);
    if (start === -1) {
      chunks.push(input.slice(pos));
      break;
    }

    if (!tagMode) {
      if (start > pos) chunks.push(input.slice(pos, start));
      const end = haystack.indexOf(needleClose, start + needleOpen.length);
      if (end === -1) break;
      pos = end + needleClose.length;
      continue;
    }

    const afterOpen = start + needleOpen.length;
    const nextCh = haystack[afterOpen];
    if (nextCh && !/[\s>/]/.test(nextCh)) {
      chunks.push(input.slice(pos, afterOpen));
      pos = afterOpen;
      continue;
    }

    const openTagEnd = haystack.indexOf(">", afterOpen);
    if (start > pos) chunks.push(input.slice(pos, start));
    if (openTagEnd === -1) break;
    if (haystack[openTagEnd - 1] === "/") {
      pos = openTagEnd + 1;
      continue;
    }

    let searchPos = openTagEnd + 1;
    let foundCloseEnd = -1;
    while (searchPos < haystack.length) {
      const closeStart = haystack.indexOf(needleClose, searchPos);
      if (closeStart === -1) break;
      const afterClose = closeStart + needleClose.length;
      const closeNext = haystack[afterClose];
      if (!closeNext || /[\s>]/.test(closeNext)) {
        const closeEnd = haystack.indexOf(">", afterClose);
        if (closeEnd !== -1) foundCloseEnd = closeEnd;
        break;
      }
      searchPos = afterClose;
    }

    if (foundCloseEnd === -1) break;
    pos = foundCloseEnd + 1;
  }

  return chunks.join("");
}

export function stripHtmlBlocks(html) {
  let cleaned = stripBlock(html, "<!--", "-->");
  for (const tag of ["script", "style", "noscript", "template"]) {
    cleaned = stripBlock(cleaned, `<${tag}`, `</${tag}`, { caseInsensitive: true, tagMode: true });
  }
  return cleaned;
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

function extractArticleScope(strippedHtml) {
  const lower = strippedHtml.toLowerCase();
  let searchPos = 0;
  while (searchPos < lower.length) {
    const openStart = lower.indexOf("<article", searchPos);
    if (openStart === -1) break;
    const nextCh = lower[openStart + 8];
    if (!nextCh || /[\s>]/.test(nextCh)) {
      const openEnd = lower.indexOf(">", openStart + 8);
      if (openEnd !== -1) {
        const lastClose = lower.lastIndexOf("</article>");
        if (lastClose > openEnd) {
          return strippedHtml.slice(openEnd + 1, lastClose);
        }
      }
      break;
    }
    searchPos = openStart + 8;
  }

  const contentMatch = strippedHtml.match(/<div\b[^>]*\bclass\s*=\s*(?:"[^"]*\bpost-content\b[^"]*"|'[^']*\bpost-content\b[^']*')[^>]*>/i);
  if (contentMatch && typeof contentMatch.index === "number") {
    const start = contentMatch.index + contentMatch[0].length;
    const close = lower.lastIndexOf("</div>");
    if (close > start) return strippedHtml.slice(start, close);
  }
  return strippedHtml;
}

export function extractExternalTargets(html, sourceUrl, siteOrigin) {
  const stripped = stripHtmlBlocks(html);
  const scope = extractArticleScope(stripped);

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
  const cleaned = stripHtmlBlocks(html);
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

function toHeaders(rawHeaders = {}) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, String(item));
    } else {
      headers.set(k, String(v));
    }
  }
  return headers;
}

function normalizeFetchResponse(res) {
  const headers = res.headers instanceof Headers ? res.headers : toHeaders(res.headers || {});
  const status = res.status ?? 0;
  const ok = typeof res.ok === "boolean" ? res.ok : status >= 200 && status < 300;
  const cancel = () => {
    try {
      if (res.body && typeof res.body.cancel === "function") {
        res.body.cancel().catch(() => {});
      } else if (typeof res.destroy === "function") {
        res.destroy();
      }
    } catch {
      // Ignore cancellation errors.
    }
  };
  const readText = async (maxBytes = DEFAULT_MAX_BYTES) => {
    const cl = Number.parseInt(headers.get("content-length") || "", 10);
    if (Number.isFinite(cl) && cl > maxBytes) {
      cancel();
      const err = new Error("Response exceeded size limit");
      err.code = "ERR_RESPONSE_TOO_LARGE";
      throw err;
    }
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        if (total + buf.length >= maxBytes) {
          const remaining = maxBytes - total;
          if (remaining > 0) chunks.push(buf.subarray(0, remaining));
          await reader.cancel().catch(() => {});
          return Buffer.concat(chunks).toString("utf8");
        }
        chunks.push(buf);
        total += buf.length;
      }
      return Buffer.concat(chunks).toString("utf8");
    }
    if (typeof res.text === "function") {
      const text = await res.text();
      return Buffer.byteLength(text, "utf8") > maxBytes
        ? Buffer.from(text, "utf8").subarray(0, maxBytes).toString("utf8")
        : text;
    }
    return "";
  };
  return { status, ok, headers, readText, cancel };
}

export function safeRequest(
  rawUrl,
  {
    method = "GET",
    headers = {},
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    lookupImpl = dnsLookup,
  } = {},
) {
  const parsed = validatePublicUrlSyntax(rawUrl);
  const transport = parsed.protocol === "https:" ? httpsRequest : httpRequest;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const payload =
    body === undefined || body === null
      ? null
      : Buffer.isBuffer(body)
        ? body
        : Buffer.from(String(body), "utf8");
  const reqHeaders = { ...headers };
  if (payload !== null && !Object.keys(reqHeaders).some(k => k.toLowerCase() === "content-length")) {
    reqHeaders["Content-Length"] = String(payload.length);
  }

  return new Promise((resolveReq, rejectReq) => {
    let settled = false;
    let bodyDone = false;
    let resRef = null;

    const fail = err => {
      if (!settled) {
        settled = true;
        clearTimeout(overallTimer);
        rejectReq(err);
      }
    };

    const reqOpts = {
      method,
      headers: reqHeaders,
      lookup: createSafeLookup(lookupImpl),
    };
    if (parsed.protocol === "https:" && !isIP(host)) {
      reqOpts.servername = host;
    }

    const req = transport(parsed, reqOpts, res => {
      if (settled) {
        res.destroy();
        return;
      }
      settled = true;
      resRef = res;
      const status = res.statusCode || 0;
      const ok = status >= 200 && status < 300;
      const webHeaders = toHeaders(res.headers);

      const finishTimer = () => {
        if (!bodyDone) {
          bodyDone = true;
          clearTimeout(overallTimer);
        }
      };

      const cancel = () => {
        finishTimer();
        if (!res.destroyed) res.destroy();
      };

      const readText = (maxBytes = DEFAULT_MAX_BYTES) =>
        new Promise((resolveBody, rejectBody) => {
          if (res.destroyed) {
            finishTimer();
            resolveBody("");
            return;
          }
          const cl = Number.parseInt(webHeaders.get("content-length") || "", 10);
          if (Number.isFinite(cl) && cl > maxBytes) {
            cancel();
            const err = new Error("Response exceeded size limit");
            err.code = "ERR_RESPONSE_TOO_LARGE";
            rejectBody(err);
            return;
          }
          const chunks = [];
          let total = 0;
          let truncated = false;
          let done = false;

          const finishOk = () => {
            if (done) return;
            done = true;
            finishTimer();
            resolveBody(Buffer.concat(chunks).toString("utf8"));
          };

          res.on("data", chunk => {
            if (done) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            if (total + buf.length >= maxBytes) {
              const remaining = maxBytes - total;
              if (remaining > 0) chunks.push(buf.subarray(0, remaining));
              truncated = true;
              res.destroy();
              finishOk();
              return;
            }
            chunks.push(buf);
            total += buf.length;
          });

          res.on("end", finishOk);
          res.on("close", finishOk);
          res.on("error", err => {
            if (truncated || done) return;
            done = true;
            finishTimer();
            rejectBody(err);
          });
        });

      res.on("error", () => {
        // Guard against unhandled error events after intentional res.destroy().
      });

      resolveReq({ status, ok, headers: webHeaders, readText, cancel });
    });

    const overallTimer = setTimeout(() => {
      const err = new Error(`Request timed out after ${timeoutMs}ms`);
      err.code = "ETIMEDOUT";
      if (resRef && !resRef.destroyed) resRef.destroy(err);
      req.destroy(err);
      fail(err);
    }, timeoutMs);

    req.setTimeout(timeoutMs, () => {
      const err = new Error(`Socket timed out after ${timeoutMs}ms`);
      err.code = "ETIMEDOUT";
      if (resRef && !resRef.destroyed) resRef.destroy(err);
      req.destroy(err);
      fail(err);
    });

    req.on("error", err => {
      if (!settled) fail(err);
    });

    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });
}

export async function safeRequestWithRedirects(
  url,
  {
    requestImpl = safeRequest,
    fetchImpl,
    lookupImpl = dnsLookup,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    method = "GET",
    headers = {},
    body,
    maxRedirects = MAX_REDIRECTS,
  } = {},
) {
  let current = url;
  let currentMethod = String(method || "GET").toUpperCase();
  let currentBody = body;
  let currentHeaders = { ...headers };

  const invoke = async (targetUrl, reqOpts) => {
    if (typeof fetchImpl === "function") {
      await assertSafePublicUrl(targetUrl, lookupImpl);
      const signal =
        typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(timeoutMs)
          : undefined;
      const raw = await fetchImpl(targetUrl, {
        method: reqOpts.method,
        headers: reqOpts.headers,
        body: reqOpts.body,
        redirect: "manual",
        signal,
      });
      return normalizeFetchResponse(raw);
    }
    return requestImpl(targetUrl, {
      ...reqOpts,
      timeoutMs,
      lookupImpl,
    });
  };

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await invoke(current, {
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.("location");
      if (!loc) return { res, finalUrl: current };
      res.cancel?.();
      const prevUrl = new URL(current);
      const nextUrl = new URL(loc, current);
      if (nextUrl.origin !== prevUrl.origin) {
        for (const key of Object.keys(currentHeaders)) {
          const lower = key.toLowerCase();
          if (lower === "authorization" || lower === "cookie") {
            delete currentHeaders[key];
          }
        }
      }
      if (
        res.status === 303 ||
        ((res.status === 301 || res.status === 302) && currentMethod === "POST")
      ) {
        currentMethod = "GET";
        currentBody = undefined;
        for (const key of Object.keys(currentHeaders)) {
          const lower = key.toLowerCase();
          if (lower === "content-type" || lower === "content-length") {
            delete currentHeaders[key];
          }
        }
      }
      current = nextUrl.href;
      continue;
    }
    return { res, finalUrl: current };
  }
  throw new Error("Too many redirects");
}

function isPermanentHttpFailure(status) {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

function isPermanentDiscoveryError(err) {
  const code = err?.code || "";
  return (
    code === "ENOTFOUND" ||
    code === "EAI_NONAME" ||
    code === "ERR_BLOCKED_HOST" ||
    code === "ERR_BLOCKED_IP" ||
    code === "ERR_RESPONSE_TOO_LARGE"
  );
}

async function discoverWebmentionEndpointWithMeta(
  targetUrl,
  {
    requestImpl = safeRequest,
    fetchImpl,
    lookupImpl = dnsLookup,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
  } = {},
) {
  const { res, finalUrl } = await safeRequestWithRedirects(targetUrl, {
    requestImpl,
    fetchImpl,
    lookupImpl,
    timeoutMs,
    headers: {
      Accept: "text/html, application/xhtml+xml;q=0.9, */*;q=0.1",
      "User-Agent": USER_AGENT,
    },
  });

  if (!res.ok) {
    res.cancel?.();
    return { endpoint: null, cacheNegative: isPermanentHttpFailure(res.status) };
  }

  const linkHeader = res.headers?.get?.("link") || "";
  const headerEndpoint = parseLinkHeaderEndpoint(linkHeader, finalUrl);
  if (headerEndpoint) {
    res.cancel?.();
    validatePublicUrlSyntax(headerEndpoint);
    return { endpoint: headerEndpoint, cacheNegative: false };
  }

  const contentType = (res.headers?.get?.("content-type") || "").toLowerCase();
  if (contentType && !contentType.includes("html") && !contentType.includes("xhtml")) {
    res.cancel?.();
    return { endpoint: null, cacheNegative: true };
  }

  const html = await res.readText(maxBytes);
  const htmlEndpoint = discoverEndpointFromHtml(html, finalUrl);
  if (!htmlEndpoint) return { endpoint: null, cacheNegative: true };
  validatePublicUrlSyntax(htmlEndpoint);
  return { endpoint: htmlEndpoint, cacheNegative: false };
}

export async function discoverWebmentionEndpoint(targetUrl, options = {}) {
  const { endpoint } = await discoverWebmentionEndpointWithMeta(targetUrl, options);
  return endpoint;
}

export async function loadSentLog(
  logPath,
  { now = Date.now(), negativeCacheTtlMs = DEFAULT_NEGATIVE_CACHE_TTL_MS } = {},
) {
  const sent = new Set();
  const negative = new Map();
  try {
    const raw = await readFile(logPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const cols = trimmed.split("\t");
      if (cols[0] === "NO_ENDPOINT" && cols.length >= 3) {
        const ts = Number.parseInt(cols[1], 10);
        const target = cols[2];
        if (target && Number.isFinite(ts) && now - ts < negativeCacheTtlMs) {
          const prev = negative.get(target) ?? -Infinity;
          if (ts > prev) negative.set(target, ts);
        }
        continue;
      }
      if (cols[0] === "NEG" && cols.length >= 4) {
        const ts = /^\d+$/.test(cols[1]) ? Number.parseInt(cols[1], 10) : Date.parse(cols[1]);
        const target = cols[3];
        if (target && Number.isFinite(ts) && now - ts < negativeCacheTtlMs) {
          const prev = negative.get(target) ?? -Infinity;
          if (ts > prev) negative.set(target, ts);
        }
        continue;
      }
      sent.add(trimmed);
    }
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
  }
  return { sent, negative };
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
      const encodedRel = rel.split("/").map(seg => encodeURIComponent(seg)).join("/");
      const sourceUrl = new URL(`${encodedRel}/`, `${base}/`).href;
      pages.push({
        filePath,
        sourceUrl,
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
  requestImpl = safeRequest,
  fetchImpl,
  lookupImpl = dnsLookup,
  now = () => Date.now(),
  negativeCacheTtlMs = DEFAULT_NEGATIVE_CACHE_TTL_MS,
} = {}) {
  if (!siteUrl) throw new Error("siteUrl is required");

  const currentNow = typeof now === "function" ? now() : Number(now);
  const siteOrigin = new URL(siteUrl).origin;
  const pages = await collectArticlePages(publicDir, siteUrl, sections);
  const { sent: sentSet, negative: negativeMap } = await loadSentLog(logFile, {
    now: currentNow,
    negativeCacheTtlMs,
  });
  const endpointCache = new Map();

  let pairsChecked = 0;
  let skippedExisting = 0;
  let skippedNegative = 0;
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
      if (negativeMap.has(target)) {
        skippedNegative++;
        continue;
      }
      if (pairsChecked >= maxTargets) break outer;
      pairsChecked++;

      let endpoint;
      if (endpointCache.has(target)) {
        endpoint = endpointCache.get(target);
      } else {
        let cacheNegative = false;
        try {
          const result = await discoverWebmentionEndpointWithMeta(target, {
            requestImpl,
            fetchImpl,
            lookupImpl,
            timeoutMs,
          });
          endpoint = result.endpoint;
          cacheNegative = result.cacheNegative;
        } catch (err) {
          endpoint = null;
          cacheNegative = isPermanentDiscoveryError(err);
        }
        endpointCache.set(target, endpoint);
        if (!endpoint && cacheNegative) {
          const ts = typeof now === "function" ? now() : Number(now);
          negativeMap.set(target, ts);
          if (!dryRun) {
            await appendSentLog(logFile, [`NO_ENDPOINT\t${ts}\t${target}`]);
          }
        }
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
        const { res } = await safeRequestWithRedirects(endpoint, {
          requestImpl,
          fetchImpl,
          lookupImpl,
          timeoutMs,
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": USER_AGENT,
          },
          body,
        });
        res.cancel?.();
        if (res.status >= 200 && res.status < 300) {
          sent++;
          sentSet.add(pairKey);
          await appendSentLog(logFile, [pairKey]);
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
    }
  }

  return {
    scannedPages: pages.length,
    pairsChecked,
    sent,
    skippedExisting,
    skippedNegative,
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
      `skipped ${summary.skippedNegative} negative-cached, ` +
      `${summary.noEndpoint} without endpoint, ${summary.failed} failed.`,
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await run();
}
