// Addresses that come from data attributes, a search index or a hosted service.
// Every helper returns one that is safe to fetch or link to, or nothing.

const CONTROL_OR_BACKSLASH = /[\x00-\x1f\x7f\\]/;
const SITE_ID = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

function parse(value: unknown, base?: string): URL | null {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.startsWith("//") || CONTROL_OR_BACKSLASH.test(raw)) return null;
  try {
    const url = new URL(raw, base);
    return /^https?:$/.test(url.protocol) && url.hostname && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** The address of any website, or "". A relative one needs a base. */
export function webUrl(value: unknown, base?: string): string {
  return parse(value, base)?.href ?? "";
}

/** The origin of a service that is reached over HTTPS, or "". */
export function httpsOrigin(value: unknown): string {
  const url = parse(value);
  return url?.protocol === "https:" ? url.origin : "";
}

/** The full address when it is on this site, otherwise "". */
export function sameOriginUrl(value: unknown): string {
  const url = parse(value, location.origin);
  return url?.origin === location.origin ? url.href : "";
}

/** The same, for an address that nothing works without. */
export function requireSameOriginUrl(value: unknown): string {
  const url = sameOriginUrl(value);
  if (!url) throw new Error(`Not an address on this site: ${String(value)}`);
  return url;
}

/** The address of the search page with a query filled in, or "" when the page is not on this site. */
export function searchPageUrl(page: unknown, query: string): string {
  const address = sameOriginUrl(page);
  if (!address || !query) return address;
  const url = new URL(address);
  url.searchParams.set("q", query);
  return url.href;
}

/** A script or stylesheet on this site, or on another host over HTTPS. */
export function assetUrl(value: unknown): URL | null {
  const url = parse(value, location.origin);
  return url && (url.origin === location.origin || url.protocol === "https:") ? url : null;
}

/** This origin, and the one the site is published at, which differs on a preview or a mirror. */
export function trustedOrigins(siteOrigin: unknown): ReadonlySet<string> {
  const site = parse(siteOrigin);
  return new Set(site ? [location.origin, site.origin] : [location.origin]);
}

/** A link from a hosted service, moved to this origin. Null when it points anywhere else. */
export function localizedUrl(value: unknown, origins: ReadonlySet<string>): URL | null {
  const url = parse(value, location.href);
  if (!url || !origins.has(url.origin)) return null;
  // Set part by part: resolved as one string, a path of "//host/x" would name a host.
  const local = new URL(location.origin);
  local.pathname = url.pathname;
  local.search = url.search;
  local.hash = url.hash;
  return local;
}

/** The search endpoint of a Babbler host. Null when the host or the site ID is not usable. */
export function hostedSearchUrl(host: unknown, siteId: unknown): URL | null {
  const url = parse(host);
  const id = typeof siteId === "string" ? siteId.trim() : "";
  if (url?.protocol !== "https:" || !SITE_ID.test(id)) return null;
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/api/sites/${encodeURIComponent(id)}/search`;
  url.search = "";
  url.hash = "";
  return url;
}
