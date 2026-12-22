#!/usr/bin/env node
// Pre-compute Snapper sentence-break offsets on built HTML pages so readers
// get instant semantic line breaks without downloading the Snapper WASM bundle.
//
// Usage:
//   node themes/hello-friend-ng-hz/scripts/prepare-snapper.mjs [publicDir] [--wasm dir]
//     [--lang code] [--clause-breaks] [--lowercase-starts] [--max-width n]
//     [--extra-abbr abbr]...
//
// Requires `parse5` (devDependency) and Snapper's wasm-pack artifacts
// (`snapper_fmt.js` and `snapper_fmt_bg.wasm`) inside `[publicDir]/snapper-wasm`
// (or the directory given via `--wasm`).
import { randomBytes } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
export const skipTags = new Set([
  "header", "footer", "nav", "pre", "table", "figure", "script", "style",
  "dialog", "template", "noscript",
]);
export const skipClasses = new Set([
  "no-sembr", "post-code", "byline", "packages-catalog", "search-container", "webmentions-container",
  "footnote-popover", "littlefoot-footnote", "littlefoot__popover",
  "meerkat-rollup", "meerkat-contributions", "meerkat-filter-empty", "ook-shelf",
  "collections-controls", "collections-empty", "command-palette",
  "post-freshness", "cite-this-page",
  "ttech-comments", "babbler-comments", "babbler-exports", "site-services",
  "syndication", "article-terms", "series-summary", "series-index", "series-position",
  "archive-filter",
]);
const READING_HINT_RE = /<article\b|class=["'][^"']*\b(?:post-content|content|yue)\b/i;

function loadReader() {
  const sembrPath = join(here, "..", "assets", "js", "sembr.js");
  const source = readFileSync(sembrPath, "utf8");
  const mod = { exports: {} };
  const ctx = Object.assign(Object.create(null), { module: mod, exports: mod.exports });
  vm.runInNewContext(source, ctx, { filename: sembrPath });
  return mod.exports;
}

async function loadParse5() {
  try {
    return (await import("parse5")).parse;
  } catch {
    try {
      const req = createRequire(join(process.cwd(), "package.json"));
      const resolved = req.resolve("parse5");
      return (await import(pathToFileURL(resolved).href)).parse;
    } catch {
      throw new Error("Missing `parse5` dependency. Install it in your site project (`npm i -D parse5`).");
    }
  }
}

export const reader = loadReader();

function writeFileAtomicSync(targetPath, content) {
  const dir = dirname(targetPath);
  const base = basename(targetPath);
  const mode = lstatSync(targetPath).mode & 0o777;
  const tmpPath = join(dir, `.${base}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
  try {
    writeFileSync(tmpPath, content, { encoding: "utf8", flag: "wx", mode });
    renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup errors if the temp file was never created.
    }
    throw err;
  }
}

export async function annotate(source, format, parseFn, options = {}) {
  const parse = parseFn || await loadParse5();
  const clauseBreaks = options.clauseBreaks === true;
  const doc = parse(source, { sourceCodeLocationInfo: true });
  const insertions = [];
  function visit(node, reading) {
    if (!node.childNodes || skipTags.has(node.tagName)) return;
    const attr = name => node.attrs?.find(item => item.name === name)?.value;
    const classes = (attr("class") || "").split(/\s+/);
    if (classes.some(name => skipClasses.has(name)) || attr("id") === "search-results") return;
    reading ||= node.tagName === "article" || classes.some(name => ["post-content", "content", "yue"].includes(name));
    if (reading && node.tagName === "p") {
      const tag = node.sourceCodeLocation?.startTag;
      if (!tag || attr("data-snapper-cuts") !== undefined) return;
      if (source.slice(tag.startOffset, tag.startOffset + 2).toLowerCase() !== "<p") return;
      const { text } = reader.collect(node);
      if (!text.trim()) return;
      if (options.maxWidth === undefined && !reader.maySplit(text, clauseBreaks)) return;
      const offsets = reader.sentenceBreaks(text, format);
      const value = [text.length, ...offsets].join(",");
      if (!reader.preparedBreaks(text, value)) throw new Error("Invalid sentence boundary");
      insertions.push([tag.startOffset + 2, ' data-snapper-cuts="' + value + '"']);
      return;
    }
    for (const child of node.childNodes) visit(child, reading);
  }
  visit(doc, false);
  const chunks = [];
  let last = 0;
  for (const [at, value] of insertions.sort(([a], [b]) => a - b)) {
    chunks.push(source.slice(last, at), value);
    last = at;
  }
  chunks.push(source.slice(last));
  return { html: chunks.join(""), count: insertions.length };
}

function isRegularFile(path) {
  try {
    const stat = lstatSync(path);
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

export function parseCli(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    strict: true,
    allowPositionals: true,
    options: {
      wasm: { type: "string" },
      lang: { type: "string" },
      "clause-breaks": { type: "boolean" },
      "no-clause-breaks": { type: "boolean" },
      "lowercase-starts": { type: "boolean" },
      "no-lowercase-starts": { type: "boolean" },
      "max-width": { type: "string" },
      "extra-abbr": { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(
      "Usage: prepare-snapper.mjs [publicDir] [--wasm <dir>] [--lang <code>] [--[no-]clause-breaks] [--[no-]lowercase-starts] [--max-width <n>] [--extra-abbr <abbr>...]"
    );
    process.exit(0);
  }
  if (values["clause-breaks"] && values["no-clause-breaks"]) {
    throw new Error("Cannot combine --clause-breaks and --no-clause-breaks");
  }
  if (values["lowercase-starts"] && values["no-lowercase-starts"]) {
    throw new Error("Cannot combine --lowercase-starts and --no-lowercase-starts");
  }
  if (positionals.length > 1) {
    throw new Error("Expected at most one positional argument: [publicDir]");
  }
  let maxWidth;
  if (values["max-width"] !== undefined) {
    const raw = values["max-width"].trim();
    if (!/^\d+$/.test(raw)) {
      throw new Error(`Invalid --max-width value: ${values["max-width"]}`);
    }
    maxWidth = Number.parseInt(raw, 10);
  }
  const extraAbbr = [];
  if (Array.isArray(values["extra-abbr"])) {
    for (const raw of values["extra-abbr"]) {
      for (const piece of raw.split(",")) {
        const trimmed = piece.trim();
        if (trimmed) extraAbbr.push(trimmed);
      }
    }
  }
  const pub = resolve(positionals[0] || "public");
  return {
    directory: pub,
    wasmDir: resolve(values.wasm || join(pub, "snapper-wasm")),
    options: {
      lang: values.lang ? values.lang.trim() : undefined,
      clauseBreaks: values["clause-breaks"] ? true : values["no-clause-breaks"] ? false : undefined,
      lowercaseStarts: values["lowercase-starts"] ? true : values["no-lowercase-starts"] ? false : undefined,
      maxWidth,
      extraAbbr,
    },
  };
}

export async function prepare(directory, wasmDir, options = {}) {
  const jsPath = join(wasmDir, "snapper_fmt.js");
  const wasmPath = join(wasmDir, "snapper_fmt_bg.wasm");
  if (!isRegularFile(jsPath) || !isRegularFile(wasmPath)) {
    throw new Error(
      `Snapper WASM bundle not found as regular files in ${wasmDir}. Place snapper_fmt.js and snapper_fmt_bg.wasm in static/snapper-wasm/ or pass --wasm <dir>.`
    );
  }
  const parse = await loadParse5();
  const rootReal = realpathSync(directory);
  const api = await import(pathToFileURL(jsPath));
  await api.default({ module_or_path: readFileSync(wasmPath) });
  const config = new api.WasmConfig();
  let files = 0;
  let total = 0;
  try {
    config.set_format(api.WasmFormat.Plaintext);
    if (options.lang && typeof config.set_lang === "function") {
      config.set_lang(options.lang);
    }
    if (options.clauseBreaks === true && typeof config.set_clause_breaks !== "function") {
      throw new Error(
        "Snapper WASM bundle does not support --clause-breaks (missing WasmConfig.set_clause_breaks)"
      );
    }
    if (typeof options.clauseBreaks === "boolean" && typeof config.set_clause_breaks === "function") {
      config.set_clause_breaks(options.clauseBreaks);
    }
    if (options.lowercaseStarts === true && typeof config.set_lowercase_starts !== "function") {
      throw new Error(
        "Snapper WASM bundle does not support --lowercase-starts (missing WasmConfig.set_lowercase_starts)"
      );
    }
    if (typeof options.lowercaseStarts === "boolean" && typeof config.set_lowercase_starts === "function") {
      config.set_lowercase_starts(options.lowercaseStarts);
    }
    if (
      typeof options.maxWidth === "number" &&
      Number.isInteger(options.maxWidth) &&
      options.maxWidth >= 0 &&
      typeof config.set_max_width === "function"
    ) {
      config.set_max_width(options.maxWidth);
    }
    if (Array.isArray(options.extraAbbr) && typeof config.add_abbreviation === "function") {
      for (const abbr of options.extraAbbr) {
        const trimmed = String(abbr).trim();
        if (trimmed) config.add_abbreviation(trimmed);
      }
    }
    const format = text => api.formatText(text, config);
    for (const entry of readdirSync(rootReal, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith(".html")) continue;
      const candidate = join(entry.parentPath || entry.path || rootReal, entry.name);
      const real = realpathSync(candidate);
      const rel = relative(rootReal, real);
      if (rel === ".." || rel.startsWith("../") || rel.startsWith(".." + sep) || isAbsolute(rel)) continue;
      const source = readFileSync(real, "utf8");
      if (!READING_HINT_RE.test(source)) continue;
      const { html, count } = await annotate(source, format, parse, options);
      if (count) {
        writeFileAtomicSync(real, html);
        files++;
        total += count;
      }
    }
  } finally {
    if (typeof config.free === "function") config.free();
  }
  console.log(`Snapper prepared ${total} paragraphs across ${files} pages`);
  return { files, total };
}

function isDirectInvocation() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
  }
}

if (isDirectInvocation()) {
  const { directory, wasmDir, options } = parseCli(process.argv.slice(2));
  await prepare(directory, wasmDir, options);
}
