#!/usr/bin/env node
// Discover external links in built Hugo HTML pages and send idempotent W3C Webmentions.
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

const DEFAULT_PUBLIC_DIR = "public";
const DEFAULT_SECTIONS = ["posts", "snippets"];
const DEFAULT_LOG_FILE = ".sent_webmentions.log";
const DEFAULT_MAX_TARGETS = 50;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 1024 * 1024;
const DEFAULT_MAX_PER_HOST = 10;
const DEFAULT_HOST_DELAY_MS = 250;
const DEFAULT_MAX_DURATION_MS = 5 * 60 * 1000;
const MAX_REDIRECTS = 3;
export const NO_ENDPOINT_COOLDOWN_DAYS = 30;
const NO_ENDPOINT_MARK = "NO_ENDPOINT";
const MS_PER_DAY = 86_400_000;

const GET_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
// 307 and 308 repeat the POST. 303 answers it and points at a receipt to GET.
// 301 and 302 would turn the POST into a GET that delivers nothing.
const POST_REDIRECT_STATUSES = new Set([303, 307, 308]);

// Failures that will not clear up by the next run. Anything else is retried.
const PERMANENT_DISCOVERY_ERRORS = new Set([
  "ENOTFOUND",
  "ERR_BLOCKED_URL",
  "ERR_INVALID_URL",
  "ERR_TOO_MANY_REDIRECTS",
]);

const RAW_TEXT_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "textarea",
  "title",
  "iframe",
  "noembed",
  "noframes",
]);

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const USAGE = `Usage: node scripts/send-webmentions.mjs [options]

Scan built Hugo HTML pages for external links, discover W3C Webmention endpoints
(HTTP Link header or HTML <link>/<a> rel="webmention"), and send form-encoded
Webmentions idempotently using a persistent sent-log file.

Options:
  --public-dir <dir>       Built Hugo output directory (default: public)
  --site-url <url>         Canonical site base URL, e.g. https://rgoswami.me (or env SITE_URL)
  --sections <list>        Comma-separated section prefixes (default: posts,snippets)
  --log <file>             Persistent TSV log of sent (source, target) pairs and of targets
                           without an endpoint (default: .sent_webmentions.log)
  --max-targets <n>        Maximum new Webmentions to attempt per run (default: 50)
  --max-per-host <n>       Maximum target attempts per host per run, 0 to disable (default: 10)
  --host-delay-ms <n>      Minimum delay in ms between repeated requests to the same host (default: 250)
  --max-duration-ms <n>    Overall run deadline in ms, 0 to disable (default: 300000)
  --timeout-ms <n>         Per-request network timeout in milliseconds (default: 10000)
  --dry-run                Discover endpoints and report without sending or updating the log
  -h, --help               Show this help message`;

function codedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function parseSiteUrl(rawValue, label) {
  const trimmed = String(rawValue || "").trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${label}: ${rawValue}`);
  }
  if (
    !/^https?:$/.test(parsed.protocol) ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    trimmed.includes("?") ||
    trimmed.includes("#")
  ) {
    throw new Error(`Invalid ${label}: ${rawValue}`);
  }
  return parsed;
}

export function parseArgs(argv, env = process.env) {
  const options = {
    help: false,
    publicDir: DEFAULT_PUBLIC_DIR,
    siteUrl: (env.SITE_URL || "").trim(),
    sections: [...DEFAULT_SECTIONS],
    logFile: DEFAULT_LOG_FILE,
    maxTargets: DEFAULT_MAX_TARGETS,
    maxPerHost: DEFAULT_MAX_PER_HOST,
    hostDelayMs: DEFAULT_HOST_DELAY_MS,
    maxDurationMs: DEFAULT_MAX_DURATION_MS,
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
    } else if (name === "--max-per-host") {
      const { value, next } = takeValue(arg, i);
      if (!/^\d+$/.test(value)) {
        throw new Error("--max-per-host must be a non-negative integer");
      }
      options.maxPerHost = Number.parseInt(value, 10);
      i = next;
    } else if (name === "--host-delay-ms") {
      const { value, next } = takeValue(arg, i);
      if (!/^\d+$/.test(value)) {
        throw new Error("--host-delay-ms must be a non-negative integer");
      }
      options.hostDelayMs = Number.parseInt(value, 10);
      i = next;
    } else if (name === "--max-duration-ms") {
      const { value, next } = takeValue(arg, i);
      if (!/^\d+$/.test(value)) {
        throw new Error("--max-duration-ms must be a non-negative integer");
      }
      options.maxDurationMs = Number.parseInt(value, 10);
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
    const parsed = parseSiteUrl(options.siteUrl, "--site-url");
    options.siteUrl = parsed.href.replace(/\/+$/, "");
  }

  return options;
}

function isPublicIPv4Bytes(a, b, c, d) {
  if (
    !Number.isInteger(a) || a < 0 || a > 255 ||
    !Number.isInteger(b) || b < 0 || b > 255 ||
    !Number.isInteger(c) || c < 0 || c > 255 ||
    !Number.isInteger(d) || d < 0 || d > 255
  ) {
    return false;
  }
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT (100.64.0.0/10)
  if (a === 169 && b === 254) return false; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 88 && c === 99) return false; // 6to4 relay anycast (192.88.99.0/24)
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a >= 224) return false; // multicast / reserved
  return true;
}

function isPublicIPv4(ip) {
  const rawParts = String(ip).split(".");
  if (rawParts.length !== 4) return false;
  const parts = [];
  for (const part of rawParts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return false;
    parts.push(Number(part));
  }
  return isPublicIPv4Bytes(parts[0], parts[1], parts[2], parts[3]);
}

export function parseIPv6ToWords(ip) {
  if (typeof ip !== "string") return null;
  let s = ip.trim().replace(/^\[|\]$/g, "");
  const zoneIdx = s.indexOf("%");
  if (zoneIdx !== -1) {
    if (zoneIdx === s.length - 1) return null;
    s = s.slice(0, zoneIdx);
  }
  if (!s || !s.includes(":")) return null;

  const lower = s.toLowerCase();
  const doubleColonParts = lower.split("::");
  if (doubleColonParts.length > 2) return null;
  const hasCompression = doubleColonParts.length === 2;

  const parseSide = (part, allowIPv4Tail) => {
    if (part === "") return [];
    const tokens = part.split(":");
    const words = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok) return null;
      if (tok.includes(".")) {
        if (!allowIPv4Tail || i !== tokens.length - 1) return null;
        const octets = tok.split(".");
        if (octets.length !== 4) return null;
        const nums = [];
        for (const oct of octets) {
          if (!/^(?:0|[1-9]\d{0,2})$/.test(oct)) return null;
          const n = Number(oct);
          if (n > 255) return null;
          nums.push(n);
        }
        words.push((nums[0] << 8) | nums[1], (nums[2] << 8) | nums[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        words.push(Number.parseInt(tok, 16));
      }
    }
    return words;
  };

  if (hasCompression) {
    const left = parseSide(doubleColonParts[0], false);
    const right = parseSide(doubleColonParts[1], true);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    const out = new Uint16Array(8);
    for (let i = 0; i < left.length; i++) out[i] = left[i];
    for (let i = 0; i < right.length; i++) out[left.length + missing + i] = right[i];
    return out;
  }

  const words = parseSide(doubleColonParts[0], true);
  if (!words || words.length !== 8) return null;
  return Uint16Array.from(words);
}

export function isPublicIp(ip) {
  const normalized = String(ip || "").trim().replace(/^\[|\]$/g, "");
  if (!normalized || normalized.includes("%")) return false;
  const version = isIP(normalized);
  if (version === 4) return isPublicIPv4(normalized);
  if (version !== 6) return false;

  const h = parseIPv6ToWords(normalized);
  if (!h) return false;

  // IPv4-mapped IPv6 (::ffff:0:0/96): delegate last 32 bits to IPv4 check.
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
    return isPublicIPv4Bytes(h[6] >> 8, h[6] & 0xff, h[7] >> 8, h[7] & 0xff);
  }

  // Allowlist ONLY Global Unicast (2000::/3).
  if ((h[0] & 0xe000) !== 0x2000) return false;

  // Block special-purpose ranges inside 2000::/3.
  if (h[0] === 0x2001 && h[1] === 0x0000) return false; // 2001:0000::/32 Teredo
  if (h[0] === 0x2001 && h[1] === 0x0002 && h[2] === 0x0000) return false; // 2001:0002::/48 Benchmarking
  if (h[0] === 0x2001 && ((h[1] & 0xfff0) === 0x0010 || (h[1] & 0xfff0) === 0x0020)) return false; // ORCHID / ORCHIDv2
  if (h[0] === 0x2001 && h[1] === 0x0db8) return false; // 2001:0db8::/32 Documentation
  if (h[0] === 0x2002) return false; // 2002::/16 6to4
  if (h[0] === 0x3fff && (h[1] & 0xf000) === 0x0000) return false; // 3fff::/20 RFC 9637 Documentation

  return true;
}

export async function assertSafePublicUrl(rawUrl, lookupImpl = dnsLookup) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw codedError("ERR_INVALID_URL", `Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw codedError("ERR_BLOCKED_URL", `Unsupported scheme: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw codedError("ERR_BLOCKED_URL", "URLs with credentials are not allowed");
  }
  if (parsed.port !== "" && parsed.port !== "80" && parsed.port !== "443") {
    throw codedError("ERR_BLOCKED_URL", `Blocked non-standard port: ${parsed.port}`);
  }

  const rawHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const host = rawHost.replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa")
  ) {
    throw codedError("ERR_BLOCKED_URL", `Blocked host: ${rawHost || host}`);
  }

  const literalFamily = isIP(host);
  if (literalFamily) {
    if (!isPublicIp(host)) throw codedError("ERR_BLOCKED_URL", `Blocked non-public IP: ${host}`);
    return { url: parsed, addresses: [{ address: host, family: literalFamily }] };
  }

  const records = await lookupImpl(host, { all: true });
  const list = Array.isArray(records) ? records : records ? [records] : [];
  if (!list.length) throw codedError("ENOTFOUND", `DNS returned no records for ${host}`);
  const addresses = [];
  const seen = new Set();
  for (const rec of list) {
    const addr = typeof rec === "string" ? rec : rec?.address;
    const family = isIP(addr || "");
    if (!family || !isPublicIp(addr)) {
      throw codedError("ERR_BLOCKED_URL", `Blocked non-public resolved IP for ${host}: ${addr}`);
    }
    if (!seen.has(addr)) {
      seen.add(addr);
      addresses.push({ address: addr, family });
    }
  }
  return { url: parsed, addresses };
}

export async function pinnedFetch(url, init = {}) {
  const {
    method = "GET",
    headers = {},
    body,
    signal,
    addresses: providedAddresses,
    lookupImpl = dnsLookup,
  } = init;

  const makeAbortError = () => {
    if (signal?.reason !== undefined) {
      return signal.reason instanceof Error ? signal.reason : new Error(String(signal.reason));
    }
    const err = new Error("The operation was aborted");
    err.name = "AbortError";
    return err;
  };

  if (signal?.aborted) {
    throw makeAbortError();
  }

  let parsed;
  let addresses;
  if (Array.isArray(providedAddresses) && providedAddresses.length > 0) {
    parsed = url instanceof URL ? url : new URL(String(url));
    addresses = providedAddresses;
  } else {
    const validated = await assertSafePublicUrl(String(url), lookupImpl);
    parsed = validated.url;
    addresses = validated.addresses;
  }

  const isHttps = parsed.protocol === "https:";
  const cleanHostname = parsed.hostname.replace(/^\[|\]$/g, "");
  const isLiteralIp = isIP(cleanHostname) !== 0;
  const port = parsed.port ? Number.parseInt(parsed.port, 10) : isHttps ? 443 : 80;

  const reqHeaders = {};
  const hasHeader = (name) =>
    Object.keys(reqHeaders).some(k => k.toLowerCase() === name.toLowerCase());
  if (headers instanceof Headers) {
    for (const [k, v] of headers.entries()) {
      reqHeaders[k] = v;
    }
  } else if (headers && typeof headers === "object") {
    for (const [k, v] of Object.entries(headers)) {
      if (v !== undefined) reqHeaders[k] = String(v);
    }
  }
  if (!hasHeader("host")) {
    reqHeaders.Host = parsed.host;
  }
  if (!hasHeader("accept-encoding")) {
    reqHeaders["Accept-Encoding"] = "identity";
  }

  let bodyBuf = null;
  if (body !== undefined && body !== null) {
    bodyBuf = Buffer.isBuffer(body)
      ? body
      : body instanceof Uint8Array
        ? Buffer.from(body.buffer, body.byteOffset, body.byteLength)
        : Buffer.from(String(body), "utf8");
    if (!hasHeader("content-length")) {
      reqHeaders["Content-Length"] = String(bodyBuf.length);
    }
  }

  const lookup = (_hostname, options, cb) => {
    const callback = typeof options === "function" ? options : cb;
    const wantAll = typeof options === "object" && options !== null && Boolean(options.all);
    const reqFamily = typeof options === "object" && options !== null ? options.family : 0;
    let candidates = addresses;
    if (reqFamily === 4 || reqFamily === 6) {
      const matching = addresses.filter(a => a.family === reqFamily);
      if (matching.length) candidates = matching;
    }
    process.nextTick(() => {
      if (!candidates.length) {
        const err = new Error("No pinned IP address available");
        err.code = "ENOTFOUND";
        callback(err);
        return;
      }
      if (wantAll) {
        callback(null, candidates.map(a => ({ address: a.address, family: a.family })));
      } else {
        callback(null, candidates[0].address, candidates[0].family);
      }
    });
  };

  const reqOptions = {
    protocol: parsed.protocol,
    hostname: cleanHostname,
    port,
    path: `${parsed.pathname}${parsed.search}`,
    method,
    headers: reqHeaders,
    lookup,
    agent: false,
  };
  if (isHttps && !isLiteralIp) {
    reqOptions.servername = cleanHostname.replace(/\.+$/, "");
  }

  return await new Promise((resolvePromise, rejectPromise) => {
    let responseResolved = false;
    let activeRes = null;
    let activeStream = null;

    const destroyAll = (err) => {
      if (activeStream && activeStream !== activeRes && !activeStream.destroyed) {
        activeStream.destroy(err);
      }
      if (activeRes && !activeRes.destroyed) {
        activeRes.destroy(err);
      }
      if (!req.destroyed) {
        req.destroy(err);
      }
    };

    const onAbort = () => {
      const err = makeAbortError();
      signal?.removeEventListener("abort", onAbort);
      if (!responseResolved) {
        responseResolved = true;
        destroyAll(err);
        rejectPromise(err);
      } else {
        destroyAll(err);
      }
    };

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    const req = (isHttps ? httpsRequest : httpRequest)(reqOptions);

    req.on("error", (err) => {
      if (!responseResolved) {
        responseResolved = true;
        signal?.removeEventListener("abort", onAbort);
        rejectPromise(err);
      } else if (activeStream && !activeStream.destroyed) {
        activeStream.destroy(err);
      } else if (activeRes && !activeRes.destroyed) {
        activeRes.destroy(err);
      }
    });

    req.on("response", (res) => {
      if (responseResolved) {
        res.destroy();
        return;
      }
      responseResolved = true;
      activeRes = res;

      const status = res.statusCode ?? 0;
      const responseHeaders = new Headers();
      if (Array.isArray(res.rawHeaders)) {
        for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) {
          try {
            responseHeaders.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
          } catch {
            // Ignore malformed remote header lines.
          }
        }
      } else {
        for (const [k, v] of Object.entries(res.headers || {})) {
          if (v === undefined) continue;
          const values = Array.isArray(v) ? v : [v];
          for (const item of values) {
            try {
              responseHeaders.append(k, String(item));
            } catch {
              // Ignore malformed remote header lines.
            }
          }
        }
      }

      let closed = false;
      let started = false;
      let bodyUsed = false;
      let streamController = null;

      const finishCleanup = () => {
        signal?.removeEventListener("abort", onAbort);
      };

      const closeOnce = () => {
        if (closed) return;
        closed = true;
        finishCleanup();
        try {
          streamController?.close();
        } catch {
          // Ignore already-closed controller.
        }
      };

      const errorOnce = (err) => {
        if (closed) return;
        closed = true;
        finishCleanup();
        destroyAll();
        try {
          streamController?.error(err);
        } catch {
          // Ignore already-errored controller.
        }
      };

      const webBody = new ReadableStream(
        {
          start(controller) {
            streamController = controller;
            res.on("error", errorOnce);
            res.on("close", () => {
              if (!closed && !started && res.readableLength === 0) {
                if (signal?.aborted) errorOnce(makeAbortError());
                else closeOnce();
              }
            });
          },
          pull() {
            if (closed) return;
            if (!started) {
              started = true;
              if (res.readableEnded && res.readableLength === 0) {
                closeOnce();
                return;
              }
              const enc = (responseHeaders.get("content-encoding") || "").trim().toLowerCase();
              let stream = res;
              if (enc === "gzip" || enc === "x-gzip") {
                stream = createGunzip();
                res.pipe(stream);
              } else if (enc === "deflate") {
                stream = createInflate();
                res.pipe(stream);
              } else if (enc === "br") {
                stream = createBrotliDecompress();
                res.pipe(stream);
              }
              activeStream = stream;
              if (stream !== res) {
                stream.on("error", errorOnce);
              }
              stream.on("data", (chunk) => {
                if (closed) return;
                try {
                  streamController.enqueue(
                    new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength),
                  );
                  if (streamController.desiredSize !== null && streamController.desiredSize <= 0) {
                    stream.pause();
                  }
                } catch (err) {
                  errorOnce(err);
                }
              });
              stream.on("end", closeOnce);
              stream.on("close", () => {
                if (!closed) {
                  if (signal?.aborted) errorOnce(makeAbortError());
                  else closeOnce();
                }
              });
              stream.resume();
            } else if (activeStream && !activeStream.destroyed) {
              activeStream.resume();
            }
          },
          cancel() {
            closed = true;
            finishCleanup();
            destroyAll();
          },
        },
        { highWaterMark: 0 },
      );

      webBody.destroy = () => {
        closed = true;
        finishCleanup();
        destroyAll();
        webBody.cancel().catch(() => {});
      };

      resolvePromise({
        status,
        ok: status >= 200 && status < 300,
        headers: responseHeaders,
        body: webBody,
        async text() {
          if (bodyUsed) throw new Error("Body has already been read");
          bodyUsed = true;
          const reader = webBody.getReader();
          const chunks = [];
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              chunks.push(Buffer.from(value));
            }
          } finally {
            try {
              reader.releaseLock();
            } catch {
              // Ignore if already released.
            }
          }
          return Buffer.concat(chunks).toString("utf8");
        },
      });
    });

    if (bodyBuf !== null) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

async function cancelBody(res) {
  if (!res || !res.body) return;
  try {
    if (typeof res.body.cancel === "function") {
      await res.body.cancel();
      return;
    }
  } catch {
    // Fall through to destroy if locked or already errored.
  }
  try {
    if (typeof res.body.destroy === "function") {
      res.body.destroy();
    }
  } catch {
    // Ignore teardown errors.
  }
}

function decodeHtmlEntities(text) {
  return String(text || "").replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g,
    (match, body) => {
      if (body[0] === "#") {
        const isHex = body[1] === "x" || body[1] === "X";
        const cp = Number.parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
        if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
          return "\uFFFD";
        }
        return String.fromCodePoint(cp);
      }
      const key = body.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key)
        ? NAMED_ENTITIES[key]
        : match;
    },
  );
}

function scanHtmlTags(html) {
  const src = String(html || "");
  const len = src.length;
  const tags = [];
  let i = 0;
  let templateDepth = 0;

  while (i < len) {
    const lt = src.indexOf("<", i);
    if (lt === -1) break;
    i = lt;

    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }
    if (src[i + 1] === "!" || src[i + 1] === "?") {
      if (src.startsWith("<![CDATA[", i)) {
        const end = src.indexOf("]]>", i + 9);
        i = end === -1 ? len : end + 3;
      } else {
        const end = src.indexOf(">", i + 2);
        i = end === -1 ? len : end + 1;
      }
      continue;
    }

    if (src[i + 1] === "/") {
      let j = i + 2;
      if (j < len && /[A-Za-z]/.test(src[j])) {
        const nameStart = j;
        while (j < len && /[A-Za-z0-9:-]/.test(src[j])) j++;
        const name = src.slice(nameStart, j).toLowerCase();
        const gt = src.indexOf(">", j);
        i = gt === -1 ? len : gt + 1;
        if (name === "template") {
          if (templateDepth > 0) templateDepth--;
        } else if (templateDepth === 0) {
          tags.push({ name, isClosing: true, selfClosing: false, attrs: null });
        }
        continue;
      }
      i = lt + 1;
      continue;
    }

    if (i + 1 >= len || !/[A-Za-z]/.test(src[i + 1])) {
      i = lt + 1;
      continue;
    }
    let j = i + 1;
    const nameStart = j;
    while (j < len && /[A-Za-z0-9:-]/.test(src[j])) j++;
    const name = src.slice(nameStart, j).toLowerCase();
    const attrs = Object.create(null);
    let selfClosing = false;

    while (j < len) {
      while (j < len && /\s/.test(src[j])) j++;
      if (j >= len) break;
      if (src[j] === ">") {
        j++;
        break;
      }
      if (src[j] === "/") {
        if (src[j + 1] === ">") {
          selfClosing = true;
          j += 2;
          break;
        }
        j++;
        continue;
      }
      const attrStart = j;
      while (j < len && !/[\s=/>"']/.test(src[j])) j++;
      if (j === attrStart) {
        j++;
        continue;
      }
      const attrName = src.slice(attrStart, j).toLowerCase();
      while (j < len && /\s/.test(src[j])) j++;

      let attrVal = "";
      if (j < len && src[j] === "=") {
        j++;
        while (j < len && /\s/.test(src[j])) j++;
        if (j < len && (src[j] === '"' || src[j] === "'")) {
          const quote = src[j++];
          const endQuote = src.indexOf(quote, j);
          if (endQuote === -1) {
            attrVal = src.slice(j);
            j = len;
          } else {
            attrVal = src.slice(j, endQuote);
            j = endQuote + 1;
          }
        } else {
          const valStart = j;
          while (j < len && !/[\s>]/.test(src[j])) {
            if (attrName !== "href" && src[j] === "/" && src[j + 1] === ">") break;
            j++;
          }
          attrVal = src.slice(valStart, j);
        }
      }
      if (!(attrName in attrs)) attrs[attrName] = decodeHtmlEntities(attrVal);
    }

    i = j;
    if (RAW_TEXT_TAGS.has(name)) {
      const closeRe = new RegExp(`</${name}(?:[\\s/>]|$)`, "gi");
      closeRe.lastIndex = i;
      const closeMatch = closeRe.exec(src);
      if (!closeMatch) {
        i = len;
      } else {
        const gt = src.indexOf(">", closeMatch.index + 2 + name.length);
        i = gt === -1 ? len : gt + 1;
      }
      continue;
    }
    if (name === "template") {
      if (!selfClosing) templateDepth++;
      continue;
    }
    if (templateDepth === 0) {
      tags.push({ name, isClosing: false, selfClosing, attrs });
    }
  }

  return tags;
}

function resolveDocumentBase(tags, fallbackUrl) {
  for (const tag of tags) {
    if (!tag.isClosing && tag.name === "base" && "href" in tag.attrs) {
      const rawBase = tag.attrs.href.trim();
      if (rawBase) {
        try {
          const resolvedBase = new URL(rawBase, fallbackUrl);
          if (resolvedBase.protocol === "https:" || resolvedBase.protocol === "http:") {
            return resolvedBase.href;
          }
        } catch {
          // Ignore malformed <base href>.
        }
      }
      break;
    }
  }
  return fallbackUrl;
}

export function extractExternalTargets(html, sourceUrl, siteOrigin) {
  const tags = scanHtmlTags(html);
  const baseUrl = resolveDocumentBase(tags, sourceUrl);

  // Only inspect the primary top-level <article> (handling nested <article> elements properly).
  // Pages without an <article> element yield no targets so nav/footer links are never pinged.
  let articleState = "before"; // "before" | "inside" | "done"
  let articleDepth = 0;
  const targets = new Set();

  for (const tag of tags) {
    if (tag.name === "article") {
      if (!tag.isClosing) {
        if (articleState === "before") {
          articleState = "inside";
          articleDepth = 1;
        } else if (articleState === "inside") {
          articleDepth++;
        }
      } else if (articleState === "inside") {
        articleDepth--;
        if (articleDepth === 0) {
          articleState = "done";
          break;
        }
      }
      continue;
    }

    if (articleState !== "inside" || tag.isClosing || tag.name !== "a") continue;
    const href = (tag.attrs.href || "").trim();
    if (!href || href.startsWith("#") || /^(?:mailto|tel|javascript|data):/i.test(href)) continue;

    let resolved;
    try {
      resolved = new URL(href, baseUrl);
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

  const len = headerValue.length;
  let i = 0;

  const skipWS = () => {
    while (i < len && (headerValue[i] === " " || headerValue[i] === "\t")) i++;
  };

  const skipToNextComma = () => {
    let inQuotes = false;
    while (i < len) {
      const ch = headerValue[i++];
      if (inQuotes) {
        if (ch === "\\" && i < len) i++;
        else if (ch === '"') inQuotes = false;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        break;
      }
    }
  };

  while (i < len) {
    skipWS();
    if (i < len && headerValue[i] === ",") {
      i++;
      continue;
    }
    if (i >= len) break;

    if (headerValue[i] !== "<") {
      skipToNextComma();
      continue;
    }

    i++; // consume '<'
    const hrefStart = i;
    while (i < len && headerValue[i] !== ">") i++;
    if (i >= len) break;
    const rawHref = headerValue.slice(hrefStart, i).trim();
    i++; // consume '>'

    let firstRel = null;
    let malformed = false;

    while (i < len) {
      skipWS();
      if (i >= len) break;
      if (headerValue[i] === ",") {
        i++;
        break;
      }
      if (headerValue[i] !== ";") {
        malformed = true;
        skipToNextComma();
        break;
      }
      i++; // consume ';'
      skipWS();

      const nameStart = i;
      while (
        i < len &&
        headerValue[i] !== "=" &&
        headerValue[i] !== ";" &&
        headerValue[i] !== "," &&
        headerValue[i] !== " " &&
        headerValue[i] !== "\t"
      ) {
        i++;
      }
      const paramName = headerValue.slice(nameStart, i).toLowerCase();
      skipWS();

      let paramValue = "";
      if (i < len && headerValue[i] === "=") {
        i++; // consume '='
        skipWS();
        if (i < len && headerValue[i] === '"') {
          i++; // consume opening '"'
          let val = "";
          let closed = false;
          while (i < len) {
            const ch = headerValue[i++];
            if (ch === "\\") {
              if (i < len) val += headerValue[i++];
            } else if (ch === '"') {
              closed = true;
              break;
            } else {
              val += ch;
            }
          }
          if (!closed) {
            malformed = true;
            break;
          }
          paramValue = val;
        } else {
          const valStart = i;
          while (
            i < len &&
            headerValue[i] !== ";" &&
            headerValue[i] !== "," &&
            headerValue[i] !== " " &&
            headerValue[i] !== "\t"
          ) {
            i++;
          }
          paramValue = headerValue.slice(valStart, i);
        }
      }

      if (paramName === "rel" && firstRel === null) {
        firstRel = paramValue;
      }
    }

    if (!malformed && firstRel !== null) {
      const tokens = firstRel.toLowerCase().split(/\s+/).filter(Boolean);
      if (tokens.includes("webmention")) {
        try {
          const resolved = new URL(rawHref, baseUrl);
          if (resolved.protocol === "https:" || resolved.protocol === "http:") {
            return resolved.href;
          }
        } catch {
          // Ignore malformed URI-reference and inspect subsequent Link entries.
        }
      }
    }
  }

  return null;
}

export function discoverEndpointFromHtml(html, baseUrl) {
  const tags = scanHtmlTags(html);
  const effectiveBase = resolveDocumentBase(tags, baseUrl);

  for (const tag of tags) {
    if (tag.isClosing || (tag.name !== "link" && tag.name !== "a")) continue;
    if (!("href" in tag.attrs) || !tag.attrs.rel) continue;
    const rels = tag.attrs.rel.toLowerCase().split(/\s+/).filter(Boolean);
    if (!rels.includes("webmention")) continue;
    try {
      const resolved = new URL(tag.attrs.href.trim(), effectiveBase);
      if (resolved.protocol === "https:" || resolved.protocol === "http:") return resolved.href;
    } catch {
      continue;
    }
  }
  return null;
}

export async function readTextLimited(res, maxBytes = DEFAULT_MAX_BYTES) {
  if (maxBytes <= 0) {
    await cancelBody(res);
    return "";
  }
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const buf =
          typeof value === "string"
            ? Buffer.from(value, "utf8")
            : Buffer.isBuffer(value)
              ? value
              : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        const remaining = maxBytes - total;
        if (buf.length >= remaining) {
          if (remaining > 0) {
            chunks.push(buf.subarray(0, remaining));
            total += remaining;
          }
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(buf);
        total += buf.length;
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Ignore if already released.
      }
    }
    return Buffer.concat(chunks, total).toString("utf8");
  }
  if (typeof res.text === "function") {
    const text = await res.text();
    const buf = Buffer.from(text, "utf8");
    return buf.length > maxBytes ? buf.subarray(0, maxBytes).toString("utf8") : text;
  }
  return "";
}

async function safeFetchWithRedirects(
  url,
  {
    fetchImpl = pinnedFetch,
    lookupImpl = dnsLookup,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    method = "GET",
    headers = {},
    body,
    onRequestHost,
  },
) {
  const usePinned = !fetchImpl || fetchImpl === pinnedFetch;
  let current = url;
  let request = { method, headers, body };

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const { url: parsed, addresses } = await assertSafePublicUrl(current, lookupImpl);
    if (onRequestHost) {
      await onRequestHost(parsed.hostname.toLowerCase());
    }
    const signal =
      typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(timeoutMs)
        : undefined;
    const res = usePinned
      ? await pinnedFetch(parsed.href, {
          ...request,
          redirect: "manual",
          signal,
          addresses,
        })
      : await fetchImpl(current, {
          ...request,
          redirect: "manual",
          signal,
        });

    const redirectStatuses =
      request.method === "POST" ? POST_REDIRECT_STATUSES : GET_REDIRECT_STATUSES;
    if (redirectStatuses.has(res.status)) {
      const loc = res.headers?.get?.("location");
      if (!loc) return { res, finalUrl: current };
      await cancelBody(res);
      if (hop === MAX_REDIRECTS) break;
      if (res.status === 303 && request.method === "POST") {
        request = {
          method: "GET",
          headers: Object.fromEntries(
            Object.entries(headers).filter(([name]) => !/^content-/i.test(name)),
          ),
          body: undefined,
        };
      }
      current = new URL(loc, current).href;
      continue;
    }
    return { res, finalUrl: current };
  }
  throw codedError("ERR_TOO_MANY_REDIRECTS", "Too many redirects");
}

async function discoverWebmentionEndpointDetailed(
  targetUrl,
  {
    fetchImpl = pinnedFetch,
    lookupImpl = dnsLookup,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = DEFAULT_MAX_BYTES,
    onRequestHost,
  } = {},
) {
  const { res, finalUrl } = await safeFetchWithRedirects(targetUrl, {
    fetchImpl,
    lookupImpl,
    timeoutMs,
    onRequestHost,
    headers: {
      Accept: "text/html, application/xhtml+xml;q=0.9, */*;q=0.1",
      "User-Agent": "hello-friend-ng-hz-webmention-sender/1.0",
    },
  });

  if (!res.ok) {
    await cancelBody(res);
    const permanentClientError =
      res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
    return {
      endpoint: null,
      terminalNoEndpoint: permanentClientError,
      transientError: !permanentClientError,
    };
  }

  const linkHeader = res.headers?.get?.("link") || "";
  const headerEndpoint = parseLinkHeaderEndpoint(linkHeader, finalUrl);
  if (headerEndpoint) {
    await cancelBody(res);
    await assertSafePublicUrl(headerEndpoint, lookupImpl);
    return { endpoint: headerEndpoint, terminalNoEndpoint: false, transientError: false };
  }

  const contentType = (res.headers?.get?.("content-type") || "").toLowerCase();
  if (contentType && !contentType.includes("html") && !contentType.includes("xhtml")) {
    await cancelBody(res);
    return { endpoint: null, terminalNoEndpoint: true, transientError: false };
  }

  const html = await readTextLimited(res, maxBytes);
  const htmlEndpoint = discoverEndpointFromHtml(html, finalUrl);
  if (!htmlEndpoint) {
    return { endpoint: null, terminalNoEndpoint: true, transientError: false };
  }
  await assertSafePublicUrl(htmlEndpoint, lookupImpl);
  return { endpoint: htmlEndpoint, terminalNoEndpoint: false, transientError: false };
}

export async function discoverWebmentionEndpoint(targetUrl, options = {}) {
  const result = await discoverWebmentionEndpointDetailed(targetUrl, options);
  return result.endpoint;
}

// Each log line is either "source<TAB>target" for a delivered mention, or
// "NO_ENDPOINT<TAB>epoch-ms<TAB>target" for a target that takes none.
export async function loadSentLog(
  logPath,
  { now = new Date(), cooldownDays = NO_ENDPOINT_COOLDOWN_DAYS } = {},
) {
  const nowMs = new Date(now).getTime();
  const cooldownMs = Math.max(0, cooldownDays) * MS_PER_DAY;
  const sent = new Set();
  const noEndpoint = new Map();

  let raw = "";
  try {
    raw = await readFile(logPath, "utf8");
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
  }

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const cols = trimmed.split("\t");
    if (cols[0] === NO_ENDPOINT_MARK) {
      const checkedMs = /^\d+$/.test(cols[1] || "") ? Number(cols[1]) : NaN;
      const target = cols[2];
      if (!target || !(nowMs - checkedMs < cooldownMs)) continue;
      if (checkedMs > (noEndpoint.get(target) ?? -Infinity)) noEndpoint.set(target, checkedMs);
    } else if (cols.length === 2 && cols[0] && cols[1]) {
      sent.add(trimmed);
    }
  }
  return { sent, noEndpoint };
}

export async function appendSentLog(logPath, entries) {
  if (!entries.length) return;
  await mkdir(dirname(resolve(logPath)), { recursive: true });
  await appendFile(logPath, entries.join("\n") + "\n", "utf8");
}

function extractPublishedTimeMs(html) {
  const tags = scanHtmlTags(html);
  let fallbackTimeMs = null;
  for (const tag of tags) {
    if (tag.isClosing) continue;
    if (tag.name === "meta") {
      const prop = (tag.attrs.property || tag.attrs.name || "").toLowerCase();
      if (prop === "article:published_time" && tag.attrs.content) {
        const ms = Date.parse(tag.attrs.content.trim());
        if (Number.isFinite(ms)) return ms;
      }
    } else if (tag.name === "time" && fallbackTimeMs === null && tag.attrs.datetime) {
      const ms = Date.parse(tag.attrs.datetime.trim());
      if (Number.isFinite(ms)) fallbackTimeMs = ms;
    }
  }
  return fallbackTimeMs;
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
  const base = parseSiteUrl(siteUrl, "siteUrl").href.replace(/\/+$/, "");
  const pages = [];

  for (const section of sections) {
    const sectionDir = join(root, section);
    const files = await walkHtmlFiles(sectionDir);
    for (const filePath of files) {
      const rel = relative(root, dirname(filePath)).split("\\").join("/");
      if (!rel || rel === section || /(?:^|\/)page\/\d+$/.test(rel)) continue;
      let publishedMs = null;
      try {
        const html = await readFile(filePath, "utf8");
        publishedMs = extractPublishedTimeMs(html);
      } catch {
        publishedMs = null;
      }
      // Escape the directory name the way the published URL spells it.
      const path = encodeURI(rel).replace(/[?#]/g, encodeURIComponent);
      pages.push({
        filePath,
        sourceUrl: new URL(`${path}/`, `${base}/`).href,
        publishedMs,
      });
    }
  }

  pages.sort((a, b) => {
    const aHas = Number.isFinite(a.publishedMs);
    const bHas = Number.isFinite(b.publishedMs);
    if (aHas && bHas && a.publishedMs !== b.publishedMs) {
      return b.publishedMs - a.publishedMs;
    }
    if (aHas !== bHas) return aHas ? -1 : 1;
    return b.sourceUrl.localeCompare(a.sourceUrl);
  });

  return pages.map(({ filePath, sourceUrl }) => ({ filePath, sourceUrl }));
}

function defaultDelay(ms) {
  return new Promise(resolveTimer => setTimeout(resolveTimer, ms));
}

export async function sendWebmentions({
  publicDir = DEFAULT_PUBLIC_DIR,
  siteUrl,
  sections = DEFAULT_SECTIONS,
  logFile = DEFAULT_LOG_FILE,
  maxTargets = DEFAULT_MAX_TARGETS,
  maxPerHost = DEFAULT_MAX_PER_HOST,
  hostDelayMs = DEFAULT_HOST_DELAY_MS,
  maxDurationMs = DEFAULT_MAX_DURATION_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  dryRun = false,
  fetchImpl = pinnedFetch,
  lookupImpl = dnsLookup,
  now = new Date(),
  noEndpointCooldownDays = NO_ENDPOINT_COOLDOWN_DAYS,
  delayImpl = defaultDelay,
} = {}) {
  if (!siteUrl) throw new Error("siteUrl is required");
  if (typeof fetchImpl !== "function") throw new Error("No fetch implementation available");

  const parsedSiteUrl = parseSiteUrl(siteUrl, "siteUrl");
  const normalizedSiteUrl = parsedSiteUrl.href.replace(/\/+$/, "");
  const siteOrigin = parsedSiteUrl.origin;
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(nowMs)) throw new Error(`Invalid date: ${now}`);
  const deadline = maxDurationMs > 0 ? Date.now() + maxDurationMs : Infinity;

  const pages = await collectArticlePages(publicDir, normalizedSiteUrl, sections);
  const { sent: sentPairs, noEndpoint: noEndpointTargets } = await loadSentLog(logFile, {
    now: nowMs,
    cooldownDays: noEndpointCooldownDays,
  });
  const endpointCache = new Map();
  const hostCounts = new Map();
  const hostLastRequestMs = new Map();
  const pendingLog = [];

  const flushPendingLog = async () => {
    if (dryRun || !pendingLog.length) return;
    const batch = pendingLog.splice(0, pendingLog.length);
    await appendSentLog(logFile, batch);
  };

  const remainingTimeoutMs = () => {
    if (!Number.isFinite(deadline)) return timeoutMs;
    return Math.max(1, Math.min(timeoutMs, deadline - Date.now()));
  };

  const throttleHost = async (host) => {
    if (hostDelayMs <= 0 || !host) return;
    const prev = hostLastRequestMs.get(host);
    if (prev !== undefined) {
      const wait = hostDelayMs - (Date.now() - prev);
      if (wait > 0 && (!Number.isFinite(deadline) || Date.now() + wait < deadline)) {
        await delayImpl(wait);
      }
    }
    hostLastRequestMs.set(host, Date.now());
  };

  let pairsChecked = 0;
  let skippedExisting = 0;
  let skippedNoEndpoint = 0;
  let skippedHostCap = 0;
  let sent = 0;
  let noEndpoint = 0;
  let failed = 0;
  let timedOut = false;

  try {
    outer: for (const page of pages) {
      if (Date.now() >= deadline) {
        timedOut = true;
        break outer;
      }
      const html = await readFile(page.filePath, "utf8");
      const targets = extractExternalTargets(html, page.sourceUrl, siteOrigin);

      for (const target of targets) {
        const pairKey = `${page.sourceUrl}\t${target}`;
        if (sentPairs.has(pairKey)) {
          skippedExisting++;
          continue;
        }
        if (noEndpointTargets.has(target)) {
          skippedNoEndpoint++;
          continue;
        }
        const targetHost = new URL(target).hostname.toLowerCase();
        if (maxPerHost > 0 && (hostCounts.get(targetHost) || 0) >= maxPerHost) {
          skippedHostCap++;
          continue;
        }
        if (Date.now() >= deadline) {
          timedOut = true;
          break outer;
        }
        if (pairsChecked >= maxTargets) break outer;
        pairsChecked++;
        hostCounts.set(targetHost, (hostCounts.get(targetHost) || 0) + 1);

        let discovery;
        if (endpointCache.has(target)) {
          discovery = endpointCache.get(target);
        } else {
          try {
            discovery = await discoverWebmentionEndpointDetailed(target, {
              fetchImpl,
              lookupImpl,
              timeoutMs: remainingTimeoutMs(),
              onRequestHost: throttleHost,
            });
          } catch (err) {
            const permanent = PERMANENT_DISCOVERY_ERRORS.has(err?.code);
            discovery = {
              endpoint: null,
              terminalNoEndpoint: permanent,
              transientError: !permanent,
            };
          }
          endpointCache.set(target, discovery);
        }

        if (!discovery.endpoint) {
          if (discovery.transientError) {
            failed++;
          } else {
            noEndpoint++;
            if (discovery.terminalNoEndpoint) {
              noEndpointTargets.set(target, nowMs);
              pendingLog.push(`${NO_ENDPOINT_MARK}\t${nowMs}\t${target}`);
              await flushPendingLog();
            }
          }
          continue;
        }

        if (dryRun) {
          sent++;
          continue;
        }

        if (Date.now() >= deadline) {
          timedOut = true;
          break outer;
        }

        try {
          const body = new URLSearchParams({ source: page.sourceUrl, target }).toString();
          const { res } = await safeFetchWithRedirects(discovery.endpoint, {
            fetchImpl,
            lookupImpl,
            timeoutMs: remainingTimeoutMs(),
            onRequestHost: throttleHost,
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "User-Agent": "hello-friend-ng-hz-webmention-sender/1.0",
            },
            body,
          });
          await cancelBody(res);
          if (res.status >= 200 && res.status < 300) {
            sent++;
            sentPairs.add(pairKey);
            pendingLog.push(pairKey);
            await flushPendingLog();
          } else {
            failed++;
          }
        } catch {
          failed++;
        }
      }
    }
  } finally {
    await flushPendingLog();
  }

  return {
    scannedPages: pages.length,
    pairsChecked,
    sent,
    skippedExisting,
    skippedNoEndpoint,
    skippedHostCap,
    noEndpoint,
    failed,
    timedOut,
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
      `${summary.skippedNoEndpoint} known to have no endpoint and ` +
      `${summary.skippedHostCap} over the per-host limit, ` +
      `${summary.noEndpoint} without endpoint, ${summary.failed} failed.` +
      (summary.timedOut ? " Stopped at the run deadline." : ""),
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await run();
}
