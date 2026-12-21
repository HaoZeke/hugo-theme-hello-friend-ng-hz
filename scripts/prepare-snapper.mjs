#!/usr/bin/env node
// Pre-compute Snapper sentence-break offsets on built HTML pages so readers
// get instant semantic line breaks without downloading the Snapper WASM bundle.
//
// Usage:
//   node themes/hello-friend-ng-hz/scripts/prepare-snapper.mjs [publicDir] [--wasm dir]
//
// Requires `parse5` (devDependency) and Snapper's wasm-pack artifacts
// (`snapper_fmt.js` and `snapper_fmt_bg.wasm`) inside `[publicDir]/snapper-wasm`
// (or the directory given via `--wasm`).
import { lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const skipTags = new Set(["header", "footer", "nav", "pre", "table", "figure", "script", "style"]);
const skipClasses = new Set([
  "no-sembr", "post-code", "byline", "packages-catalog", "search-container", "webmentions-container",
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

const reader = loadReader();

export async function annotate(source, format, parseFn) {
  const parse = parseFn || await loadParse5();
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
      if (!reader.maySplit(text)) return;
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

function parseCli(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    strict: true,
    allowPositionals: true,
    options: {
      wasm: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log("Usage: prepare-snapper.mjs [publicDir] [--wasm <dir>]");
    process.exit(0);
  }
  if (positionals.length > 1) {
    throw new Error("Expected at most one positional argument: [publicDir]");
  }
  const pub = resolve(positionals[0] || "public");
  return { directory: pub, wasmDir: resolve(values.wasm || join(pub, "snapper-wasm")) };
}

export async function prepare(directory, wasmDir) {
  const parse = await loadParse5();
  const jsPath = join(wasmDir, "snapper_fmt.js");
  const wasmPath = join(wasmDir, "snapper_fmt_bg.wasm");
  if (!isRegularFile(jsPath) || !isRegularFile(wasmPath)) {
    throw new Error(
      `Snapper WASM bundle not found as regular files in ${wasmDir}. Place snapper_fmt.js and snapper_fmt_bg.wasm in static/snapper-wasm/ or pass --wasm <dir>.`
    );
  }
  const rootReal = realpathSync(directory);
  const api = await import(pathToFileURL(jsPath));
  await api.default({ module_or_path: readFileSync(wasmPath) });
  const config = new api.WasmConfig();
  config.set_format(api.WasmFormat.Plaintext);
  const format = text => api.formatText(text, config);
  let files = 0;
  let total = 0;
  try {
    for (const entry of readdirSync(rootReal, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith(".html")) continue;
      const candidate = join(entry.parentPath || entry.path || rootReal, entry.name);
      const real = realpathSync(candidate);
      const rel = relative(rootReal, real);
      if (rel.startsWith("..") || rel.startsWith("/")) continue;
      const source = readFileSync(real, "utf8");
      if (!READING_HINT_RE.test(source)) continue;
      const { html, count } = await annotate(source, format, parse);
      if (count) {
        writeFileSync(real, html);
        files++;
        total += count;
      }
    }
  } finally {
    config.free();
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
  const { directory, wasmDir } = parseCli(process.argv.slice(2));
  await prepare(directory, wasmDir);
}
