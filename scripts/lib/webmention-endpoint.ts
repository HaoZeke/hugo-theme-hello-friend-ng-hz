// The two requests of the Webmention protocol (https://www.w3.org/TR/webmention/): one that finds
// out where a page takes webmentions, and one that sends a webmention there.

import { isRecord } from "../../assets/js/lib/json.ts";
import { baseOf, tagsIn, webAddress } from "./html-tags.ts";
import { publicAddress } from "./public-address.ts";
import { type Network, fetchPublic } from "./public-fetch.ts";
import { readText } from "./response.ts";

const SENDER = { "User-Agent": "hello-friend-ng-hz-webmention-sender/1.0" };
const MAX_BYTES = 1024 * 1024;

/** Errors that will not be over by the next run. */
const FINAL_ERRORS = new Set<unknown>(["ENOTFOUND", "ERR_BLOCKED_URL", "ERR_INVALID_URL", "ERR_TOO_MANY_REDIRECTS"]);

/** The endpoint of a page, or nothing when it takes no webmentions. Throws when the page has to be asked again. */
export async function findEndpoint(target: string, network: Network): Promise<string | undefined> {
  const headers = { ...SENDER, Accept: "text/html, application/xhtml+xml;q=0.9, */*;q=0.1" };
  try {
    const endpoint = await fetchPublic(target, { headers }, network, endpointIn);
    if (endpoint) await publicAddress(endpoint, network.lookup);
    return endpoint;
  } catch (error) {
    if (isRecord(error) && FINAL_ERRORS.has(error.code)) return undefined;
    throw error;
  }
}

async function endpointIn(page: Response, pageUrl: string): Promise<string | undefined> {
  if (!page.ok) {
    const isFinal = page.status >= 400 && page.status < 500 && page.status !== 408 && page.status !== 429;
    if (isFinal) return undefined;
    throw new Error(`${pageUrl} answered with status ${page.status}`);
  }
  const endpoint = endpointInHeader(page.headers.get("link") ?? "", pageUrl);
  if (endpoint) return endpoint;
  if (!/html/i.test(page.headers.get("content-type") || "html")) return undefined;
  const { text } = await readText(page, MAX_BYTES);
  return endpointInHtml(text, pageUrl);
}

/** Tells an endpoint that the source links to the target. Throws when it does not take the webmention. */
export function sendMention(source: string, target: string, endpoint: string, network: Network): Promise<void> {
  const form = new URLSearchParams({ source, target });
  return fetchPublic(endpoint, { headers: SENDER, form }, network, (response, address) => {
    if (!response.ok) throw new Error(`${address} answered with status ${response.status}`);
  });
}

/** A parameter of a link in a header, such as `title="Home"` or `rel=webmention`. */
const PARAMETER = /^([^\s="]*)\s*(?:=\s*(?:"((?:\\.|[^"\\])*)"|([^\s"]*)))?$/;

/** The endpoint in a header such as `</feed>; rel="alternate", </webmention>; rel="webmention"`. */
export function endpointInHeader(header: string, pageUrl: string): string | undefined {
  for (const link of split(header, ",")) {
    const [address = "", ...parameters] = split(link, ";");
    const fields = parameters.map((parameter) => PARAMETER.exec(parameter));
    if (!/^<[^>]*>$/.test(address) || fields.includes(null)) continue;
    // Only the first `rel` of a link counts.
    const relations = fields.find((field) => field?.[1]?.toLowerCase() === "rel");
    if (!isWebmention(relations?.[2]?.replace(/\\(.)/g, "$1") ?? relations?.[3])) continue;
    const endpoint = webAddress(address.slice(1, -1), pageUrl);
    if (endpoint) return endpoint.href;
  }
  return undefined;
}

/** Splits a list at the separators that are neither in an <address> nor in "quotes". */
function split(list: string, separator: "," | ";"): string[] {
  const part = new RegExp(`(?:<[^>]*>?|"(?:\\\\.|[^"\\\\])*"?|[^${separator}"<])+`, "g");
  return (list.match(part) ?? []).map((text) => text.trim()).filter(Boolean);
}

/** The endpoint in the first `<link>` or `<a>` of a page that names one. */
export function endpointInHtml(html: string, pageUrl: string): string | undefined {
  const tags = tagsIn(html);
  const base = baseOf(tags, pageUrl);
  for (const { name, attributes } of tags) {
    const href = attributes.get("href");
    if (!["a", "link"].includes(name) || href === undefined || !isWebmention(attributes.get("rel"))) continue;
    const endpoint = webAddress(href, base);
    if (endpoint) return endpoint.href;
  }
  return undefined;
}

/** Whether "webmention" is one of the relations of a link, which can have several. */
function isWebmention(relations = ""): boolean {
  return relations.toLowerCase().split(/\s+/).includes("webmention");
}
