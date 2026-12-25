// Makes books for the reader, in the form that build_epub.py gives them.

import { deflateRawSync } from "node:zlib";

/** The signature of the list of all files, which follows the last one. */
const LIST = 0x02014b50;

/** An archive with these files, in their order. */
export function zip(files: Record<string, string>, { flags = 0, method = 8 } = {}): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  for (const [name, content] of Object.entries(files)) {
    const isStored = name === "mimetype";
    const data = isStored ? Buffer.from(content) : deflateRawSync(content);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(flags, 6);
    header.writeUInt16LE(isStored ? 0 : method, 8);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt16LE(Buffer.byteLength(name), 26);
    parts.push(header, Buffer.from(name), data);
  }
  const list = Buffer.alloc(46);
  list.writeUInt32LE(LIST, 0);
  return new Uint8Array(Buffer.concat([...parts, list]));
}

export interface TestChapter {
  /** The address of the post. */
  post: string;
  title: string;
  body: string;
  /** The lines below the chapter in the contents: the IDs and the texts of its headings. */
  headings?: Record<string, string>;
}

/** The files of a book with a cover. The page with it and the images come last, as in every book of the site. */
export function bookFiles(title: string, chapters: TestChapter[], images: string[] = []): Record<string, string> {
  const files = chapters.map((chapter, index) => ({ ...chapter, id: `ch0${index + 1}` }));
  const items = files.map(({ id }) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml" />`);
  const lines = files.map(({ id, title, headings = {} }) => {
    const below = Object.entries(headings).map(([key, text]) => `<li><a href="${id}.xhtml#${key}">${text}</a></li>`);
    return `<li><a href="${id}.xhtml">${title}</a>${below.length ? `<ol>${below.join("")}</ol>` : ""}</li>`;
  });
  return {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" /></rootfiles>
</container>`,
    "OEBPS/content.opf": `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>${title}</dc:title>
    <dc:creator>Ada Example</dc:creator>
    <dc:creator>Ben Example</dc:creator>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    ${items.join("\n    ")}
    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml" />
  </manifest>
  <spine><itemref idref="cover" linear="no" />${files.map(({ id }) => `<itemref idref="${id}" />`).join("")}</spine>
</package>`,
    "OEBPS/nav.xhtml": xhtml(
      "Contents",
      `<nav epub:type="toc" id="toc"><h1>Table of Contents</h1><ol>${lines.join("")}</ol></nav>
      <nav epub:type="landmarks" hidden=""><ol>
        <li><a href="cover.xhtml">Cover</a></li><li><a href="ch01.xhtml">Start</a></li>
      </ol></nav>`,
    ),
    "OEBPS/style.css": "body { margin: 5%; }",
    ...Object.fromEntries(
      files.map(({ id, title, post, body }) => [
        `OEBPS/${id}.xhtml`,
        xhtml(
          title,
          `<article epub:type="chapter">
    <header class="chapter-header">
      <h1>${title}</h1>
      <p class="chapter-meta">Ada Example</p>
      <p class="chapter-meta"><a href="${post}">${post}</a></p>
    </header>
    <div class="chapter-body">${body}</div>
  </article>`,
        ),
      ]),
    ),
    "OEBPS/cover.xhtml": xhtml(title, '<img role="doc-cover" src="images/cover.png" alt="Cover" />'),
    ...Object.fromEntries(images.map((name) => [`OEBPS/images/${name}`, "not a real image"])),
  };
}

function xhtml(title: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en-us" lang="en-us">
<head>
  <title>${title}</title>
</head>
<body>
  ${body}
</body>
</html>`;
}
