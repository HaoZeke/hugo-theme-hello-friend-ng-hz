// Makes a chapter fit for the page of the reader. An e-reader has only the book. Here, the images
// come from the site, and links lead to other parts of the page and to the rest of the site.

/** TeX, as MathJax finds it in a page. */
const TEX =
  /\\\(.+?\\\)|\\\[.+?\\\]|\$\$.+?\$\$|\\begin\{([^{}]+)\}.*?\\end\{\1\}|\\(?:eq)?ref\{[^{}]*\}/gs;

/** The letters of code that fit into a row of a narrow column, or of a wide one with large letters. */
const LETTERS_IN_ROW = 40;

/** What has an edge or a title above its first line. */
const BOXES = ".code-block, blockquote, .alert, .sidenote";

/** The last letters of a word, for the number of a footnote. They fit into a row of the narrowest column. */
const END_OF_WORD = /\S{1,12}$/;

/**
 * Prepares the content of a chapter, which can then be copied into the page whenever it is shown.
 * The function gives the address on the page for one in the book, or "" when it has none.
 */
export function prepareChapter(content: Element, addressFor: (href: string) => string): void {
  const post = content.querySelector(".chapter-meta a");
  if (post) post.textContent = "Open the post"; // The book spells the address out, for paper.

  for (const link of content.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) continue;
    const address = addressFor(href);
    if (address) link.setAttribute("href", address);
    else link.removeAttribute("href");
  }

  for (const image of content.querySelectorAll("img")) {
    const address = image.getAttribute("data-src");
    if (address) {
      image.setAttribute("src", address);
      image.setAttribute("loading", "lazy");
      image.setAttribute("decoding", "async");
      image.removeAttribute("data-src");
    } else if (!image.getAttribute("src")?.startsWith("data:")) {
      image.replaceWith(image.getAttribute("alt") ?? "");
    }
  }

  // A paragraph with nothing but the mark of a place would part a heading from what it stands above.
  // A text takes the mark, and anything else, such as a figure or a listing, its ID.
  for (const paragraph of content.querySelectorAll("p")) {
    const next = paragraph.nextElementSibling;
    if (!next || paragraph.textContent?.trim() || paragraph.querySelector(":not(span, a)")) continue;
    const [mark, ...others] = paragraph.querySelectorAll("[id]");
    if (next.matches("h2, h3, h4, h5, h6, p")) next.prepend(...paragraph.childNodes);
    else if (mark && !others.length && !next.id) next.id = mark.id;
    else continue;
    paragraph.remove();
  }

  // The book has two spaces after the number of a line, for e-readers without its style sheet.
  for (const number of content.querySelectorAll(".ln")) {
    const code = number.nextSibling;
    if (code?.nodeType === Node.TEXT_NODE) code.nodeValue = (code.nodeValue ?? "").replace(/^ {2}/, "");
  }

  countRows(content);
  addRooms(content);
  markFormulas(content);
  tieNumbers(content);
}

/**
 * Tells the rules in reader.scss how high a listing is about. When the text stands in pages, they keep
 * a short one whole on a page that is high enough.
 */
function countRows(content: Element): void {
  for (const listing of content.querySelectorAll(".code-block")) {
    const lines = (listing.querySelector("pre code")?.textContent ?? "").trimEnd().split("\n");
    const rows = lines.reduce((sum, { length }) => sum + Math.max(1, Math.ceil(length / LETTERS_IN_ROW)), 0);
    listing.setAttribute("data-rows", String(rows));
  }
}

/** Whether an element is the first thing in its parent. */
const isFirst = ({ previousElementSibling, previousSibling }: Element): boolean =>
  !previousElementSibling && !previousSibling?.textContent?.trim();

/**
 * Puts an empty element before each box, which keeps the start of the box in one column. A heading above
 * it does not always have room for that. Where a box begins another one, such as the quote at the start of
 * a chapter, the element stands before that one. Firefox always has room for the first thing in a box.
 */
function addRooms(content: Element): void {
  for (const box of content.querySelectorAll(BOXES)) {
    const around = box.parentElement;
    const start = isFirst(box) && around?.matches("div") ? around : box;
    if (isFirst(start) || start.previousElementSibling?.matches(".reader__room")) continue;
    const room = content.ownerDocument.createElement("div");
    room.className = "reader__room";
    start.before(room);
  }
}

/** Puts every formula into an element of its own, which keeps the TeX after it has been typeset. */
function markFormulas(content: Element): void {
  const document = content.ownerDocument;
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);

  for (const text of texts) {
    if (!/[\\$]/.test(text.data) || text.parentElement?.closest("pre, code, svg, math")) continue;
    const parts: (string | Element)[] = [];
    let done = 0;
    for (const { 0: tex, index } of text.data.matchAll(TEX)) {
      const formula = document.createElement("span");
      formula.className = "reader-tex";
      formula.setAttribute("data-tex", tex);
      formula.textContent = tex;
      parts.push(text.data.slice(done, index), formula);
      done = index + tex.length;
    }
    if (done) text.replaceWith(...parts, text.data.slice(done));
  }
}

/** Keeps the number of a footnote beside the word before it. A browser can begin a line with the number otherwise. */
function tieNumbers(content: Element): void {
  content.normalize(); // A formula can have an empty text after it.
  for (const link of content.querySelectorAll(".footnote-ref")) {
    const number = link.closest("sup") ?? link;
    const before = number.previousSibling;
    if (before instanceof Element && before.matches(".reader__tie")) {
      before.append(number); // The word has two of them.
      continue;
    }
    const word = before && lastWordIn(before);
    if (!word) continue;
    const tie = content.ownerDocument.createElement("span");
    tie.className = "reader__tie";
    number.before(tie);
    tie.append(word, number);
  }
}

/** The end of the last word in a text, or an element with nothing but one short word. */
function lastWordIn(node: ChildNode): ChildNode | undefined {
  const word = END_OF_WORD.exec(node.textContent ?? "");
  if (!word) return undefined;
  if (node.nodeType === Node.TEXT_NODE) return (node as Text).splitText(word.index);
  return word.index === 0 ? node : undefined;
}
