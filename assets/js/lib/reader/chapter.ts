// Makes a chapter fit for the page of the reader. An e-reader has only the book. Here, the images
// come from the site, and links lead to other parts of the page and to the rest of the site.

/** TeX, as MathJax finds it in a page. */
const TEX =
  /\\\(.+?\\\)|\\\[.+?\\\]|\$\$.+?\$\$|\\begin\{([^{}]+)\}.*?\\end\{\1\}|\\(?:eq)?ref\{[^{}]*\}/gs;

/** The letters of code that fit into a row of a narrow column, or of a wide one with large letters. */
const LETTERS_IN_ROW = 40;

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
  for (const paragraph of content.querySelectorAll("p")) {
    const next = paragraph.nextElementSibling;
    if (paragraph.textContent?.trim() || paragraph.querySelector(":not(span)")) continue;
    if (!next?.matches("h2, h3, h4, h5, h6, p")) continue;
    next.prepend(...paragraph.childNodes);
    paragraph.remove();
  }

  // The book has two spaces after the number of a line, for e-readers without its style sheet.
  for (const number of content.querySelectorAll(".ln")) {
    const code = number.nextSibling;
    if (code?.nodeType === Node.TEXT_NODE) code.nodeValue = (code.nodeValue ?? "").replace(/^ {2}/, "");
  }

  prepareListings(content);
  markFormulas(content);
}

/**
 * Tells the rules in reader.scss how high a listing is about. When the text stands in pages, they keep
 * a short one whole. Before a longer one comes an empty element that keeps its start in one column. A
 * heading does that itself.
 */
function prepareListings(content: Element): void {
  for (const listing of content.querySelectorAll(".code-block")) {
    const lines = (listing.querySelector("pre code")?.textContent ?? "").trimEnd().split("\n");
    const rows = lines.reduce((sum, { length }) => sum + Math.max(1, Math.ceil(length / LETTERS_IN_ROW)), 0);
    listing.setAttribute("data-rows", String(rows));
    const before = listing.previousElementSibling;
    if (rows < 4 || !before || before.matches("h2, h3, h4, h5, h6, .code-tabs__label")) continue;
    const room = content.ownerDocument.createElement("div");
    room.className = "reader__room";
    listing.before(room);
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
