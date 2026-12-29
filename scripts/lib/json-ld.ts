// What a page says about its content in JSON-LD, which search engines read.

import { isRecord, records } from "../../assets/js/lib/json.ts";
import { type Element, attribute, textOf, withTag } from "./elements.ts";

const ISO_DURATION = /^PT\d+M$/;
const HTTP_URL = /^https?:\/\/[^/\s]+/;

/** The blog posts that a page describes. `onInvalid` is called for each script that is no JSON. */
export function blogPostings(elements: Element[], onInvalid: () => void): Record<string, unknown>[] {
  return jsonLdNodes(elements, onInvalid).filter((thing) => hasType(thing, "BlogPosting"));
}

/** Validates every JSON-LD script on a page: syntax, BreadcrumbList order, BlogPosting, series and collection nodes. */
export function checkJsonLd(elements: Element[], report: (reason: string) => void): void {
  const nodes = jsonLdNodes(elements, () => report("invalid JSON-LD"));
  for (const node of nodes) {
    if (hasType(node, "BreadcrumbList")) checkBreadcrumb(node, report);
    if (hasType(node, "BlogPosting")) checkBlogPosting(node, report);
    if (hasType(node, "CreativeWorkSeries")) checkSeries(node, report);
    if (hasType(node, "CollectionPage")) checkUrl(node, "CollectionPage", report);
    if (hasType(node, "ProfilePage")) checkProfilePage(node, report);
  }
}

function jsonLdNodes(elements: Element[], onInvalid: () => void): Record<string, unknown>[] {
  return withTag(elements, "script")
    .filter((script) => attribute(script, "type") === "application/ld+json")
    .flatMap((script) => {
      try {
        return thingsIn(JSON.parse(textOf(script)));
      } catch {
        onInvalid();
        return [];
      }
    });
}

function hasType(thing: Record<string, unknown>, wanted: string): boolean {
  return [thing["@type"]].flat().includes(wanted);
}

function checkBreadcrumb(node: Record<string, unknown>, report: (reason: string) => void): void {
  const items = Array.isArray(node.itemListElement) ? records(node.itemListElement) : [];
  if (!items.length || items.length !== (Array.isArray(node.itemListElement) ? node.itemListElement.length : -1)) {
    report("invalid JSON-LD BreadcrumbList");
    return;
  }
  for (let index = 0; index < items.length; index += 1) {
    const entry = items[index];
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    const item = typeof entry?.item === "string" ? entry.item.trim() : "";
    if (entry?.position !== index + 1 || !name || !HTTP_URL.test(item)) {
      report("invalid JSON-LD BreadcrumbList");
      return;
    }
  }
}

function checkBlogPosting(node: Record<string, unknown>, report: (reason: string) => void): void {
  if (node.timeRequired !== undefined && (typeof node.timeRequired !== "string" || !ISO_DURATION.test(node.timeRequired))) {
    report("invalid JSON-LD BlogPosting timeRequired");
  }
  if (node.position !== undefined && (!Number.isInteger(node.position) || (node.position as number) < 1)) {
    report("invalid JSON-LD BlogPosting position");
  }
  if (node.citation !== undefined) {
    const items = Array.isArray(node.citation) ? node.citation : [node.citation];
    const ok = items.every(
      (entry) =>
        (typeof entry === "string" && entry.trim().length > 0) ||
        (isRecord(entry) && typeof entry.url === "string" && HTTP_URL.test(entry.url)),
    );
    if (!items.length || !ok) report("invalid JSON-LD BlogPosting citation");
  }
}

function checkSeries(node: Record<string, unknown>, report: (reason: string) => void): void {
  const name = typeof node.name === "string" ? node.name.trim() : "";
  const url = typeof node.url === "string" ? node.url.trim() : "";
  if (!name || !HTTP_URL.test(url)) report("invalid JSON-LD CreativeWorkSeries");
}

function checkUrl(node: Record<string, unknown>, kind: string, report: (reason: string) => void): void {
  const url = typeof node.url === "string" ? node.url.trim() : "";
  if (!HTTP_URL.test(url)) report(`invalid JSON-LD ${kind}`);
}

function checkProfilePage(node: Record<string, unknown>, report: (reason: string) => void): void {
  checkUrl(node, "ProfilePage", report);
  if (!isRecord(node.mainEntity) || typeof node.mainEntity["@id"] !== "string" || !node.mainEntity["@id"].trim()) {
    report("invalid JSON-LD ProfilePage");
  }
}

/** What JSON-LD describes: one thing, a list of them, or those in its graph. */
function thingsIn(schema: unknown): Record<string, unknown>[] {
  const graph = isRecord(schema) ? schema["@graph"] : undefined;
  return records(Array.isArray(graph) ? graph : [schema].flat());
}
