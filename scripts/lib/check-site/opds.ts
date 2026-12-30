// OPDS 2.0 catalogs (/read/opds.json): https://drafts.opds.io/opds-2.0
// Validates catalog metadata, self/navigation links, publication metadata, Readium accessibility
// metadata (a11y.schema.json), EPUB 3 acquisition links, cover image links, and _headers rules.

import { isRecord, text } from "../../../assets/js/lib/json.ts";
import { linkedPath } from "./addresses.ts";
import { type Rule, headerAt } from "./headers.ts";
import { checkLinks } from "./links.ts";
import { fieldsOf, readListing } from "./listing.ts";
import type { Site } from "./site.ts";
import type { Language } from "./sitemap.ts";

const RFC_3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const OPDS_TYPE = /^application\/opds\+json(?:\s*;|$)/i;
const EPUB_TYPE = /^application\/epub\+zip(?:\s*;|$)/i;
const IMAGE_TYPE = /^image\/[a-z0-9.+-]+(?:\s*;|$)/i;
const ACQUISITION_RELS = new Set([
  "http://opds-spec.org/acquisition",
  "http://opds-spec.org/acquisition/open-access",
]);

/** The OPDS 2.0 catalogs of a language, in the places where a site can have them. */
export function opdsFilesOf({ prefix }: Language, { files }: Site): string[] {
  const places = ["read/opds.json", "opds.json"];
  return places.map((place) => `${prefix}/${place}`).filter((path) => files.exists(path));
}

export function checkOpds(path: string, rules: Rule[], site: Site): void {
  const file = readListing(path, "auto", site);
  if (file === undefined) return;
  const name = path.slice(1);
  const report = (reason: string): void => site.report(name, reason);
  if (!isPlainObject(file)) {
    report("OPDS catalog must be a JSON object");
    return;
  }

  const metadata = file.metadata;
  if (!isPlainObject(metadata)) {
    report("missing metadata object");
  } else {
    if (!nonEmptyString(metadata.title)) report("missing metadata.title");
    if (metadata.modified !== undefined && !isRfc3339(metadata.modified)) {
      report(`invalid metadata.modified ${String(metadata.modified)}`);
    }
    if (metadata.language !== undefined && !isLanguageValue(metadata.language)) {
      report("invalid metadata.language");
    }
  }

  const linked: string[] = [];
  if (!Array.isArray(file.links) || !file.links.length) {
    report("missing links array");
  } else {
    let hasValidSelf = false;
    for (const [index, entry] of file.links.entries()) {
      if (!isPlainObject(entry) || !nonEmptyString(entry.href)) {
        report(`links[${index}] needs a non-empty href`);
        continue;
      }
      const href = entry.href.trim();
      linked.push(href);
      if (hasRel(entry.rel, "self")) {
        const target = linkedPath(href, path, site);
        if (target === path && OPDS_TYPE.test(text(entry.type))) {
          hasValidSelf = true;
        } else if (target !== path) {
          report(`wrong self link ${href}`);
        } else {
          report(`self link needs type application/opds+json, got ${text(entry.type) || "none"}`);
        }
      }
    }
    if (!hasValidSelf && !file.links.some((entry) => isPlainObject(entry) && hasRel(entry.rel, "self"))) {
      report("missing self link");
    }
  }

  if (!Array.isArray(file.publications)) {
    report("expected publications array");
  } else {
    if (isPlainObject(metadata) && metadata.numberOfItems !== undefined) {
      if (
        typeof metadata.numberOfItems !== "number" ||
        !Number.isInteger(metadata.numberOfItems) ||
        metadata.numberOfItems !== file.publications.length
      ) {
        report(`metadata.numberOfItems (${String(metadata.numberOfItems)}) does not match publications (${file.publications.length})`);
      }
    }
    for (const [index, pub] of file.publications.entries()) {
      checkPublication(pub, `publications[${index}]`, linked, report);
    }
  }

  checkLinks(linked, path, site, name);

  if (rules.length) {
    const contentType = headerAt(`${site.basePath}${name}`, "content-type", rules);
    if (contentType && !OPDS_TYPE.test(contentType)) {
      site.report(
        "_headers",
        `${site.basePath}${name} needs Content-Type: application/opds+json, got ${contentType}`,
      );
    }
  }
}

function checkPublication(
  entry: unknown,
  label: string,
  linked: string[],
  report: (reason: string) => void,
): void {
  if (!isPlainObject(entry)) {
    report(`${label} must be an object`);
    return;
  }
  const meta = entry.metadata;
  if (!isPlainObject(meta)) {
    report(`${label} missing metadata object`);
  } else {
    if (!nonEmptyString(meta.title)) report(`${label} missing metadata.title`);
    if (meta["@type"] !== undefined && !nonEmptyString(meta["@type"])) {
      report(`${label} invalid metadata.@type`);
    }
    if (meta.identifier !== undefined && !nonEmptyString(meta.identifier)) {
      report(`${label} invalid metadata.identifier`);
    }
    if (meta.language !== undefined && !isLanguageValue(meta.language)) {
      report(`${label} invalid metadata.language`);
    }
    if (meta.published !== undefined && !isRfc3339(meta.published)) {
      report(`${label} invalid metadata.published ${String(meta.published)}`);
    }
    if (meta.modified !== undefined && !isRfc3339(meta.modified)) {
      report(`${label} invalid metadata.modified ${String(meta.modified)}`);
    }
    if (meta.author !== undefined && !isContributors(meta.author)) {
      report(`${label} invalid metadata.author`);
    }
    if (meta.accessibility !== undefined) {
      checkAccessibility(meta.accessibility, `${label}.metadata.accessibility`, report);
    }
  }

  if (!Array.isArray(entry.links) || !entry.links.length) {
    report(`${label} missing links array`);
  } else {
    let hasEpubAcquisition = false;
    for (const [index, link] of entry.links.entries()) {
      if (!isPlainObject(link) || !nonEmptyString(link.href)) {
        report(`${label}.links[${index}] needs a non-empty href`);
        continue;
      }
      linked.push(link.href.trim());
      if (hasAnyRel(link.rel, ACQUISITION_RELS) && EPUB_TYPE.test(text(link.type))) {
        hasEpubAcquisition = true;
      }
    }
    if (!hasEpubAcquisition) {
      report(`${label} missing EPUB open-access acquisition link`);
    }
  }

  if (entry.images !== undefined) {
    if (!Array.isArray(entry.images) || !entry.images.length) {
      report(`${label}.images must be a non-empty array when present`);
    } else {
      for (const [index, image] of entry.images.entries()) {
        if (!isPlainObject(image) || !nonEmptyString(image.href)) {
          report(`${label}.images[${index}] needs a non-empty href`);
          continue;
        }
        linked.push(image.href.trim());
        if (!IMAGE_TYPE.test(text(image.type))) {
          report(`${label}.images[${index}] needs an image/* media type`);
        }
        for (const dim of ["width", "height"] as const) {
          const val = image[dim];
          if (val !== undefined && (typeof val !== "number" || !Number.isInteger(val) || val <= 0)) {
            report(`${label}.images[${index}] has invalid ${dim}`);
          }
        }
      }
    }
  }
}

function checkAccessibility(value: unknown, label: string, report: (reason: string) => void): void {
  if (!isPlainObject(value)) {
    report(`${label} must be an object`);
    return;
  }
  const fields = fieldsOf(value);
  for (const key of ["accessMode", "feature", "hazard"] as const) {
    if (fields[key] !== undefined && !isNonEmptyStringArray(fields[key])) {
      report(`${label}.${key} must be a non-empty array of strings`);
    }
  }
  if (fields.accessModeSufficient !== undefined) {
    const sufficient = fields.accessModeSufficient;
    if (!Array.isArray(sufficient) || !sufficient.length || !sufficient.every(isNonEmptyStringArray)) {
      report(`${label}.accessModeSufficient must be a non-empty array of string arrays`);
    }
  }
  if (fields.summary !== undefined && !nonEmptyString(fields.summary)) {
    report(`${label}.summary must be a non-empty string`);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonEmptyStringArray(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && value.every(nonEmptyString);
}

function isLanguageValue(value: unknown): boolean {
  return nonEmptyString(value) || isNonEmptyStringArray(value);
}

function isContributors(value: unknown): boolean {
  const isOne = (item: unknown): boolean =>
    nonEmptyString(item) || (isPlainObject(item) && nonEmptyString(item.name));
  return isOne(value) || (Array.isArray(value) && value.length > 0 && value.every(isOne));
}

function isRfc3339(value: unknown): boolean {
  return typeof value === "string" && RFC_3339.test(value) && !Number.isNaN(Date.parse(value));
}

function relList(rel: unknown): string[] {
  if (typeof rel === "string") return [rel];
  if (Array.isArray(rel)) return rel.filter((item): item is string => typeof item === "string");
  return [];
}

function hasRel(rel: unknown, target: string): boolean {
  return relList(rel).includes(target);
}

function hasAnyRel(rel: unknown, targets: ReadonlySet<string>): boolean {
  return relList(rel).some((item) => targets.has(item));
}
