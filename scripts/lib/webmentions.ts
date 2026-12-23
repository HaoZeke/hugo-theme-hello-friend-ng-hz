// The mentions of a site's pages. Each page has a data file with its mentions, which the layout
// shows. Other people wrote them, so a file only gets what is safe in a page.

import { isRecord, records, text } from "../../assets/js/lib/json.ts";
import { webUrl } from "../../assets/js/lib/urls.ts";
import { decodeEntities } from "./html.ts";

/** A mention in a file. A field that is undefined is not written. */
interface Mention {
  "wm-id": number | string;
  /** What the other page does with this one, such as "like-of". */
  "wm-property": string;
  "wm-target"?: string;
  "wm-received"?: string;
  published?: string;
  url?: string;
  /** The title of the page that it comes from. */
  name?: string;
  author?: { name?: string; url?: string; photo?: string };
  content?: { text: string };
  rsvp?: string;
}

interface Site {
  hosts: string[];
  /** As in an address, such as "/blog" or "/my%20blog". It is "" when the site has the whole host. */
  basePath: string;
}

type Fields = Record<string, unknown>;

const PROPERTIES = ["like-of", "repost-of", "bookmark-of", "rsvp", "in-reply-to", "mention-of"];
const RSVPS = ["yes", "no", "maybe", "interested"];

/** Tags that end a line, so that the words on both sides of them do not touch. */
const BLOCK =
  /<\/?(?:article|aside|blockquote|br|d[dlt]|div|fig\w+|h[1-6r]|li|[ou]l|p|pre|section|table|t[dhr])\b[^>]*>/gi;

/**
 * Adds new mentions to those in a file. The later version of a mention stays, and a mention that
 * became private goes.
 */
export function mergeMentions(file: unknown, received: unknown[]): Mention[] {
  // A file can also be a feed that was saved as the service sent it.
  const saved = isRecord(file) && !Array.isArray(file) ? file.children : file;
  const mentions = new Map<string, Mention>();
  for (const item of [...records(saved), ...records(received)]) {
    const id = idOf(item);
    const mention = cleanMention(item);
    const known = mentions.get(id);
    if (item["wm-private"]) mentions.delete(id);
    else if (mention && (!known || timeOf(mention) >= timeOf(known))) mentions.set(id, mention);
  }
  return [...mentions.values()].sort(byId);
}

function timeOf(mention: Mention): number {
  return Date.parse(mention["wm-received"] ?? mention.published ?? "") || 0;
}

/** By number, or as text when an id is not a number. */
function byId(a: Mention, b: Mention): number {
  return Number(a["wm-id"]) - Number(b["wm-id"]) || String(a["wm-id"]).localeCompare(String(b["wm-id"]));
}

/** The slug of the page that a mention is about. Nothing when the mention belongs to no file. */
export function slugOf(mention: unknown, site: Site): string | undefined {
  if (!isRecord(mention) || !idOf(mention)) return undefined;
  // A private mention is in no file, but an earlier version of it can be.
  if (!mention["wm-private"] && !cleanMention(mention)) return undefined;
  return slugFor(text(mention["wm-target"]), site);
}

/** The slug is "--posts--hello" for /posts/hello/, and "index" for the home page. */
function slugFor(target: string, { hosts, basePath }: Site): string | undefined {
  const url = URL.parse(webUrl(target));
  if (!url || !hosts.includes(url.hostname)) return undefined;
  // The parser has resolved dot segments, so only the text still shows them.
  if (/^[^?#]*\/(\.|%2e){2}([/?#]|$)/i.test(target.trim())) return undefined;
  const path = url.pathname.replace(/\/*$/, "/");
  if (!path.startsWith(`${basePath}/`)) return undefined;
  const slug = path.slice(basePath.length, -1).replaceAll("/", "--") || "index";
  return /^[\w.-]{1,200}$/.test(slug) ? slug : undefined;
}

/** What a file keeps of a mention, or nothing when it does not get the mention. */
function cleanMention(item: Fields): Mention | undefined {
  const id = idOf(item);
  const property = text(item["wm-property"] || "mention-of").trim();
  if (item["wm-private"] || !id || !PROPERTIES.includes(property)) return undefined;
  const rsvp = text(item.rsvp).trim().toLowerCase();
  // Sites keep the files in git, so the fields stay in this order.
  return {
    "wm-id": typeof item["wm-id"] === "number" ? item["wm-id"] : id,
    "wm-property": property,
    "wm-target": safeAddress(item["wm-target"]),
    "wm-received": cleanText(item["wm-received"], 64),
    published: cleanText(item.published, 64),
    url: safeAddress(item.url),
    name: cleanText(text(item.name).replace(/\s+/g, " "), 300),
    author: cleanAuthor(item.author),
    content: cleanContent(item.content),
    rsvp: property === "rsvp" && RSVPS.includes(rsvp) ? rsvp : undefined,
  };
}

/** The same for 12 and "12", and "" when a mention has no id. */
function idOf(item: Fields): string {
  return cleanText(item["wm-id"], 128) ?? "";
}

function cleanAuthor(value: unknown): Mention["author"] {
  if (!isRecord(value)) return undefined;
  const author = {
    name: cleanText(value.name, 200),
    url: safeAddress(value.url),
    photo: safeAddress(value.photo, "https:"),
  };
  return Object.values(author).some(Boolean) ? author : undefined;
}

/** The text of the HTML, if there is any. In the plain text of the service, two blocks have no space between them. */
function cleanContent(value: unknown): Mention["content"] {
  if (!isRecord(value)) return undefined;
  const plain = cleanText(textOfHtml(text(value.html)), 4000) ?? cleanText(value.text, 4000);
  return plain ? { text: plain } : undefined;
}

function textOfHtml(html: string): string {
  const withoutScripts = html.replace(/<(script|style)\b[^>]*>.*?<\/\1>/gis, " ");
  const withoutTags = withoutScripts.replace(BLOCK, " ").replace(/<[^>]+>/g, "");
  return decodeEntities(withoutTags, "").replace(/\s+/g, " ");
}

/** A text without control characters. */
function cleanText(value: unknown, maxLength: number): string | undefined {
  const cleaned = text(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").trim();
  // A cut can leave a space at the end, which the next run would remove.
  return cleaned.slice(0, maxLength).trimEnd() || undefined;
}

/** An address that is safe in every attribute of a page. */
function safeAddress(value: unknown, start = "http"): string | undefined {
  if (/[\s<>"'`]/.test(text(value).trim())) return undefined;
  const address = webUrl(value);
  return address.startsWith(start) && address.length <= 2048 ? address : undefined;
}
