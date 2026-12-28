// Validates external Speculation Rules JSON documents (/speculation-rules.json) and any
// Speculation-Rules HTTP response headers declared in _headers.

import { isRecord, text } from "../../../assets/js/lib/json.ts";
import { type Rule, headerAt } from "./headers.ts";
import { readListing } from "./listing.ts";
import type { Site } from "./site.ts";

const EAGERNESS = new Set(["immediate", "eager", "moderate", "conservative"]);
const TOP_KEYS = new Set(["prefetch", "prerender", "tag"]);
const RULE_KEYS = new Set([
  "source",
  "urls",
  "where",
  "eagerness",
  "requires",
  "referrer_policy",
  "expects_no_vary_search",
  "tag",
]);
const PREDICATE_KEYS = new Set(["and", "or", "not", "href_matches", "selector_matches"]);

/** Checks /speculation-rules.json when present and any Speculation-Rules header in _headers. */
export function checkSpeculationRules(rules: Rule[], site: Site): void {
  const paths = new Set<string>();
  const defaultPath = "/speculation-rules.json";
  if (site.files.exists(defaultPath)) paths.add(defaultPath);

  const headerValue = headerAt(site.basePath, "speculation-rules", rules).trim();
  if (headerValue) {
    const items = headerValue.split(",").map((part) => part.trim()).filter(Boolean);
    for (const item of items) {
      const match = /^"([^"]+)"(?:\s*;.*)?$/.exec(item);
      if (!match?.[1]) {
        site.report("_headers", `invalid Speculation-Rules structured header value ${item}`);
        continue;
      }
      const raw = match[1];
      const localPath = toSitePath(raw, site.basePath);
      if (!localPath) {
        site.report("_headers", `Speculation-Rules header must target a same-origin path, got ${raw}`);
        continue;
      }
      if (!site.files.exists(localPath)) {
        site.report("_headers", `Speculation-Rules header targets missing file ${raw}`);
        continue;
      }
      const contentType = headerAt(`${site.basePath}${localPath.slice(1)}`, "content-type", rules);
      if (!/^application\/speculationrules\+json(?:\s*;|$)/i.test(contentType)) {
        site.report(
          "_headers",
          `${raw} needs Content-Type: application/speculationrules+json, got ${contentType || "none"}`,
        );
      }
      paths.add(localPath);
    }
  }

  for (const path of paths) validateDocument(path, site);
}

function toSitePath(raw: string, basePath: string): string | undefined {
  if (!raw.startsWith("/") || raw.startsWith("//")) return undefined;
  const clean = raw.split(/[?#]/, 1)[0] ?? "";
  if (basePath !== "/" && clean.startsWith(basePath)) return `/${clean.slice(basePath.length)}`;
  return clean;
}

function validateDocument(path: string, site: Site): void {
  const file = readListing(path, "auto", site);
  if (file === undefined) return;
  const name = path.slice(1);
  if (!isRecord(file)) {
    site.report(name, "speculation rules document must be a JSON object");
    return;
  }
  for (const key of Object.keys(file)) {
    if (!TOP_KEYS.has(key)) site.report(name, `unexpected top-level key "${key}"`);
  }
  let ruleCount = 0;
  for (const action of ["prefetch", "prerender"] as const) {
    const list = file[action];
    if (list === undefined) continue;
    if (!Array.isArray(list)) {
      site.report(name, `${action} must be an array`);
      continue;
    }
    for (const [index, entry] of list.entries()) {
      ruleCount += 1;
      validateRule(entry, `${action}[${index}]`, name, site);
    }
  }
  if (ruleCount === 0) site.report(name, "must declare at least one prefetch or prerender rule");
}

function validateRule(entry: unknown, label: string, name: string, site: Site): void {
  if (!isRecord(entry)) {
    site.report(name, `${label} must be an object`);
    return;
  }
  for (const key of Object.keys(entry)) {
    if (!RULE_KEYS.has(key)) site.report(name, `${label} has unexpected key "${key}"`);
  }
  const source = entry.source === undefined ? (entry.urls !== undefined ? "list" : "document") : text(entry.source);
  if (source !== "document" && source !== "list") {
    site.report(name, `${label} has invalid source "${String(entry.source)}"`);
  }
  if (entry.eagerness !== undefined && !EAGERNESS.has(text(entry.eagerness))) {
    site.report(name, `${label} has invalid eagerness "${String(entry.eagerness)}"`);
  }
  if (source === "list") {
    if (!Array.isArray(entry.urls) || !entry.urls.length || !entry.urls.every((item) => typeof item === "string" && item.trim())) {
      site.report(name, `${label} with source "list" needs a non-empty urls array`);
    }
  } else {
    if (entry.urls !== undefined) site.report(name, `${label} with source "document" must not set urls`);
    if (entry.where !== undefined) validatePredicate(entry.where, `${label}.where`, name, site);
  }
}

function validatePredicate(node: unknown, label: string, name: string, site: Site): void {
  if (!isRecord(node)) {
    site.report(name, `${label} must be an object`);
    return;
  }
  const keys = Object.keys(node);
  if (keys.length !== 1) {
    site.report(name, `${label} must have exactly one predicate key`);
    return;
  }
  const [key = ""] = keys;
  if (!PREDICATE_KEYS.has(key)) {
    site.report(name, `${label} has unknown predicate "${key}"`);
    return;
  }
  const value = node[key];
  if (key === "and" || key === "or") {
    if (!Array.isArray(value) || !value.length) {
      site.report(name, `${label}.${key} must be a non-empty array`);
      return;
    }
    for (const [index, child] of value.entries()) validatePredicate(child, `${label}.${key}[${index}]`, name, site);
  } else if (key === "not") {
    validatePredicate(value, `${label}.not`, name, site);
  } else if (key === "href_matches" || key === "selector_matches") {
    const validPattern = (item: unknown): boolean =>
      typeof item === "string" ? item.trim().length > 0 : key === "href_matches" && isRecord(item);
    const items = Array.isArray(value) ? value : [value];
    if (!items.length || !items.every(validPattern)) {
      site.report(name, `${label}.${key} must be a non-empty pattern or array of patterns`);
    }
  }
}
