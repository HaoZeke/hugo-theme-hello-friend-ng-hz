// A feed is for feed readers. When a person opens its address, this shows it as a page, with a link to each entry.
// partials/feed-page.html puts this script at the end of the feed, and has texts of the page in its attributes.

const feed = document.documentElement;
/** In RSS, the entries are one element further in. In Atom, they are right below the root. */
const channel = feed.querySelector(":scope > channel") ?? feed;
const { title = "", notice = "" }: DOMStringMap = document.currentScript?.dataset ?? {};
const language = textOf(channel, "language") || feed.getAttribute("xml:lang") || "en";

/** The page starts in a document of its own, because the one of a feed creates elements that are not HTML. */
const page = document.implementation.createHTMLDocument(title);

function make<Name extends keyof HTMLElementTagNameMap>(
  name: Name,
  ...parts: (Node | string)[]
): HTMLElementTagNameMap[Name] {
  const element = page.createElement(name);
  element.append(...parts);
  return element;
}

function textOf(part: Element, name: string): string {
  return part.querySelector(`:scope > ${name}`)?.textContent?.trim() ?? "";
}

/** A link to what a feed or an entry is about. RSS has the address as text, and Atom has it in an attribute. */
function linkTo(part: Element): HTMLAnchorElement {
  const source = part.querySelector(':scope > link:not([rel]), :scope > link[rel="alternate"]');
  const link = make("a", textOf(part, "title"));
  link.href = source?.getAttribute("href") ?? source?.textContent?.trim() ?? "";
  return link;
}

/** The day of an entry on the clock of its author, so that it is the same day for readers in every time zone. */
function dayOf(entry: Element): HTMLTimeElement | string {
  const date = textOf(entry, "pubDate") || textOf(entry, "published") || textOf(entry, "updated");
  const moment = new Date(date);
  if (Number.isNaN(moment.getTime())) return date;
  const onThatClock = new Date(date.replace(/ [+-]\d{4}$/, " GMT").replace(/[+-]\d\d:\d\d$/, "Z"));
  const day = make("time", onThatClock.toLocaleDateString(language, { dateStyle: "long", timeZone: "UTC" }));
  day.dateTime = moment.toISOString();
  return day;
}

function lineFor(entry: Element): HTMLLIElement {
  const about = make("p", dayOf(entry));
  const authors = entry.querySelectorAll(":scope > creator, :scope > author > name");
  for (const { textContent } of authors) about.append(make("span", textContent?.trim() ?? ""));
  return make("li", make("h2", linkTo(entry)), about);
}

const hint = make("p", notice);
hint.className = "notice";
const entries = channel.querySelectorAll(":scope > item, :scope > entry");
const list = make("ol", ...Array.from(entries, lineFor));
list.setAttribute("role", "list"); // Safari takes a list without numbers for no list.

const viewport = make("meta");
viewport.name = "viewport";
viewport.content = "width=device-width, initial-scale=1";

page.documentElement.lang = language;
page.head.append(viewport);
page.body.append(
  make(
    "header",
    hint,
    make("h1", linkTo(channel)),
    make("p", textOf(channel, "description") || textOf(channel, "subtitle")),
  ),
  make("main", list),
);
feed.replaceWith(page.documentElement);

export {};
