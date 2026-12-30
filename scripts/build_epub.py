#!/usr/bin/env python3
"""Build valid EPUB 3 packages from Hugo-rendered HTML under public/.

Zero third-party dependencies (Python 3 standard library only).
Supports single-article EPUBs (--post / --slug) and multi-chapter series
anthologies (--series / --all-series), tuned for e-ink readers (KOReader).
"""

from __future__ import annotations

import argparse
import dataclasses
import datetime
import hashlib
import html
import mimetypes
import posixpath
import re
import sys
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from typing import Iterable

VOID_ELEMENTS = frozenset(
    {
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    }
)

DROP_TAGS = frozenset(
    {
        "script",
        "link",  # A shortcode can load a stylesheet in the article. The book has its own.
        "style",
        "noscript",
        "param",
        "template",
        "form",
        "button",
        "input",
        "select",
        "textarea",
        "dialog",
        "source",
        "track",
    }
)
# What plays or loads something. A book can only link to it.
EMBED_TAGS = frozenset({"audio", "embed", "iframe", "object", "video"})
# Elements HTML has given up, and what stands in for them. Without a name, only their content stays.
OBSOLETE_TAGS = {
    "acronym": "abbr",
    "big": "",
    "center": "div",
    "font": "",
    "nobr": "",
    "strike": "s",
    "tt": "code",
}

DROP_CLASSES = frozenset(
    {
        "copy-code-button",
        "copy-tex-button",
        "copy-button",
        "post-series-bottom",
        "bib-drawer",
        "cite-this-page",
        "pdf-export",
        "reading-progress",
        "webmentions",
        "webmentions-container",
        "post-sharing",
        "sharing-icons",
        "share-buttons",
        "comments",
        "backlinks",
        "related-posts",
        "screen-reader-text",
        "heading-anchor",
        "hanchor",
        "ook-tools",
        "ook-copy",
        "footnote-popover",
        "selection-quote",
        "article-contents",
        "shortcuts-dialog",
        "archive-filter",
        "archive-filter__empty",
        "lightbox-dialog",
        "lightbox",
        "post-freshness",
        "run-code-exports",
    }
)

# What stands in a heading and is no word of it: the link to it, and the number of a footnote.
HEADING_EXTRA_CLASSES = frozenset({"heading-anchor", "hanchor", "footnote-ref"})
DEFAULT_MODIFIED_ISO = "1980-01-01T00:00:00Z"
LINK_SCHEMES = frozenset({"http", "https", "mailto", "tel"})
# A playlist or a live stream has a word in the place of a video's id.
YOUTUBE_EMBED_RE = re.compile(
    r"(?:https?:)?//www\.youtube(?:-nocookie)?\.com/embed/(?!videoseries\b|live_stream\b)([\w-]+)"
)
# One declaration, or the start of a rule. The address in url() can hold a semicolon.
CSS_PART_RE = re.compile(r"""(?:url\((?:"[^"]*"|'[^']*'|[^)"'])*\)|"[^"]*"|'[^']*'|[^;{}])+[;{}]?|[;{}]""", re.I)
# What loads a file. url(#id) stays inside the page, and a data: URL brings the file along.
CSS_LOAD_RE = re.compile(r"""@import\b|\burl\((?!\s*["']?(?:#|data:))""", re.I)
# The size of a listing. With it, a web page leaves out the words that are far from the view.
CODE_SIZE_RE = re.compile(r"--code-(?:lines|columns|visibility)\s*:[^;]*;?\s*")

XHTML_NS = "http://www.w3.org/1999/xhtml"
XML_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9._:-]*$")
TAG_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9._-]*$")

# The HTML attributes a book can use, besides aria-* and data-*. XHTML allows no unknown ones, such
# as the entry-spacing of a Pandoc bibliography, and no obsolete ones, such as align.
BOOK_ATTRS = frozenset(
    "abbr about alt cite class colspan content coords datatype datetime dir headers height high href hreflang id "
    "itemid itemprop itemref itemscope itemtype lang low max min open optimum prefix property rel resource rev "
    "reversed role rowspan scope shape span src start style tabindex target title translate type typeof usemap value "
    "vocab width xmlns".split()
)
SIZED_TAGS = frozenset({"canvas", "img"})

# HTML lets authors leave out some end tags. These start tags end an open <p>.
P_ENDING_TAGS = frozenset(
    "address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption figure footer "
    "form h1 h2 h3 h4 h5 h6 header hgroup hr li main menu nav ol p pre search section summary table ul".split()
)
P_SCOPE = frozenset("button caption foreignobject math object svg table td template th".split())
# Start tag -> (open elements it ends, elements that stop the search for one).
IMPLIED_END_TAGS = {
    "li": (frozenset({"li"}), P_SCOPE | {"menu", "ol", "ul"}),
    "dt": (frozenset({"dd", "dt"}), P_SCOPE | {"dl"}),
    "dd": (frozenset({"dd", "dt"}), P_SCOPE | {"dl"}),
    "rp": (frozenset({"rp", "rt"}), P_SCOPE | {"ruby"}),
    "rt": (frozenset({"rp", "rt"}), P_SCOPE | {"ruby"}),
    "td": (frozenset({"td", "th"}), frozenset({"table", "tr"})),
    "th": (frozenset({"td", "th"}), frozenset({"table", "tr"})),
    "tr": (frozenset({"caption", "colgroup", "tr"}), frozenset({"table"})),
    "col": (frozenset({"caption"}), frozenset({"table"})),
    "colgroup": (frozenset({"caption", "colgroup"}), frozenset({"table"})),
    "thead": (frozenset({"caption", "colgroup", "tbody", "tfoot", "thead"}), frozenset({"table"})),
    "tbody": (frozenset({"caption", "colgroup", "tbody", "tfoot", "thead"}), frozenset({"table"})),
    "tfoot": (frozenset({"caption", "colgroup", "tbody", "tfoot", "thead"}), frozenset({"table"})),
}

# The HTML parser lowercases every name, but SVG in XHTML is case-sensitive.
SVG_TAGS = {
    name.lower(): name
    for name in (
        "altGlyph altGlyphDef altGlyphItem animateColor animateMotion animateTransform clipPath feBlend "
        "feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap "
        "feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge "
        "feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence "
        "foreignObject glyphRef linearGradient radialGradient textPath"
    ).split()
}
SVG_ATTRS = {
    name.lower(): name
    for name in (
        "attributeName attributeType baseFrequency baseProfile calcMode clipPathUnits diffuseConstant edgeMode "
        "filterUnits glyphRef gradientTransform gradientUnits kernelMatrix kernelUnitLength keyPoints keySplines "
        "keyTimes lengthAdjust limitingConeAngle markerHeight markerUnits markerWidth maskContentUnits maskUnits "
        "numOctaves pathLength patternContentUnits patternTransform patternUnits pointsAtX pointsAtY pointsAtZ "
        "preserveAlpha preserveAspectRatio primitiveUnits refX refY repeatCount repeatDur requiredExtensions "
        "requiredFeatures specularConstant specularExponent spreadMethod startOffset stdDeviation stitchTiles "
        "surfaceScale systemLanguage tableValues targetX targetY textLength viewBox viewTarget xChannelSelector "
        "yChannelSelector zoomAndPan"
    ).split()
}
ILLEGAL_XML_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")

IMAGE_MIME_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".svg": "image/svg+xml",
}

NON_CORE_IMAGE_EXTS = frozenset({".webp", ".avif"})
CORE_RASTER_FALLBACK_EXTS = (".png", ".jpg", ".jpeg")

EINK_CSS = """\
@charset "UTF-8";

body {
  font-family: Georgia, "Bookerly", "Noto Serif", serif;
  line-height: 1.55;
  margin: 1em 1.1em;
  color: #111;
}

h1, h2, h3, h4, h5, h6 {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  line-height: 1.25;
  page-break-after: avoid;
  break-after: avoid;
  margin-top: 1.4em;
  margin-bottom: 0.5em;
}

header.chapter-header {
  border-bottom: 1px solid #999;
  padding-bottom: 0.6em;
  margin-bottom: 1.2em;
}

header.chapter-header h1 {
  margin-top: 0;
  font-size: 1.6em;
}

.chapter-meta {
  font-size: 0.85em;
  color: #444;
  margin: 0.25em 0 0;
}

p {
  margin: 0.65em 0;
  orphans: 2;
  widows: 2;
}

blockquote {
  margin: 1em 0;
  padding: 0.2em 0 0.2em 1em;
  border-left: 3px solid #666;
  font-style: italic;
}

pre, code {
  font-family: "Cascadia Mono", "DejaVu Sans Mono", Consolas, monospace;
}

code {
  font-size: 0.88em;
}

pre {
  font-size: 0.82em;
  line-height: 1.4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  border: 1px solid #bbb;
  padding: 0.65em 0.8em;
  margin: 0.9em 0;
  page-break-inside: avoid;
  break-inside: avoid;
}

pre code {
  font-size: 1em;
}

.code-block__header, .code-tabs__label {
  margin: 0.9em 0 0.25em;
  font-size: 0.8em;
  color: #444;
  page-break-after: avoid;
  break-after: avoid;
}

.code-block__title, .code-tabs__label {
  font-weight: bold;
}

.code-block__header + .highlight pre {
  margin-top: 0;
}

.ln {
  color: #595959;
}

figure {
  margin: 1.1em 0;
  text-align: center;
  page-break-inside: avoid;
  break-inside: avoid;
}

img {
  max-width: 100%;
  height: auto;
}

.cover {
  margin: 0;
  text-align: center;
}

.cover img {
  max-height: 100vh;
}

figcaption {
  font-size: 0.85em;
  color: #444;
  margin-top: 0.4em;
}

table {
  border-collapse: collapse;
  width: 100%;
  margin: 1em 0;
  font-size: 0.88em;
}

th, td {
  border: 1px solid #999;
  padding: 0.35em 0.5em;
  text-align: left;
  vertical-align: top;
}

th {
  font-weight: bold;
}

hr {
  border: 0;
  border-top: 1px solid #999;
  margin: 1.5em 0;
}

a {
  color: #111;
  text-decoration: underline;
}

.footnotes {
  margin-top: 1.8em;
  padding-top: 0.8em;
  border-top: 1px solid #999;
  font-size: 0.88em;
}
"""


@dataclasses.dataclass
class Node:
    tag: str
    attrs: list[tuple[str, str | None]] = dataclasses.field(default_factory=list)
    children: list[Node | str] = dataclasses.field(default_factory=list)

    def attr(self, name: str) -> str | None:
        key = name.lower()
        for k, v in self.attrs:
            if k.lower() == key:
                return v
        return None

    def has_attr(self, name: str) -> bool:
        key = name.lower()
        return any(k.lower() == key for k, _ in self.attrs)

    def classes(self) -> set[str]:
        val = self.attr("class") or ""
        return {c for c in val.split() if c}

    def text_content(self) -> str:
        parts: list[str] = []
        for child in self.children:
            if isinstance(child, str):
                parts.append(child)
            else:
                parts.append(child.text_content())
        return "".join(parts)

    def iter_elements(self) -> Iterable[Node]:
        yield self
        for child in self.children:
            if isinstance(child, Node):
                yield from child.iter_elements()


class _DOMBuilder(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = Node("#document")
        self._stack: list[Node] = [self.root]

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        node = self._append(tag, attrs)
        if node.tag not in VOID_ELEMENTS:
            self._stack.append(node)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._append(tag, attrs)

    def _append(self, tag: str, attrs: list[tuple[str, str | None]]) -> Node:
        """Add an element, once the elements that its start tag ends are closed."""
        t = tag.lower()
        if t in P_ENDING_TAGS:
            self._end_open(frozenset({"p"}), P_SCOPE)
        if t in IMPLIED_END_TAGS:
            self._end_open(*IMPLIED_END_TAGS[t])
        if t == "col" and self._stack[-1].tag == "table":
            self.handle_starttag("colgroup", [])
        node = Node(t, list(attrs))
        self._stack[-1].children.append(node)
        return node

    def _end_open(self, tags: frozenset[str], scope: frozenset[str]) -> None:
        """End the nearest open element named in tags, unless one named in scope comes first."""
        for idx in range(len(self._stack) - 1, 0, -1):
            if self._stack[idx].tag in tags:
                del self._stack[idx:]
                return
            if self._stack[idx].tag in scope:
                return

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in VOID_ELEMENTS:
            return
        for idx in range(len(self._stack) - 1, 0, -1):
            if self._stack[idx].tag == t:
                del self._stack[idx:]
                break

    def handle_data(self, data: str) -> None:
        if data:
            self._stack[-1].children.append(data)


def parse_html(html_text: str) -> Node:
    parser = _DOMBuilder()
    parser.feed(html_text)
    parser.close()
    return parser.root


def _clean_xml_text(text: str) -> str:
    return ILLEGAL_XML_CHARS_RE.sub("", text)


def _xml_escape(text: str, is_attr: bool = False) -> str:
    cleaned = _clean_xml_text(text)
    cleaned = cleaned.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    if is_attr:
        cleaned = cleaned.replace('"', "&quot;")
    return cleaned


def _collect_heading_text(node: Node, parts: list[str]) -> None:
    for child in node.children:
        if isinstance(child, str):
            parts.append(child)
        elif child.tag not in DROP_TAGS and not (child.classes() & HEADING_EXTRA_CLASSES):
            _collect_heading_text(child, parts)


def _heading_text(node: Node) -> str:
    parts: list[str] = []
    _collect_heading_text(node, parts)
    return " ".join("".join(parts).split())


def _parse_url(url: str) -> urllib.parse.ParseResult:
    """Parse a URL. One that makes no sense, such as http://[broken, counts as empty."""
    try:
        return urllib.parse.urlparse(url)
    except ValueError:
        return urllib.parse.urlparse("")


def _is_same_origin(parsed: urllib.parse.ParseResult, base_origin: str) -> bool:
    if not base_origin or parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        return False
    base_parsed = urllib.parse.urlparse(base_origin.strip())
    return (
        base_parsed.scheme.lower() in ("http", "https")
        and bool(base_parsed.netloc)
        and parsed.scheme.lower() == base_parsed.scheme.lower()
        and parsed.netloc.lower() == base_parsed.netloc.lower()
    )


def _normalize_base_path(raw: str) -> str:
    cleaned = urllib.parse.unquote(raw or "").strip().strip("/")
    return f"/{cleaned}" if cleaned else ""


def _strip_base_path(url_path: str, base_path: str) -> str:
    if not base_path:
        return url_path
    if url_path == base_path or url_path == base_path + "/":
        return "/"
    if url_path.startswith(base_path + "/"):
        return url_path[len(base_path) :]
    return url_path


def _normalize_path(url_path: str) -> str:
    p = urllib.parse.unquote(url_path).strip()
    if not p.startswith("/"):
        p = "/" + p
    if not p.endswith("/") and not posixpath.splitext(p)[1]:
        p += "/"
    return p


def resolve_site_file(site_root: Path, url_path: str) -> Path:
    """Safely map a decoded, site-relative URL path to a file inside site_root."""
    parts = [part for part in url_path.split("/") if part]
    if any(part in ("..", ".") or "\x00" in part for part in parts):
        raise ValueError(f"Unsafe path traversal in URL: {url_path!r}")
    root_resolved = site_root.resolve()
    candidate = root_resolved.joinpath(*parts)
    if candidate.is_dir():
        candidate = candidate / "index.html"
    resolved = candidate.resolve()
    try:
        resolved.relative_to(root_resolved)
    except ValueError as exc:
        raise ValueError(f"Resolved path escapes site root: {url_path!r}") from exc
    return resolved


@dataclasses.dataclass
class ArticleData:
    url_path: str
    title: str
    authors: list[str]
    description: str
    published: str
    modified: str
    canonical: str
    license: str
    license_name: str
    language: str
    body_node: Node


def extract_article(site_root: Path, url_path: str, *, base_path: str = "") -> ArticleData:
    norm_base = _normalize_base_path(base_path)
    norm_path = _strip_base_path(_normalize_path(url_path), norm_base)
    html_file = resolve_site_file(site_root, norm_path)
    if not html_file.is_file():
        raise FileNotFoundError(f"Article HTML not found: {html_file}")
    doc = parse_html(html_file.read_text(encoding="utf-8"))

    language = "en"
    canonical = ""
    license_url = ""
    description = ""
    published = ""
    modified = ""
    og_title = ""
    head_title = ""
    meta_author = ""
    p_authors: list[str] = []
    h1_title = ""
    post_content: Node | None = None
    e_content: Node | None = None
    article_el: Node | None = None
    main_el: Node | None = None

    for el in doc.iter_elements():
        tag = el.tag
        cls = el.classes()
        if tag == "html" and el.attr("lang"):
            language = (el.attr("lang") or "en").strip() or "en"
        elif tag == "link" and (el.attr("rel") or "").lower() == "canonical" and el.attr("href"):
            canonical = el.attr("href") or ""
        elif tag == "link" and (el.attr("rel") or "").lower() == "license" and el.attr("href"):
            license_url = el.attr("href") or ""
        elif tag == "title" and not head_title:
            head_title = " ".join(el.text_content().split())
        elif tag == "meta":
            name = (el.attr("name") or "").lower()
            prop = (el.attr("property") or "").lower()
            itemprop = (el.attr("itemprop") or "").lower()
            content = (el.attr("content") or "").strip()
            if name == "description" and content and not description:
                description = content
            elif name == "author" and content and not meta_author:
                meta_author = content
            elif prop == "og:title" and content and not og_title:
                og_title = content
            elif (prop == "article:published_time" or itemprop == "datepublished") and content and not published:
                published = content
            elif (prop == "article:modified_time" or itemprop == "datemodified") and content and not modified:
                modified = content
        elif tag == "h1" and not h1_title:
            h1_title = " ".join(el.text_content().split())
        elif "p-author" in cls:
            a = " ".join(el.text_content().split())
            if a and a not in p_authors:
                p_authors.append(a)
        if "post-content" in cls and post_content is None:
            post_content = el
        if "e-content" in cls and e_content is None:
            e_content = el
        if tag == "article" and article_el is None:
            article_el = el
        if tag == "main" and main_el is None:
            main_el = el

    body = post_content or e_content or article_el or main_el
    if body is None:
        raise ValueError(f"Could not locate article body in {html_file}")

    license_name = ""
    if license_url:
        # The footer names the license, or a line below the text. A link in the text may say anything.
        in_text = {id(el) for el in body.iter_elements()}
        for el in doc.iter_elements():
            if el.tag == "a" and el.attr("href") == license_url and id(el) not in in_text:
                license_name = " ".join(el.text_content().split())

    title = h1_title or og_title or head_title or norm_path.strip("/")
    authors = p_authors or [a.strip() for a in meta_author.split(",") if a.strip()] or ["Unknown"]
    return ArticleData(
        url_path=norm_path,
        title=title,
        authors=authors,
        description=description,
        published=published,
        modified=modified or published,
        canonical=canonical,
        license=license_url,
        license_name=license_name or license_url,
        language=language,
        body_node=body,
    )


def _safe_filename_slug(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._+-]+", "-", raw.strip()).strip(".-")
    cleaned = re.sub(r"\.{2,}", ".", cleaned)
    cleaned = re.sub(r"-{2,}", "-", cleaned)
    return cleaned or "book"


def _series_filename(slug: str) -> str:
    """Name the book of a series. layouts/partials/series-epub-href.html links to the same name."""
    name = _safe_filename_slug(slug)
    if re.search(r"[^A-Za-z0-9._+-]", slug):
        # Without this, "C" and "C#" would share a book, and so would all titles in Japanese.
        name += f"-{hashlib.sha256(slug.encode('utf-8')).hexdigest()[:8]}"
    return f"series-{name}.epub"


def _read_series_page(html_file: Path, fallback_title: str, *, base_path: str = "") -> tuple[str, list[str]]:
    norm_base = _normalize_base_path(base_path)
    doc = parse_html(html_file.read_text(encoding="utf-8"))

    title = fallback_title
    parts: list[str] = []
    for el in doc.iter_elements():
        if el.tag == "h1" and title == fallback_title:
            t = " ".join(el.text_content().split())
            if t:
                title = t
        if el.tag == "a" and "series-part" in el.classes():
            href = (el.attr("href") or "").strip()
            if href:
                parsed = urllib.parse.urlparse(href)
                path = _strip_base_path(_normalize_path(parsed.path), norm_base)
                if path not in parts:
                    parts.append(path)
    if not parts:
        raise ValueError(f"No .series-part links found in {html_file}")
    return title, parts


def _find_series_page(site_root: Path, series_query: str, *, base_path: str = "") -> Path:
    """Find a built /series/<slug>/index.html page by slug or title."""
    cleaned = urllib.parse.unquote(series_query).strip("/")
    series_path = f"/series/{cleaned}/"
    try:
        html_file = resolve_site_file(site_root, series_path)
    except ValueError:
        html_file = None
    if html_file is not None and html_file.is_file():
        return html_file

    needle = " ".join(series_query.split()).casefold()
    for slug in list_all_series(site_root):
        cand = site_root / "series" / slug / "index.html"
        if not cand.is_file():
            continue
        try:
            title, _ = _read_series_page(cand, slug, base_path=base_path)
        except ValueError:
            continue
        if slug.casefold() == needle or title.casefold() == needle:
            return cand

    raise FileNotFoundError(f"Series not found for {series_query!r} under {site_root / 'series'}")


def discover_series(site_root: Path, series_query: str, *, base_path: str = "") -> tuple[str, list[str]]:
    """Read the title and the posts of a series, which has this slug or title."""
    html_file = _find_series_page(site_root, series_query, base_path=base_path)
    return _read_series_page(html_file, html_file.parent.name, base_path=base_path)


def _is_alias_redirect(html_file: Path) -> bool:
    doc = parse_html(html_file.read_text(encoding="utf-8"))
    for el in doc.iter_elements():
        if el.tag == "meta" and (el.attr("http-equiv") or "").strip().lower() == "refresh":
            return True
    return False


def _has_series_parts(html_file: Path) -> bool:
    doc = parse_html(html_file.read_text(encoding="utf-8"))
    for el in doc.iter_elements():
        if el.tag == "a" and "series-part" in el.classes() and (el.attr("href") or "").strip():
            return True
    return False


def list_all_series(site_root: Path) -> list[str]:
    series_dir = site_root / "series"
    if not series_dir.is_dir():
        return []
    slugs: list[str] = []
    for child in sorted(series_dir.iterdir()):
        index_html = child / "index.html"
        if (
            child.is_dir()
            and index_html.is_file()
            and not _is_alias_redirect(index_html)
            and _has_series_parts(index_html)
        ):
            slugs.append(child.name)
    return slugs


def find_description(site_root: Path, series_query: str, *, base_path: str = "") -> str | None:
    """Return the description of a series, or None if its page has no text of its own."""
    html_file = _find_series_page(site_root, series_query, base_path=base_path)
    elements = list(parse_html(html_file.read_text(encoding="utf-8")).iter_elements())
    if not any("archive-intro" in el.classes() for el in elements):
        # The page then has the description of the whole site, which says nothing about the book.
        return None
    tags = {el.attr("property") or el.attr("name"): el.attr("content") for el in elements if el.tag == "meta"}
    # The one for link cards has room for more of the text than the one for search engines.
    return tags.get("og:description") or tags.get("description") or None


def find_cover(site_root: Path, series_query: str, *, base_path: str = "") -> str:
    """Return the address of the cover that the page of a series shows, or an empty string."""
    html_file = _find_series_page(site_root, series_query, base_path=base_path)
    for figure in parse_html(html_file.read_text(encoding="utf-8")).iter_elements():
        if "series-cover" not in figure.classes():
            continue
        for el in figure.iter_elements():
            if el.tag == "img" and el.attr("src"):
                return urllib.parse.urljoin(f"/series/{html_file.parent.name}/", (el.attr("src") or "").strip())
    return ""


@dataclasses.dataclass
class BundledAsset:
    zip_path: str
    item_id: str
    media_type: str
    data: bytes


def _image_media_type(name: str) -> str:
    return IMAGE_MIME_TYPES.get(posixpath.splitext(name)[1].lower()) or mimetypes.guess_type(name)[0] or ""


class AssetRegistry:
    def __init__(self, site_root: Path, *, base_path: str = "") -> None:
        self.site_root = site_root
        self.base_path = _normalize_base_path(base_path)
        self._href_by_source: dict[Path, str] = {}
        self.assets: list[BundledAsset] = []

    def add_image(self, src: str, page_url_path: str, base_origin: str = "") -> str | None:
        parsed = _parse_url(src.strip())
        if parsed.scheme or parsed.netloc:
            if not _is_same_origin(parsed, base_origin):
                return None
        raw_path = urllib.parse.unquote(parsed.path)
        if not raw_path or raw_path.endswith("/"):
            return None
        if raw_path.startswith("/"):
            site_rel = _strip_base_path(raw_path, self.base_path)
        else:
            base_dir = page_url_path if page_url_path.endswith("/") else posixpath.dirname(page_url_path) + "/"
            site_rel = posixpath.normpath(posixpath.join(base_dir, raw_path))
        try:
            fs_path = resolve_site_file(self.site_root, site_rel)
        except ValueError:
            return None
        if not fs_path.is_file():
            return None

        ext = fs_path.suffix.lower()
        if ext in NON_CORE_IMAGE_EXTS:
            root_resolved = self.site_root.resolve()
            for fallback_ext in CORE_RASTER_FALLBACK_EXTS:
                sibling = fs_path.with_suffix(fallback_ext)
                if not sibling.is_file():
                    continue
                try:
                    sibling_resolved = sibling.resolve()
                    sibling_resolved.relative_to(root_resolved)
                except ValueError:
                    continue
                fs_path = sibling_resolved
                ext = fallback_ext
                break

        if fs_path in self._href_by_source:
            return self._href_by_source[fs_path]
        media_type = _image_media_type(fs_path.name)
        if not media_type.startswith("image/"):
            return None

        if ext in NON_CORE_IMAGE_EXTS:
            print(
                f"Warning: bundling non-core EPUB image {src!r} ({ext}); "
                "no .png/.jpg/.jpeg sibling found for e-ink fallback",
                file=sys.stderr,
            )

        data = fs_path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()[:10]
        stem = re.sub(r"[^a-z0-9._-]+", "-", fs_path.stem.lower()).strip("-") or "img"
        rel_href = f"images/{stem}-{digest}{ext}"
        self._href_by_source[fs_path] = rel_href
        # Two posts can each hold a copy of one image.
        if all(asset.zip_path != f"OEBPS/{rel_href}" for asset in self.assets):
            self.assets.append(
                BundledAsset(
                    zip_path=f"OEBPS/{rel_href}",
                    item_id=f"img-{len(self.assets) + 1:04d}",
                    media_type=media_type,
                    data=data,
                )
            )
        return rel_href


def _add_cover(assets: AssetRegistry, src: str, base_origin: str) -> str:
    """Pack the picture for a cover. Few e-readers show an SVG, so draw-covers.ts writes a PNG beside each one."""
    for address in (re.sub(r"\.svg(?=[?#]|$)", ".png", src), src):
        href = assets.add_image(address, "/", base_origin)
        if href:
            return href
    raise ValueError(f"The site has no picture for the cover {src}. Run draw-covers.ts before this script")


def _local_css(css: str) -> str:
    """Drop what loads a file, such as a background or a font."""
    parts = CSS_PART_RE.findall(css)
    return "".join("}" * part.endswith("}") if CSS_LOAD_RE.search(part) else part for part in parts).strip()


def _book_attrs(node: Node) -> list[tuple[str, str | None]]:
    """Return the attributes that XHTML allows on an HTML element."""
    attrs: list[tuple[str, str | None]] = []
    styles: list[str] = []
    for name, value in node.attrs:
        k = name.lower()
        if k.startswith("data-pagefind-"):
            # This is for the search of the site.
            continue
        if k in ("height", "width") and not (node.tag in SIZED_TAGS and re.fullmatch(r"[0-9]+", value or "")):
            # Only media have a size, and only in whole pixels. Any other width is a style.
            width = re.fullmatch(r"\s*([0-9]+(?:\.[0-9]+)?)(%|px)?\s*", value or "")
            if width and k == "width":
                styles.insert(0, f"width: {width[1]}{width[2] or 'px'}")
        elif k == "style":
            styles.append(_local_css(CODE_SIZE_RE.sub("", value or "")))
        elif k == "name":
            # Only a map still has a name. <a name> is an old way to write an id.
            if node.tag == "map" or (node.tag == "a" and not node.has_attr("id")):
                attrs.append(("name" if node.tag == "map" else "id", value))
        elif k in BOOK_ATTRS or ":" in k or k.startswith(("aria-", "data-")):
            attrs.append((k, value))
    styles = [style for style in styles if style]
    if styles:
        attrs.append(("style", "; ".join(styles)))
    return attrs


def _serialize_xhtml_node(
    node: Node | str,
    *,
    page_url_path: str,
    base_origin: str,
    base_path: str = "",
    chapter_map: dict[str, str],
    chapter_ids: dict[str, set[str]],
    assets: AssetRegistry,
    headings: list[tuple[str, str]],
    ids: set[str],
    a11y_counts: dict[str, int] | None = None,
    in_svg: bool = False,
    in_math: bool = False,
    in_footnotes: bool = False,
    in_link: bool = False,
    dark_image: str | None = None,
) -> str:
    if isinstance(node, str):
        return _xml_escape(node, is_attr=False)

    tag = node.tag
    classes = node.classes()
    if classes & DROP_CLASSES:
        return ""
    # Skip hidden UI chrome and native HTML Popover elements ([popover], [hidden])
    if node.has_attr("hidden") or node.has_attr("popover"):
        return ""
    # A task list shows what is done.
    if tag == "input" and (node.attr("type") or "").strip().lower() == "checkbox":
        return "☑" if node.has_attr("checked") else "☐"
    if tag in DROP_TAGS and not (in_svg and tag == "style"):
        return ""

    now_svg = in_svg or tag == "svg"
    now_math = in_math or tag == "math"
    now_footnotes = in_footnotes or ("footnotes" in classes) or ((node.attr("role") or "").lower() == "doc-endnotes")

    def render(children: Iterable[Node | str], *, svg: bool = now_svg) -> str:
        return "".join(
            _serialize_xhtml_node(
                child,
                page_url_path=page_url_path,
                base_origin=base_origin,
                base_path=base_path,
                chapter_map=chapter_map,
                chapter_ids=chapter_ids,
                assets=assets,
                headings=headings,
                ids=ids,
                a11y_counts=a11y_counts,
                in_svg=svg,
                in_math=now_math,
                in_footnotes=now_footnotes,
                in_link=in_link or tag == "a",
                dark_image=node.attr("data-dark") if tag == "a" and node.attr("data-light") else None,
            )
            for child in children
        )

    def rewrite(url: str) -> str | None:
        return _rewrite_href(
            url, page_url_path, base_origin, chapter_map, base_path=base_path, chapter_ids=chapter_ids
        )

    def link_out(url: str, text: str) -> str:
        """Link to what a book may not hold: an image from another site, a video, or a page in a frame."""
        text = " ".join(text.split())
        target = None if in_link else rewrite(url)
        if not target:
            return _xml_escape(f"[{text}]") if text else ""
        return f'<a href="{_xml_escape(target, is_attr=True)}">{_xml_escape(text or target)}</a>'

    # The fallback is enough for different resolutions of the same image. An
    # author can also supply a second drawing for a dark page. Keep both in
    # the book, with an ordinary img for readers that ignore media queries.
    if tag == "picture":
        fallback = render(c for c in node.children if isinstance(c, Node) or c.strip())
        if dark_image and fallback.startswith("<img "):
            dark = assets.add_image(dark_image, page_url_path, base_origin=base_origin)
            if dark:
                # The book may use a PNG in place of the WebP on the page.
                media_type = _image_media_type(dark)
                return (
                    '<picture><source media="(prefers-color-scheme: dark)" '
                    f'type="{_xml_escape(media_type, is_attr=True)}" '
                    f'srcset="{_xml_escape(dark, is_attr=True)}" />{fallback}</picture>'
                )
        return fallback
    # A heading stands on one line with the link to it, which a book does not have.
    if "heading-line" in classes:
        return render(node.children)
    # A name with a colon or another odd character is no element XHTML knows; keep what it holds.
    if not TAG_NAME_RE.match(tag):
        return render(node.children)
    if tag in OBSOLETE_TAGS and not now_svg:
        tag = OBSOLETE_TAGS[tag]
        if not tag:
            return render(node.children)
    # A page shows one tab at a time; a book has room for all of them, each under its label.
    if "code-tabs" in classes:
        labels = {el.attr("id"): _heading_text(el) for el in node.iter_elements() if el.attr("role") == "tab"}
        return "".join(
            f'<p class="code-tabs__label">{_xml_escape(labels.get(el.attr("aria-labelledby")) or "")}</p>'
            f"{render(el.children)}"
            for el in node.children
            if isinstance(el, Node) and el.attr("role") == "tabpanel"
        )

    if tag in EMBED_TAGS:
        # What an object holds is meant for readers that cannot show it.
        fallback = render(node.children) if tag == "object" else ""
        if fallback.strip():
            return fallback
        sources = (el for el in (node, *node.children) if isinstance(el, Node) and (el is node or el.tag == "source"))
        src = next((url.strip() for el in sources if (url := el.attr("src") or el.attr("data"))), "")
        video = YOUTUBE_EMBED_RE.match(src)
        return link_out(
            f"https://www.youtube.com/watch?v={video[1]}" if video else src,
            node.attr("title") or node.attr("aria-label") or "",
        )
    # The box around a frame keeps room for it. The link that takes its place needs none.
    frame_box = tag == "div" and any(isinstance(c, Node) and c.tag in EMBED_TAGS for c in node.children)

    # The attributes that name the file of an image. A drawing has an element of its own for images.
    src_attrs = ("src",) if tag == "img" else ("href", "xlink:href") if now_svg and tag == "image" else ()
    packed_src: str | None = None
    if src_attrs:
        raw_src = next((url.strip() for url in map(node.attr, src_attrs) if url), "")
        alt_text = " ".join((node.attr("alt") or "").split())
        parsed_src = _parse_url(raw_src)
        if not (parsed_src.scheme or parsed_src.netloc) or _is_same_origin(parsed_src, base_origin):
            packed_src = assets.add_image(raw_src, page_url_path, base_origin=base_origin)
            if packed_src is None:
                return _xml_escape(f"[{alt_text}]") if alt_text and tag == "img" else ""
        elif parsed_src.scheme != "data":
            return link_out(raw_src, alt_text) if tag == "img" else ""

    if tag == "style":
        # Only a drawing keeps its style sheet. The HTML parser hands it over as it is written.
        css = html.unescape(re.sub(r"<!\[CDATA\[|\]\]>", "", node.text_content()))
        node = dataclasses.replace(node, children=[_local_css(css)])

    attrs_out: list[tuple[str, str]] = []
    seen_attrs: set[str] = set()

    if tag == "img" and packed_src:
        # The reader on the site loads the image from there, not from the book.
        attrs_out.append(("data-src", _site_address(raw_src, packed_src, page_url_path, base_path)))
        seen_attrs.add("data-src")

    if tag == "svg" and node.attr("xmlns") is None:
        attrs_out.append(("xmlns", "http://www.w3.org/2000/svg"))
        seen_attrs.add("xmlns")
    elif tag == "math" and node.attr("xmlns") is None:
        attrs_out.append(("xmlns", "http://www.w3.org/1998/Math/MathML"))
        seen_attrs.add("xmlns")

    for raw_k, raw_v in node.attrs if now_svg or now_math else _book_attrs(node):
        k = SVG_ATTRS.get(raw_k, raw_k) if now_svg else raw_k
        if not XML_NAME_RE.match(k):
            continue
        if ":" in k:
            prefix = k.split(":", 1)[0]
            if prefix not in ("xml", "xmlns", "epub", "xlink"):
                continue
        if k.lower().startswith("on"):
            continue
        if frame_box and k == "style":
            continue
        if k in seen_attrs:
            continue

        val = k if raw_v is None else raw_v

        if k in src_attrs:
            val = packed_src or val
        elif k in ("href", "xlink:href") and tag in ("a", "area"):
            target = rewrite(val)
            if target is None:
                continue
            val = target
        elif k in ("href", "xlink:href") and now_svg and not val.strip().startswith("#"):
            # A part of another file, which the book does not hold.
            continue
        elif k == "style" and now_svg:
            val = _local_css(val)
        elif k == "id":
            # An id names one place. The first one wins, as in a browser.
            if val in ids or val.split() != [val]:
                continue
            ids.add(val)

        seen_attrs.add(k)
        attrs_out.append((k, val))

    if tag == "img":
        role_val = (node.attr("role") or "").strip().lower()
        decorative = (node.attr("aria-hidden") or "").strip().lower() == "true" or role_val in ("presentation", "none")
        if a11y_counts is not None:
            a11y_counts["visual"] += 1
        if "alt" not in seen_attrs:
            if a11y_counts is not None and not decorative:
                a11y_counts["missing_alt"] += 1
            attrs_out.append(("alt", ""))
    elif tag == "svg" and not in_svg:
        role_val = (node.attr("role") or "").strip().lower()
        decorative = (node.attr("aria-hidden") or "").strip().lower() == "true" or role_val in ("presentation", "none")
        if a11y_counts is not None:
            a11y_counts["visual"] += 1
            if not decorative:
                has_label = bool(
                    (node.attr("aria-label") or "").strip()
                    or (node.attr("aria-labelledby") or "").strip()
                    or any(
                        isinstance(child, Node) and child.tag == "title" and child.text_content().strip()
                        for child in node.children
                    )
                )
                if not has_label:
                    a11y_counts["missing_alt"] += 1

    if tag == "a" and "footnote-ref" in classes:
        if "epub:type" not in seen_attrs:
            attrs_out.append(("epub:type", "noteref"))
            seen_attrs.add("epub:type")
        if "role" not in seen_attrs:
            attrs_out.append(("role", "doc-noteref"))
            seen_attrs.add("role")
    elif tag == "a" and ({"footnote-backref", "citation-backref"} & classes):
        if "role" not in seen_attrs:
            attrs_out.append(("role", "doc-backlink"))
            seen_attrs.add("role")
    elif tag in ("div", "section") and "footnotes" in classes:
        if "epub:type" not in seen_attrs:
            attrs_out.append(("epub:type", "endnotes"))
            seen_attrs.add("epub:type")
        if "role" not in seen_attrs:
            attrs_out.append(("role", "doc-endnotes"))
            seen_attrs.add("role")
    elif tag in ("div", "section") and (node.attr("id") or "") == "refs" and (
        "csl-bib-body" in classes
        or any(
            child is not node
            and ("csl-entry" in child.classes() or (child.attr("id") or "").startswith("ref-"))
            for child in node.iter_elements()
        )
    ):
        if "epub:type" not in seen_attrs:
            attrs_out.append(("epub:type", "bibliography"))
            seen_attrs.add("epub:type")
        if "role" not in seen_attrs:
            attrs_out.append(("role", "doc-bibliography"))
            seen_attrs.add("role")
    elif (
        tag == "li"
        and in_footnotes
        and "fn:" in (node.attr("id") or "")  # It can have a prefix.
        and "epub:type" not in seen_attrs
    ):
        attrs_out.append(("epub:type", "endnote"))
        seen_attrs.add("epub:type")

    # Record h2 headings with IDs for chapter navigation
    if tag == "h2":
        hid = dict(attrs_out).get("id")
        if hid:
            htext = _heading_text(node)
            if htext:
                headings.append((hid, htext))

    attr_str = "".join(f' {k}="{_xml_escape(v, is_attr=True)}"' for k, v in attrs_out)
    if tag in VOID_ELEMENTS:
        return f"<{tag}{attr_str} />"

    if now_svg and tag == "foreignobject":
        # HTML again inside an SVG: every element has to say so.
        inner = render(
            (
                dataclasses.replace(child, attrs=[("xmlns", XHTML_NS), *child.attrs])
                if isinstance(child, Node) and child.tag not in ("math", "svg") and child.attr("xmlns") is None
                else child
                for child in node.children
            ),
            svg=False,
        )
    else:
        inner = render(node.children)
    if tag == "th" and not now_svg and not now_math and not _has_accessible_th_content(attrs_out, inner):
        tag = "td"
        attrs_out = [(k, v) for k, v in attrs_out if k not in ("scope", "abbr")]
        attr_str = "".join(f' {k}="{_xml_escape(v, is_attr=True)}"' for k, v in attrs_out)
    if now_svg:
        tag = SVG_TAGS.get(tag, tag)
    # On the web, a style sheet keeps line numbers apart from the code. Not every reader has one.
    gap = "  " if tag == "span" and "ln" in classes else ""
    return f"<{tag}{attr_str}>{inner}</{tag}>{gap}"


_XHTML_TAG_RE = re.compile(r"<[^>]+>")
_NONEMPTY_ALT_RE = re.compile(r"""<img\b[^>]*\balt\s*=\s*(?:"[^"]*\S[^"]*"|'[^']*\S[^']*')""", re.I)


def _has_accessible_th_content(attrs_out: list[tuple[str, str]], inner: str) -> bool:
    for k, v in attrs_out:
        if k in ("aria-label", "aria-labelledby", "title") and v.strip():
            return True
    if html.unescape(_XHTML_TAG_RE.sub("", inner)).strip():
        return True
    return bool(_NONEMPTY_ALT_RE.search(inner) or "<svg" in inner or "<math" in inner)


def _quote_path(path: str) -> str:
    return urllib.parse.quote(path, safe="/%:@!$&'()*+,;=~")


def _site_address(src: str, packed: str, page_url_path: str, base_path: str) -> str:
    """Return where the site keeps the packed file of an image, without the name of the server."""
    page_url = "http://site.invalid" + urllib.parse.quote(base_path + page_url_path)
    parsed = urllib.parse.urlparse(urllib.parse.urljoin(page_url, src))
    stem, ext = posixpath.splitext(parsed.path)
    packed_ext = posixpath.splitext(packed)[1]
    if ext.lower() != packed_ext:
        # The book holds the copy beside it, in a format that every e-reader shows.
        parsed = parsed._replace(path=stem + packed_ext, query="")
    return urllib.parse.urlunparse(parsed._replace(scheme="", netloc="", path=_quote_path(parsed.path), fragment=""))


def _rewrite_href(
    href: str,
    page_url_path: str,
    base_origin: str,
    chapter_map: dict[str, str],
    *,
    base_path: str = "",
    chapter_ids: dict[str, set[str]] | None = None,
) -> str | None:
    """Point a link at its chapter, or at the web when the book does not hold the page or that part of it.

    Returns None for a link that has no use in a book, such as a javascript: URL.
    """
    h = href.strip()
    if h in ("", "#"):
        return h
    page_url = (base_origin.rstrip("/") or "http://site.invalid") + urllib.parse.quote(base_path + page_url_path)
    try:
        parsed = urllib.parse.urlparse(urllib.parse.urljoin(page_url, h))
    except ValueError:
        return None
    if parsed.scheme not in LINK_SCHEMES:
        return None
    if _is_same_origin(parsed, page_url):
        chapter = chapter_map.get(_strip_base_path(_normalize_path(parsed.path), base_path))
        if chapter:
            ids = (chapter_ids or {}).get(chapter)
            if not parsed.fragment:
                return chapter
            if ids is None or parsed.fragment in ids or urllib.parse.unquote(parsed.fragment) in ids:
                return h if h.startswith("#") else f"{chapter}#{parsed.fragment}"
        if not base_origin:
            return chapter or h
    return urllib.parse.urlunparse(parsed._replace(path=_quote_path(parsed.path)))


def _normalize_iso_timestamp(raw: str) -> str:
    """Return a CCYY-MM-DDThh:mm:ssZ UTC timestamp required by EPUB 3 dcterms:modified."""
    cleaned = (raw or "").strip()
    if cleaned.endswith(("Z", "z")):
        cleaned = f"{cleaned[:-1]}+00:00"
    try:
        dt = datetime.datetime.fromisoformat(cleaned)
        if dt.tzinfo is not None:
            dt = dt.astimezone(datetime.timezone.utc)
    except (ValueError, OverflowError):
        return DEFAULT_MODIFIED_ISO
    # isoformat, unlike strftime, pads the year of Hugo's zero date to four digits.
    return dt.replace(tzinfo=None, microsecond=0).isoformat() + "Z"


def _extract_origin(canonical: str) -> str:
    if not canonical:
        return ""
    parsed = _parse_url(canonical)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return ""


@dataclasses.dataclass(frozen=True)
class ChapterA11y:
    has_mathml: bool = False
    visual_count: int = 0
    missing_alt_count: int = 0


def _render_chapter_xhtml(
    article: ArticleData,
    *,
    chapter_filename: str,
    base_origin: str,
    base_path: str = "",
    chapter_map: dict[str, str],
    chapter_ids: dict[str, set[str]],
    assets: AssetRegistry,
) -> tuple[str, list[tuple[str, str]], str, set[str], ChapterA11y]:
    """Return the chapter, its headings for the contents, its manifest properties, its ids, and a11y signals."""
    headings: list[tuple[str, str]] = []
    ids: set[str] = set()
    a11y_counts = {"visual": 0, "missing_alt": 0}
    body_inner = "".join(
        _serialize_xhtml_node(
            child,
            page_url_path=article.url_path,
            base_origin=base_origin,
            base_path=base_path,
            chapter_map=chapter_map,
            chapter_ids=chapter_ids,
            assets=assets,
            headings=headings,
            ids=ids,
            a11y_counts=a11y_counts,
        )
        for child in article.body_node.children
    )

    meta_parts: list[str] = []
    if article.authors:
        meta_parts.append(", ".join(article.authors))
    if article.published:
        meta_parts.append(article.published[:10])
    meta_html = (
        f'<p class="chapter-meta">{_xml_escape(" · ".join(meta_parts))}</p>'
        if meta_parts
        else ""
    )
    # The address comes first, because the reader of the site takes the first link for the one to the article. A book can
    # have chapters with different licenses, so each of them names its own.
    source_parts = [
        f'<a{rel} href="{_xml_escape(url, is_attr=True)}">{_xml_escape(name)}</a>'
        for rel, url, name in (
            ("", article.canonical, article.canonical),
            (' rel="license"', article.license, article.license_name),
        )
        if url
    ]
    source_html = f'<p class="chapter-meta">{" · ".join(source_parts)}</p>' if source_parts else ""

    xhtml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<!DOCTYPE html>\n'
        f'<html xmlns="{XHTML_NS}" xmlns:epub="http://www.idpf.org/2007/ops" '
        f'xmlns:xlink="http://www.w3.org/1999/xlink" '
        f'xml:lang="{_xml_escape(article.language, is_attr=True)}" '
        f'lang="{_xml_escape(article.language, is_attr=True)}">\n'
        "<head>\n"
        '  <meta charset="UTF-8" />\n'
        f"  <title>{_xml_escape(article.title)}</title>\n"
        '  <link rel="stylesheet" type="text/css" href="style.css" />\n'
        "</head>\n"
        "<body>\n"
        f'  <section epub:type="chapter" role="doc-chapter" aria-label="{_xml_escape(article.title, is_attr=True)}">\n'
        "    <article>\n"
        '      <header class="chapter-header">\n'
        f"        <h1>{_xml_escape(article.title)}</h1>\n"
        f"        {meta_html}\n"
        f"        {source_html}\n"
        "      </header>\n"
        f'      <div class="chapter-body">{body_inner}</div>\n'
        "    </article>\n"
        "  </section>\n"
        "</body>\n"
        "</html>\n"
    )
    try:
        parsed_root = ET.fromstring(xhtml.encode("utf-8"))
    except ET.ParseError as exc:
        raise ValueError(f"Generated invalid XHTML for {chapter_filename} ({article.url_path}): {exc}") from exc
    has_mathml = parsed_root.find(".//{http://www.w3.org/1998/Math/MathML}math") is not None
    chapter_props: list[str] = []
    if has_mathml:
        chapter_props.append("mathml")
    if parsed_root.find(".//{http://www.w3.org/2000/svg}svg") is not None:
        chapter_props.append("svg")
    return (
        xhtml,
        headings,
        " ".join(chapter_props),
        ids,
        ChapterA11y(
            has_mathml=has_mathml,
            visual_count=a11y_counts["visual"],
            missing_alt_count=a11y_counts["missing_alt"],
        ),
    )


def _render_cover_xhtml(book_title: str, language: str, picture: str) -> str:
    cover = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        "<!DOCTYPE html>\n"
        f'<html xmlns="{XHTML_NS}" xmlns:epub="http://www.idpf.org/2007/ops" '
        f'xml:lang="{_xml_escape(language, is_attr=True)}" '
        f'lang="{_xml_escape(language, is_attr=True)}">\n'
        "<head>\n"
        '  <meta charset="UTF-8" />\n'
        f"  <title>{_xml_escape(book_title)}</title>\n"
        '  <link rel="stylesheet" type="text/css" href="style.css" />\n'
        "</head>\n"
        '<body class="cover" epub:type="cover">\n'
        f'  <img role="doc-cover" src="{_xml_escape(picture, is_attr=True)}" '
        f'alt="Cover of {_xml_escape(book_title, is_attr=True)}" />\n'
        "</body>\n"
        "</html>\n"
    )
    ET.fromstring(cover.encode("utf-8"))
    return cover


def _render_nav_xhtml(
    book_title: str,
    language: str,
    chapters: list[tuple[str, str, list[tuple[str, str]]]],
    *,
    has_cover: bool = False,
) -> str:
    items: list[str] = []
    for filename, title, headings in chapters:
        sub = ""
        if headings:
            sub_items = "".join(
                f'<li><a href="{_xml_escape(filename, is_attr=True)}#{_xml_escape(hid, is_attr=True)}">'
                f"{_xml_escape(htitle)}</a></li>"
                for hid, htitle in headings
            )
            sub = f"\n          <ol>{sub_items}</ol>"
        items.append(
            f'        <li><a href="{_xml_escape(filename, is_attr=True)}">{_xml_escape(title)}</a>{sub}</li>'
        )
    # No landmark for the contents: they are not in the spine, so no link may lead to them.
    landmarks = ""
    if chapters:
        first_chapter = _xml_escape(chapters[0][0], is_attr=True)
        cover = '      <li><a epub:type="cover" href="cover.xhtml">Cover</a></li>\n' if has_cover else ""
        landmarks = (
            '  <nav epub:type="landmarks" hidden="">\n'
            "    <h2>Landmarks</h2>\n"
            "    <ol>\n"
            f"{cover}"
            f'      <li><a epub:type="bodymatter" href="{first_chapter}">Start of Content</a></li>\n'
            "    </ol>\n"
            "  </nav>\n"
        )
    nav = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        "<!DOCTYPE html>\n"
        f'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" '
        f'xml:lang="{_xml_escape(language, is_attr=True)}" '
        f'lang="{_xml_escape(language, is_attr=True)}">\n'
        "<head>\n"
        '  <meta charset="UTF-8" />\n'
        f"  <title>{_xml_escape(book_title)} — Contents</title>\n"
        '  <link rel="stylesheet" type="text/css" href="style.css" />\n'
        "</head>\n"
        "<body>\n"
        '  <nav epub:type="toc" role="doc-toc" id="toc" aria-labelledby="toc-heading">\n'
        '    <h1 id="toc-heading">Table of Contents</h1>\n'
        "    <ol>\n"
        + "\n".join(items)
        + "\n    </ol>\n"
        "  </nav>\n"
        + landmarks
        + "</body>\n"
        "</html>\n"
    )
    ET.fromstring(nav.encode("utf-8"))
    return nav


def _render_toc_ncx(
    *,
    book_id: str,
    book_title: str,
    chapters: list[tuple[str, str, list[tuple[str, str]]]],
) -> str:
    has_subheadings = any(headings for _, _, headings in chapters)
    depth = 2 if has_subheadings else 1
    play_order = 0
    nav_points: list[str] = []

    for filename, title, headings in chapters:
        play_order += 1
        ch_order = play_order
        sub_points: list[str] = []
        for hid, htitle in headings:
            play_order += 1
            sub_points.append(
                f'      <navPoint id="navPoint-{play_order}" playOrder="{play_order}">\n'
                f"        <navLabel><text>{_xml_escape(htitle)}</text></navLabel>\n"
                f'        <content src="{_xml_escape(filename, is_attr=True)}#{_xml_escape(hid, is_attr=True)}" />\n'
                "      </navPoint>"
            )
        nested = ("\n" + "\n".join(sub_points)) if sub_points else ""
        nav_points.append(
            f'    <navPoint id="navPoint-{ch_order}" playOrder="{ch_order}">\n'
            f"      <navLabel><text>{_xml_escape(title)}</text></navLabel>\n"
            f'      <content src="{_xml_escape(filename, is_attr=True)}" />{nested}\n'
            "    </navPoint>"
        )

    ncx = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n'
        "  <head>\n"
        f'    <meta name="dtb:uid" content="{_xml_escape(book_id, is_attr=True)}" />\n'
        f'    <meta name="dtb:depth" content="{depth}" />\n'
        '    <meta name="dtb:totalPageCount" content="0" />\n'
        '    <meta name="dtb:maxPageNumber" content="0" />\n'
        "  </head>\n"
        "  <docTitle>\n"
        f"    <text>{_xml_escape(book_title)}</text>\n"
        "  </docTitle>\n"
        "  <navMap>\n"
        + "\n".join(nav_points)
        + "\n  </navMap>\n"
        "</ncx>\n"
    )
    ET.fromstring(ncx.encode("utf-8"))
    return ncx


def _render_a11y_metadata(a11y: ChapterA11y, *, has_cover: bool) -> str:
    """Emit factual EPUB Accessibility 1.1 discovery metadata derived from the built chapters."""
    has_visual = a11y.visual_count > 0 or has_cover
    missing_alt = a11y.missing_alt_count
    lines = ['    <meta property="schema:accessMode">textual</meta>']
    if has_visual:
        lines.append('    <meta property="schema:accessMode">visual</meta>')

    if not has_visual or missing_alt == 0:
        lines.append('    <meta property="schema:accessModeSufficient">textual</meta>')
    if has_visual:
        lines.append('    <meta property="schema:accessModeSufficient">textual,visual</meta>')

    features = [
        "displayTransformability",
        "readingOrder",
        "structuralNavigation",
        "tableOfContents",
    ]
    if a11y.has_mathml:
        features.append("MathML")
    if has_visual and missing_alt == 0:
        features.append("alternativeText")
    for feat in features:
        lines.append(f'    <meta property="schema:accessibilityFeature">{feat}</meta>')

    lines.append('    <meta property="schema:accessibilityHazard">none</meta>')

    summary_parts = [
        "Reflowable EPUB 3 with structured headings, table of contents, and logical reading order."
    ]
    if a11y.has_mathml:
        summary_parts.append("Mathematical notation is encoded as MathML.")
    if has_visual and missing_alt == 0:
        summary_parts.append("All images include alternative text or are marked decorative.")
    elif missing_alt > 0:
        noun = "visual element lacks" if missing_alt == 1 else "visual elements lack"
        summary_parts.append(f"{missing_alt} {noun} alternative text.")
    summary = " ".join(summary_parts)
    lines.append(f'    <meta property="schema:accessibilitySummary">{_xml_escape(summary)}</meta>')
    return "\n" + "\n".join(lines)


def _render_content_opf(
    *,
    book_id: str,
    book_title: str,
    authors: list[str],
    language: str,
    description: str,
    licenses: list[str],
    modified_iso: str,
    chapters: list[tuple[str, str, str]],
    assets: list[BundledAsset],
    cover: str = "",
    a11y: ChapterA11y | None = None,
) -> str:
    creators = "\n".join(f"    <dc:creator>{_xml_escape(a)}</dc:creator>" for a in authors)
    desc_tag = f"\n    <dc:description>{_xml_escape(description)}</dc:description>" if description else ""
    rights = "".join(f"\n    <dc:rights>{_xml_escape(url)}</dc:rights>" for url in licenses)
    manifest_items = [
        '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />',
        '    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml" />',
        '    <item id="css" href="style.css" media-type="text/css" />',
    ]
    spine_items: list[str] = []
    for item_id, filename, properties in chapters:
        props_attr = f' properties="{_xml_escape(properties, is_attr=True)}"' if properties else ""
        manifest_items.append(
            f'    <item id="{item_id}" href="{_xml_escape(filename, is_attr=True)}" '
            f'media-type="application/xhtml+xml"{props_attr} />'
        )
        spine_items.append(f'    <itemref idref="{item_id}" />')
    cover_tag = ""
    if cover:
        # E-readers have their own way to show a cover, so this page is not a part of what they turn through.
        manifest_items.append('    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml" />')
        spine_items.insert(0, '    <itemref idref="cover" linear="no" />')
    for asset in assets:
        href = asset.zip_path.removeprefix("OEBPS/")
        props_attr = ""
        if href == cover:
            props_attr = ' properties="cover-image"'
            cover_tag = f'\n    <meta name="cover" content="{asset.item_id}" />'  # This is how EPUB 2 names it.
        manifest_items.append(
            f'    <item id="{asset.item_id}" href="{_xml_escape(href, is_attr=True)}" '
            f'media-type="{_xml_escape(asset.media_type, is_attr=True)}"{props_attr} />'
        )
    a11y_meta = _render_a11y_metadata(a11y or ChapterA11y(), has_cover=bool(cover))

    opf = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" '
        f'xml:lang="{_xml_escape(language, is_attr=True)}">\n'
        '  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n'
        f'    <dc:identifier id="pub-id">{_xml_escape(book_id)}</dc:identifier>\n'
        f"    <dc:title>{_xml_escape(book_title)}</dc:title>\n"
        f"{creators}\n"
        f"    <dc:language>{_xml_escape(language)}</dc:language>{desc_tag}{rights}\n"
        f'    <meta property="dcterms:modified">{_xml_escape(modified_iso)}</meta>{cover_tag}{a11y_meta}\n'
        "  </metadata>\n"
        "  <manifest>\n"
        + "\n".join(manifest_items)
        + "\n  </manifest>\n"
        '  <spine toc="ncx">\n'
        + "\n".join(spine_items)
        + "\n  </spine>\n"
        "</package>\n"
    )
    ET.fromstring(opf.encode("utf-8"))
    return opf


CONTAINER_XML = """\
<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
"""


def _zip_info(path: str, date_time: tuple[int, int, int, int, int, int], compress_type: int) -> zipfile.ZipInfo:
    zi = zipfile.ZipInfo(filename=path, date_time=date_time)
    zi.compress_type = compress_type
    zi.external_attr = 0o644 << 16
    return zi


def build_epub(
    site_root: Path,
    article_paths: list[str],
    out_path: Path,
    *,
    book_title: str | None = None,
    book_description: str | None = None,
    cover: str = "",
    base_path: str = "",
) -> Path:
    if not article_paths:
        raise ValueError("At least one article path is required")

    norm_base = _normalize_base_path(base_path)
    found = (extract_article(site_root, p, base_path=norm_base) for p in article_paths)
    articles = list({a.url_path: a for a in found}.values())
    base_origin = next((_extract_origin(a.canonical) for a in articles if a.canonical), "")
    title = book_title or articles[0].title
    description = book_description if book_description is not None else articles[0].description
    language = articles[0].language or "en"

    authors: list[str] = []
    for art in articles:
        for a in art.authors:
            if a not in authors:
                authors.append(a)

    chapter_map = {art.url_path: f"ch{i:02d}.xhtml" for i, art in enumerate(articles, start=1)}
    assets = AssetRegistry(site_root, base_path=norm_base)
    chapter_ids: dict[str, set[str]] = {}

    def render(art: ArticleData) -> tuple[str, list[tuple[str, str]], str, set[str], ChapterA11y]:
        return _render_chapter_xhtml(
            art,
            chapter_filename=chapter_map[art.url_path],
            base_origin=base_origin,
            base_path=norm_base,
            chapter_map=chapter_map,
            chapter_ids=chapter_ids,
            assets=assets,
        )

    # A link can lead into any chapter, so a first round finds out which ids there are.
    chapter_ids.update({chapter_map[art.url_path]: render(art)[3] for art in articles})
    chapter_payloads: list[tuple[str, str, str, str, list[tuple[str, str]], str]] = []
    book_has_mathml = False
    book_visuals = 0
    book_missing_alt = 0
    for i, art in enumerate(articles, start=1):
        xhtml, headings, props, _, ch_a11y = render(art)
        chapter_payloads.append((f"ch{i:02d}", chapter_map[art.url_path], art.title, xhtml, headings, props))
        book_has_mathml = book_has_mathml or ch_a11y.has_mathml
        book_visuals += ch_a11y.visual_count
        book_missing_alt += ch_a11y.missing_alt_count
    cover_href = _add_cover(assets, cover, base_origin) if cover else ""
    book_a11y = ChapterA11y(
        has_mathml=book_has_mathml,
        visual_count=book_visuals,
        missing_alt_count=book_missing_alt,
    )

    latest_mod = max((_normalize_iso_timestamp(a.modified) for a in articles), default=_normalize_iso_timestamp(""))
    book_id_seed = "|".join([base_origin, title, *(a.url_path for a in articles)])
    book_id = f"urn:sha256:{hashlib.sha256(book_id_seed.encode('utf-8')).hexdigest()[:32]}"

    toc_chapters = [(fname, ctitle, heads) for _, fname, ctitle, _, heads, _ in chapter_payloads]
    nav_xhtml = _render_nav_xhtml(title, language, toc_chapters, has_cover=bool(cover_href))
    toc_ncx = _render_toc_ncx(book_id=book_id, book_title=title, chapters=toc_chapters)
    content_opf = _render_content_opf(
        book_id=book_id,
        book_title=title,
        authors=authors,
        language=language,
        description=description,
        licenses=list(dict.fromkeys(a.license for a in articles if a.license)),
        modified_iso=latest_mod,
        chapters=[(cid, fname, props) for cid, fname, _, _, _, props in chapter_payloads],
        assets=assets.assets,
        cover=cover_href,
        a11y=book_a11y,
    )

    # ZIP dates start in 1980. The timestamps all have one format, so they sort as text.
    zip_stamp = datetime.datetime.fromisoformat(max(latest_mod, DEFAULT_MODIFIED_ISO)[:-1])
    zip_dt = zip_stamp.timetuple()[:6]

    out_path.parent.mkdir(parents=True, exist_ok=True)
    # Readers never see a half-written book: the file gets its name once it is complete.
    part_path = out_path.with_name(out_path.name + ".part")
    try:
        with zipfile.ZipFile(part_path, "w") as zf:
            # EPUB 3 spec: mimetype MUST be the first entry and MUST be uncompressed (ZIP_STORED)
            zf.writestr(_zip_info("mimetype", zip_dt, zipfile.ZIP_STORED), b"application/epub+zip")
            zf.writestr(
                _zip_info("META-INF/container.xml", zip_dt, zipfile.ZIP_DEFLATED), CONTAINER_XML.encode("utf-8")
            )
            zf.writestr(_zip_info("OEBPS/content.opf", zip_dt, zipfile.ZIP_DEFLATED), content_opf.encode("utf-8"))
            zf.writestr(_zip_info("OEBPS/nav.xhtml", zip_dt, zipfile.ZIP_DEFLATED), nav_xhtml.encode("utf-8"))
            zf.writestr(_zip_info("OEBPS/toc.ncx", zip_dt, zipfile.ZIP_DEFLATED), toc_ncx.encode("utf-8"))
            zf.writestr(_zip_info("OEBPS/style.css", zip_dt, zipfile.ZIP_DEFLATED), EINK_CSS.encode("utf-8"))
            for _, fname, _, xhtml, _, _ in chapter_payloads:
                zf.writestr(_zip_info(f"OEBPS/{fname}", zip_dt, zipfile.ZIP_DEFLATED), xhtml.encode("utf-8"))
            # The reader of the site stops the download after the last chapter, so everything else comes after that.
            if cover_href:
                cover_xhtml = _render_cover_xhtml(title, language, cover_href)
                zf.writestr(_zip_info("OEBPS/cover.xhtml", zip_dt, zipfile.ZIP_DEFLATED), cover_xhtml.encode("utf-8"))
            for asset in assets.assets:
                zf.writestr(_zip_info(asset.zip_path, zip_dt, zipfile.ZIP_DEFLATED), asset.data)
        part_path.replace(out_path)
    finally:
        part_path.unlink(missing_ok=True)

    return out_path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Export Hugo-rendered articles or series to EPUB 3.")
    parser.add_argument("--site", type=Path, default=Path("public"), help="Built Hugo public/ directory")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--post", help="Site-relative post URL path (e.g. /posts/example-post/)")
    group.add_argument("--slug", help="Post slug under /posts/<slug>/")
    group.add_argument("--series", help="Series slug under /series/<slug>/")
    group.add_argument("--all-series", action="store_true", help="Export every series under /series/")
    parser.add_argument("--out", type=Path, help="Output .epub file path (for --post/--slug/--series)")
    parser.add_argument("--out-dir", type=Path, default=Path("epub"), help="Output directory (for --all-series or default)")
    parser.add_argument("--base-path", default="", help="Optional site baseURL subpath prefix (e.g. /blog)")
    args = parser.parse_args(argv)

    site_root = args.site
    if not site_root.is_dir():
        print(f"Site directory not found: {site_root}", file=sys.stderr)
        return 2

    base_path = _normalize_base_path(args.base_path)

    def export(dest: Path, *, series: str = "", post: str = "") -> bool:
        try:
            title, parts = discover_series(site_root, series, base_path=base_path) if series else (None, [post])
            description = find_description(site_root, series, base_path=base_path) if series else None
            cover = find_cover(site_root, series, base_path=base_path) if series else ""
            build_epub(
                site_root, parts, dest, book_title=title, book_description=description, cover=cover, base_path=base_path
            )
        except (OSError, ValueError) as exc:
            print(f"Could not write {dest}: {exc}", file=sys.stderr)
            return False
        print(f"Wrote {dest} ({len(parts)} {'chapter' if len(parts) == 1 else 'chapters'})")
        return True

    if args.all_series:
        # A list, so that one broken series does not keep the others from being written.
        done = [export(args.out_dir / _series_filename(slug), series=slug) for slug in list_all_series(site_root)]
        return 0 if all(done) else 1

    if args.series:
        dest = args.out or args.out_dir / _series_filename(args.series.strip("/"))
        return 0 if export(dest, series=args.series) else 1

    post_path = args.post or f"/posts/{args.slug.strip('/')}/"
    slug_name = _safe_filename_slug(_strip_base_path(_normalize_path(post_path), base_path).strip("/").split("/")[-1] or "article")
    return 0 if export(args.out or args.out_dir / f"{slug_name}.epub", post=post_path) else 1


if __name__ == "__main__":
    raise SystemExit(main())
