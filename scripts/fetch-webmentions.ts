#!/usr/bin/env node
// Fetches the webmentions of a site from webmention.io and adds them to its data files, one for
// each page. The layout shows them when Hugo builds the site.

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { isRecord } from "../assets/js/lib/json.ts";
import { isCommand, messageOf, runCommand, trimSlashes, wholeNumber } from "./lib/command.ts";
import { replaceFile } from "./lib/files.ts";
import { readText } from "./lib/response.ts";
import { mergeMentions, slugOf } from "./lib/webmentions.ts";

const USAGE = `Usage: node scripts/fetch-webmentions.ts [options]

Fetch Webmentions from webmention.io (JF2) and merge them into per-page JSON
files under data/webmentions/ for static Hugo rendering.

Options:
  --domain <host>       Target site domain (or env WEBMENTIONS_DOMAIN)
  --token=<secret>      webmention.io API token (or env WEBMENTIONS_TOKEN)
  --out, --data-dir <d> Output directory (default: data/webmentions or WEBMENTIONS_DIR)
  --since <iso>         Only fetch mentions received since ISO-8601 timestamp
  --since-days <n>      Only fetch mentions from the last N days (default: 30)
  --all                 Fetch complete history (ignores --since / --since-days)
  --per-page <n>        Mentions requested per API page (1..1000, default: 500)
  --max-pages <n>       Maximum API pages to fetch (1..100, default: 20)
  --base-path <path>    Optional site baseURL subpath to strip (e.g. /blog)
  --no-www              Do not accept www.<domain> targets
  --strict              Exit non-zero when domain or token is missing
  -h, --help            Show this help message`;

const SERVICE = "https://webmention.io/api/mentions.jf2";
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_MENTIONS = 25_000;
const MS_PER_DAY = 86_400_000;
/** Names between dots. No name starts or ends with a hyphen. */
const DOMAIN = /^(\b[a-z\d-]+\b\.)+\b[a-z\d-]+\b$/;

type Options = NonNullable<ReturnType<typeof readOptions>>;

export function readOptions(argv: string[], env: NodeJS.ProcessEnv) {
  const { values } = parseArgs({
    // --data-dir is another name for --out.
    args: argv.map((argument) => argument.replace(/^--data-dir(=|$)/, "--out$1")),
    options: {
      domain: { type: "string", default: env.WEBMENTIONS_DOMAIN ?? "" },
      token: { type: "string", default: env.WEBMENTIONS_TOKEN ?? "" },
      out: { type: "string", default: env.WEBMENTIONS_DIR || "data/webmentions" },
      since: { type: "string" },
      "since-days": { type: "string", default: "30" },
      all: { type: "boolean" },
      "per-page": { type: "string", default: "500" },
      "max-pages": { type: "string", default: "20" },
      "base-path": { type: "string", default: "" },
      "no-www": { type: "boolean" },
      strict: { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return undefined;

  const domain = values.domain.trim().toLowerCase();
  if (domain && !DOMAIN.test(domain)) throw new Error(`Invalid domain: ${values.domain.trim()}`);
  const dataDir = values.out.trim();
  if (!dataDir) throw new Error("--out must not be empty");
  const days = wholeNumber("--since-days", values["since-days"], 1);
  const start = values.since === undefined ? Date.now() - days * MS_PER_DAY : Date.parse(values.since);
  if (Number.isNaN(start)) throw new Error(`Invalid ISO timestamp for --since: ${values.since}`);
  const basePath = trimSlashes(values["base-path"]);
  return {
    domain,
    hosts: values["no-www"] ? [domain] : [domain, `www.${domain}`],
    basePath: basePath && encodeURI(`/${basePath}`),
    token: values.token.trim(),
    dataDir,
    since: values.all ? undefined : new Date(start).toISOString(),
    perPage: wholeNumber("--per-page", values["per-page"], 1, 1000),
    maxPages: wholeNumber("--max-pages", values["max-pages"], 1, 100),
    strict: values.strict,
  };
}

/** Does the work of the command, and returns its exit code. */
async function fetchWebmentions(options: Options): Promise<number> {
  if (!options.domain || !options.token) {
    const names = "WEBMENTIONS_DOMAIN and WEBMENTIONS_TOKEN (or --domain and --token)";
    console.warn(`${names} are required. Skipping webmention fetch.`);
    return options.strict ? 1 : 0;
  }
  try {
    await fetchAndSave(options);
    return 0;
  } catch (error) {
    console.error(`Webmention fetch failed: ${withoutToken(messageOf(error), options.token)}`);
    return 1;
  }
}

async function fetchAndSave(options: Options): Promise<void> {
  const { domain, since } = options;
  console.log(`Fetching webmentions for ${domain} (${since ? `since ${since}` : "full history"})...`);
  const { mentions, pages, isCut } = await readFeed(options);
  if (isCut) {
    const amount = `${pages} page(s), ${mentions.length} item(s)`;
    console.warn(`Warning: webmention fetch hit pagination/mention limit (${amount}); results may be truncated.`);
  }
  if (!mentions.length) {
    console.log(`No webmentions returned across ${pages} page(s).`);
    return;
  }
  const result = saveMentions(mentions, options);
  console.log(`Processed ${mentions.length} webmention(s) across ${pages} page(s): ${result}.`);
}

/** The mentions on all pages of the feed. `isCut` tells that the service can have more of them. */
async function readFeed(options: Options): Promise<{ mentions: unknown[]; pages: number; isCut: boolean }> {
  let mentions: unknown[] = [];
  let pages = 0;
  let isFull: boolean;
  do {
    const found = await readFeedPage(options, pages);
    mentions = mentions.concat(found);
    pages += 1;
    isFull = found.length >= options.perPage;
  } while (isFull && pages < options.maxPages && mentions.length <= MAX_MENTIONS);
  return { mentions: mentions.slice(0, MAX_MENTIONS), pages, isCut: isFull || mentions.length > MAX_MENTIONS };
}

async function readFeedPage({ domain, token, perPage, since }: Options, page: number): Promise<unknown[]> {
  const query = new URLSearchParams({ domain, token, "per-page": String(perPage), page: String(page) });
  if (since) query.set("since", since);
  const response = await fetch(`${SERVICE}?${query}`, {
    headers: { Accept: "application/jf2+json, application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const { text, complete } = await readText(response, MAX_BYTES);
  if (!response.ok) throw new Error(`webmention.io returned HTTP ${response.status}`);
  if (!complete) throw new Error("webmention.io response exceeded size limit");
  return mentionsIn(text);
}

function mentionsIn(json: string): unknown[] {
  let feed: unknown;
  try {
    feed = JSON.parse(json);
  } catch {
    throw new Error("Invalid webmention.io response: malformed JSON.");
  }
  if (isRecord(feed) && Array.isArray(feed.children)) return feed.children;
  throw new Error("Invalid webmention.io response: missing 'children' array.");
}

/** Adds each mention to the file of its page, and tells what that did. */
function saveMentions(mentions: unknown[], options: Options): string {
  const bySlug = new Map<string, unknown[]>();
  let skipped = 0;
  for (const mention of mentions) {
    const slug = slugOf(mention, options);
    const others = slug && bySlug.get(slug);
    if (others) others.push(mention);
    else if (slug) bySlug.set(slug, [mention]);
    else skipped += 1;
  }
  if (bySlug.size) mkdirSync(options.dataDir, { recursive: true });
  let updated = 0;
  for (const [slug, received] of bySlug) {
    if (addToFile(join(options.dataDir, `${slug}.json`), received)) updated += 1;
  }
  return `${updated} updated, ${bySlug.size - updated} unchanged, ${skipped} skipped`;
}

/** Adds mentions to a file, and tells whether its text changed. */
function addToFile(path: string, mentions: unknown[]): boolean {
  const before = existsSync(path) ? readFileSync(path, "utf8") : "[]\n";
  const after = `${JSON.stringify(mergeMentions(JSON.parse(before), mentions), null, 2)}\n`;
  if (after === before) return false;
  replaceFile(path, after);
  return true;
}

/** A message can have the address of a request in it, and with it the token. */
function withoutToken(message: string, token: string): string {
  const inAddress = String(new URLSearchParams({ token })).slice("token=".length);
  const forms = [inAddress, encodeURIComponent(token), token];
  return forms.reduce((text, form) => text.replaceAll(form, "[REDACTED]"), message);
}

export function run(argv = process.argv.slice(2), env = process.env): Promise<number> {
  return runCommand(USAGE, () => readOptions(argv, env), fetchWebmentions);
}

if (isCommand(import.meta.url)) process.exitCode = await run();
