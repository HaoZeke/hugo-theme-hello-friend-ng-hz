// Texts that scripts write to the page, read from the JSON block that Hugo fills from i18n/*.toml.
// Without that block (for example in a unit test) every call returns its fallback.

import { byId } from "./dom.ts";
import { isRecord } from "./json.ts";

export interface PluralText {
  one: string;
  other: string;
}

type Entry = string | PluralText;
type Catalog = Readonly<Record<string, Entry>>;

const catalogs = new WeakMap<Element, Catalog>();
const pluralRules = new Map<string, Intl.PluralRules>();

/** The language of the page, as Hugo wrote it on <html>. */
export function pageLanguage(): string {
  return (typeof document !== "undefined" && document.documentElement?.lang) || "en";
}

function readCatalog(): Catalog | undefined {
  if (typeof document === "undefined") return undefined;
  const element = byId("site-i18n");
  if (!element) return undefined;
  const cached = catalogs.get(element);
  if (cached) return cached;
  let catalog: Record<string, Entry> = {};
  try {
    const parsed: unknown = JSON.parse(element.textContent ?? "");
    if (isRecord(parsed)) {
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === "string") {
          catalog[key] = value;
        } else if (isRecord(value) && typeof value.one === "string" && typeof value.other === "string") {
          catalog[key] = { one: value.one, other: value.other };
        }
      }
    }
  } catch {
    catalog = {};
  }
  catalogs.set(element, catalog);
  return catalog;
}

function format(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

function pluralCategory(count: number, language: string): Intl.LDMLPluralRule {
  let rules = pluralRules.get(language);
  if (!rules) {
    try {
      rules = new Intl.PluralRules(language);
    } catch {
      rules = new Intl.PluralRules("en");
    }
    pluralRules.set(language, rules);
  }
  return rules.select(count);
}

/** Looks up one translated text by key, substituting `{name}` placeholders. */
export function t(key: string, fallback: string, vars?: Record<string, string | number>): string {
  const entry = readCatalog()?.[key];
  const template = typeof entry === "string" ? entry : typeof entry === "object" ? entry.other : fallback;
  return format(template, vars);
}

/** Looks up a singular/plural text for `count`, substituting `{count}` and any extra placeholders. */
export function tn(
  key: string,
  count: number,
  fallback: PluralText,
  vars?: Record<string, string | number>,
): string {
  const entry = readCatalog()?.[key];
  const forms: PluralText =
    typeof entry === "object" ? entry : typeof entry === "string" ? { one: entry, other: entry } : fallback;
  const category = pluralCategory(count, pageLanguage());
  // Languages such as French and Hindi place 0 in the "one" category. When the singular form hardcodes
  // "1" (without `{count}`), fall back to `other` for 0 so "0 matches" does not read "1 match".
  const useOne = category === "one" && (count === 1 || forms.one.includes("{count}"));
  const template = useOne ? forms.one : forms.other;
  return format(template, { count, ...vars });
}
