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
        "style",
        "noscript",
        "template",
        "form",
        "button",
        "input",
        "select",
        "textarea",
        "dialog",
        "source",
    }
)

DROP_CLASSES = frozenset(
    {
        "copy-code-button",
        "copy-button",
        "post-series-bottom",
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
        "article-contents",
        "shortcuts-dialog",
        "archive-filter",
        "archive-filter__empty",
        "lightbox-dialog",
        "lightbox",
        "post-freshness",
    }
)

HEADING_ANCHOR_CLASSES = frozenset({"heading-anchor", "hanchor"})
DEFAULT_MODIFIED_ISO = "1980-01-01T00:00:00Z"
LINK_SCHEMES = frozenset({"http", "https", "mailto", "tel"})
YOUTUBE_EMBED_RE = re.compile(r"(?:https?:)?//www\.youtube(?:-nocookie)?\.com/embed/([\w-]+)")

XHTML_NS = "http://www.w3.org/1999/xhtml"
XML_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9._:-]*$")
TAG_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9._-]*$")

# The HTML attributes a book can use, besides aria-* and data-*. XHTML allows no unknown ones, such
# as the entry-spacing of a Pandoc bibliography, and no obsolete ones, such as align.
BOOK_ATTRS = frozenset(
    "abbr about alt cite class colspan content controls coords data datatype datetime default dir headers height high "
    "href hreflang id itemid itemprop itemref itemscope itemtype kind label lang loop low max media min muted name "
    "open optimum poster prefix preload property rel resource rev reversed role rowspan scope shape span src srclang "
    "start style tabindex target title translate type typeof usemap value vocab width xmlns".split()
)
SIZED_TAGS = frozenset({"canvas", "embed", "img", "object", "video"})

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
    "td": (frozenset({"td", "th"}), frozenset({"table", "tr"})),
    "th": (frozenset({"td", "th"}), frozenset({"table", "tr"})),
    "tr": (frozenset({"caption", "colgroup", "tr"}), frozenset({"table"})),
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
  color: #777;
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
        t = tag.lower()
        if t in P_ENDING_TAGS:
            self._end_open(frozenset({"p"}), P_SCOPE)
        if t in IMPLIED_END_TAGS:
            self._end_open(*IMPLIED_END_TAGS[t])
        node = Node(t, list(attrs))
        self._stack[-1].children.append(node)
        if t not in VOID_ELEMENTS:
            self._stack.append(node)

    def _end_open(self, tags: frozenset[str], scope: frozenset[str]) -> None:
        """End the nearest open element named in tags, unless one named in scope comes first."""
        for idx in range(len(self._stack) - 1, 0, -1):
            if self._stack[idx].tag in tags:
                del self._stack[idx:]
                return
            if self._stack[idx].tag in scope:
                return

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        node = Node(t, list(attrs))
        self._stack[-1].children.append(node)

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
        elif child.tag not in DROP_TAGS and not (child.classes() & HEADING_ANCHOR_CLASSES):
            _collect_heading_text(child, parts)


def _heading_text(node: Node) -> str:
    parts: list[str] = []
    _collect_heading_text(node, parts)
    return " ".join("".join(parts).split())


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
    """Safely map a site-relative URL path to a file inside site_root."""
    raw = urllib.parse.unquote(url_path).split("#", 1)[0].split("?", 1)[0]
    parts = [part for part in raw.lstrip("/").split("/") if part]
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
        language=language,
        body_node=body,
    )


def _safe_filename_slug(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._+-]+", "-", raw.strip()).strip(".-")
    cleaned = re.sub(r"\.{2,}", ".", cleaned)
    cleaned = re.sub(r"-{2,}", "-", cleaned)
    return cleaned or "book"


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


def discover_series(site_root: Path, series_query: str, *, base_path: str = "") -> tuple[str, list[str]]:
    """Read a built /series/<slug>/index.html page by slug or title."""
    cleaned = series_query.strip("/")
    series_path = f"/series/{cleaned}/"
    try:
        html_file = resolve_site_file(site_root, series_path)
    except ValueError:
        html_file = None
    if html_file is not None and html_file.is_file():
        return _read_series_page(html_file, cleaned, base_path=base_path)

    needle = " ".join(series_query.split()).casefold()
    for slug in list_all_series(site_root):
        cand = site_root / "series" / slug / "index.html"
        if not cand.is_file():
            continue
        try:
            title, parts = _read_series_page(cand, slug, base_path=base_path)
        except ValueError:
            continue
        if slug.casefold() == needle or title.casefold() == needle:
            return title, parts

    raise FileNotFoundError(f"Series not found for {series_query!r} under {site_root / 'series'}")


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


@dataclasses.dataclass
class BundledAsset:
    zip_path: str
    item_id: str
    media_type: str
    data: bytes


class AssetRegistry:
    def __init__(self, site_root: Path, *, base_path: str = "") -> None:
        self.site_root = site_root
        self.base_path = _normalize_base_path(base_path)
        self._by_source: dict[Path, BundledAsset] = {}
        self.assets: list[BundledAsset] = []

    def add_image(self, src: str, page_url_path: str, base_origin: str = "") -> str | None:
        parsed = urllib.parse.urlparse(src.strip())
        if parsed.scheme or parsed.netloc:
            if not _is_same_origin(parsed, base_origin):
                return None
        raw_path = parsed.path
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

        if fs_path in self._by_source:
            return self._by_source[fs_path].zip_path.removeprefix("OEBPS/")
        media_type = IMAGE_MIME_TYPES.get(ext) or mimetypes.guess_type(fs_path.name)[0] or ""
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
        stem = re.sub(r"[^A-Za-z0-9._-]+", "-", fs_path.stem).strip("-") or "img"
        rel_href = f"images/{stem}-{digest}{ext}"
        item_id = f"img-{len(self.assets) + 1:04d}"
        asset = BundledAsset(
            zip_path=f"OEBPS/{rel_href}",
            item_id=item_id,
            media_type=media_type,
            data=data,
        )
        self._by_source[fs_path] = asset
        self.assets.append(asset)
        return rel_href


def _book_attrs(node: Node) -> list[tuple[str, str | None]]:
    """Return the attributes that XHTML allows on an HTML element."""
    attrs: list[tuple[str, str | None]] = []
    styles: list[str] = []
    for name, value in node.attrs:
        k = name.lower()
        if k in ("height", "width") and not (node.tag in SIZED_TAGS and re.fullmatch(r"[0-9]+", value or "")):
            # Only media have a size, and only in whole pixels. Any other width is a style.
            width = re.fullmatch(r"\s*([0-9]+(?:\.[0-9]+)?)(%|px)?\s*", value or "")
            if width and k == "width":
                styles.insert(0, f"width: {width[1]}{width[2] or 'px'}")
        elif k == "style":
            styles.append(value or "")
        elif k in BOOK_ATTRS or ":" in k or k.startswith(("aria-", "data-")):
            attrs.append((k, value))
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
    assets: AssetRegistry,
    headings: list[tuple[str, str]],
    in_svg: bool = False,
    in_math: bool = False,
    in_footnotes: bool = False,
    in_link: bool = False,
) -> str:
    if isinstance(node, str):
        return _xml_escape(node, is_attr=False)

    tag = node.tag
    classes = node.classes()
    if tag in DROP_TAGS and not (in_svg and tag == "style"):
        return ""
    if classes & DROP_CLASSES:
        return ""
    # Skip hidden UI chrome and native HTML Popover elements ([popover], [hidden])
    if node.has_attr("hidden") or node.has_attr("popover"):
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
                assets=assets,
                headings=headings,
                in_svg=svg,
                in_math=now_math,
                in_footnotes=now_footnotes,
                in_link=in_link or tag == "a",
            )
            for child in children
        )

    def link_out(url: str, text: str) -> str:
        """Link to what a book may not hold: an image from another site, or a page in a frame."""
        text = " ".join(text.split())
        target = None if in_link else _rewrite_href(url, page_url_path, base_origin, chapter_map, base_path=base_path)
        if not target:
            return _xml_escape(f"[{text}]") if text else ""
        return f'<a href="{_xml_escape(target, is_attr=True)}">{_xml_escape(text or target)}</a>'

    # Unwrap <picture>: drop <source> candidates and keep the raster fallback <img>
    if tag == "picture":
        return render(c for c in node.children if isinstance(c, Node) or c.strip())
    # A name with a colon or another odd character is no element XHTML knows; keep what it holds.
    if not TAG_NAME_RE.match(tag):
        return render(node.children)
    # A page shows one tab at a time; a book has room for all of them, each under its label.
    if "code-tabs" in classes:
        labels = {el.attr("id"): _heading_text(el) for el in node.iter_elements() if el.attr("role") == "tab"}
        return "".join(
            f'<p class="code-tabs__label">{_xml_escape(labels.get(el.attr("aria-labelledby")) or "")}</p>'
            f"{render(el.children)}"
            for el in node.iter_elements()
            if el.attr("role") == "tabpanel"
        )

    if tag == "iframe":
        src = (node.attr("src") or "").strip()
        video = YOUTUBE_EMBED_RE.match(src)
        return link_out(f"https://www.youtube.com/watch?v={video[1]}" if video else src, node.attr("title") or "")
    # The box around a frame keeps room for it. The link that takes its place needs none.
    frame_box = tag == "div" and any(isinstance(c, Node) and c.tag == "iframe" for c in node.children)

    rewritten_img_src: str | None = None
    if tag == "img":
        raw_src = (node.attr("src") or "").strip()
        parsed_src = urllib.parse.urlparse(raw_src)
        is_local = ((not parsed_src.scheme) and (not parsed_src.netloc)) or _is_same_origin(
            parsed_src, base_origin
        )
        if is_local:
            rewritten_img_src = (
                assets.add_image(raw_src, page_url_path, base_origin=base_origin)
                if raw_src
                else None
            )
            if rewritten_img_src is None:
                alt_text = " ".join((node.attr("alt") or "").split())
                return _xml_escape(f"[{alt_text}]", is_attr=False) if alt_text else ""
        elif parsed_src.scheme != "data":
            return link_out(raw_src, node.attr("alt") or "")

    attrs_out: list[tuple[str, str]] = []
    seen_attrs: set[str] = set()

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

        if tag == "img" and k == "src":
            if rewritten_img_src is not None:
                val = rewritten_img_src
        elif tag == "a" and k == "href":
            target = _rewrite_href(val, page_url_path, base_origin, chapter_map, base_path=base_path)
            if target is None:
                continue
            val = target

        seen_attrs.add(k)
        attrs_out.append((k, val))

    if tag == "img" and "alt" not in seen_attrs:
        attrs_out.append(("alt", ""))

    if tag == "a" and "footnote-ref" in classes and "epub:type" not in seen_attrs:
        attrs_out.append(("epub:type", "noteref"))
        seen_attrs.add("epub:type")
    elif (
        tag == "li"
        and in_footnotes
        and (node.attr("id") or "").startswith("fn:")
        and "epub:type" not in seen_attrs
    ):
        attrs_out.append(("epub:type", "footnote"))
        seen_attrs.add("epub:type")

    # Record h2 headings with IDs for chapter navigation
    if tag == "h2":
        hid = node.attr("id")
        if hid and all(hid != seen for seen, _ in headings):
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
                if isinstance(child, Node) and child.attr("xmlns") is None
                else child
                for child in node.children
            ),
            svg=False,
        )
    else:
        inner = render(node.children)
    if now_svg:
        tag = SVG_TAGS.get(tag, tag)
    # On the web, a style sheet keeps line numbers apart from the code. Not every reader has one.
    gap = "  " if tag == "span" and "ln" in classes else ""
    return f"<{tag}{attr_str}>{inner}</{tag}>{gap}"


def _rewrite_href(
    href: str,
    page_url_path: str,
    base_origin: str,
    chapter_map: dict[str, str],
    *,
    base_path: str = "",
) -> str | None:
    """Point a link at its chapter, or at the web when the book does not hold the page.

    Returns None for a link that has no use in a book, such as a javascript: URL.
    """
    h = href.strip()
    if not h or h.startswith("#"):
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
            return chapter + (f"#{parsed.fragment}" if parsed.fragment else "")
        if not base_origin:
            return h
    return urllib.parse.urlunparse(parsed._replace(path=urllib.parse.quote(parsed.path, safe="/%:@!$&'()*+,;=~")))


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
    parsed = urllib.parse.urlparse(canonical)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return ""


def _render_chapter_xhtml(
    article: ArticleData,
    *,
    chapter_filename: str,
    base_origin: str,
    base_path: str = "",
    chapter_map: dict[str, str],
    assets: AssetRegistry,
) -> tuple[str, list[tuple[str, str]], str]:
    headings: list[tuple[str, str]] = []
    body_inner = "".join(
        _serialize_xhtml_node(
            child,
            page_url_path=article.url_path,
            base_origin=base_origin,
            base_path=base_path,
            chapter_map=chapter_map,
            assets=assets,
            headings=headings,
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
    source_html = (
        f'<p class="chapter-meta"><a href="{_xml_escape(article.canonical, is_attr=True)}">'
        f'{_xml_escape(article.canonical)}</a></p>'
        if article.canonical
        else ""
    )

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
        '  <article epub:type="chapter">\n'
        '    <header class="chapter-header">\n'
        f"      <h1>{_xml_escape(article.title)}</h1>\n"
        f"      {meta_html}\n"
        f"      {source_html}\n"
        "    </header>\n"
        f'    <div class="chapter-body">{body_inner}</div>\n'
        "  </article>\n"
        "</body>\n"
        "</html>\n"
    )
    try:
        parsed_root = ET.fromstring(xhtml.encode("utf-8"))
    except ET.ParseError as exc:
        raise ValueError(f"Generated invalid XHTML for {chapter_filename} ({article.url_path}): {exc}") from exc
    chapter_props: list[str] = []
    if parsed_root.find(".//{http://www.w3.org/1998/Math/MathML}math") is not None:
        chapter_props.append("mathml")
    if parsed_root.find(".//{http://www.w3.org/2000/svg}svg") is not None:
        chapter_props.append("svg")
    return xhtml, headings, " ".join(chapter_props)


def _render_nav_xhtml(
    book_title: str,
    language: str,
    chapters: list[tuple[str, str, list[tuple[str, str]]]],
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
    landmarks = ""
    if chapters:
        first_chapter = _xml_escape(chapters[0][0], is_attr=True)
        landmarks = (
            '  <nav epub:type="landmarks" hidden="">\n'
            "    <h2>Landmarks</h2>\n"
            "    <ol>\n"
            '      <li><a epub:type="toc" href="nav.xhtml#toc">Table of Contents</a></li>\n'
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
        '  <nav epub:type="toc" id="toc">\n'
        "    <h1>Table of Contents</h1>\n"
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


def _render_content_opf(
    *,
    book_id: str,
    book_title: str,
    authors: list[str],
    language: str,
    description: str,
    modified_iso: str,
    chapters: list[tuple[str, str, str]],
    assets: list[BundledAsset],
) -> str:
    creators = "\n".join(f"    <dc:creator>{_xml_escape(a)}</dc:creator>" for a in authors)
    desc_tag = f"\n    <dc:description>{_xml_escape(description)}</dc:description>" if description else ""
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
    for asset in assets:
        href = asset.zip_path.removeprefix("OEBPS/")
        manifest_items.append(
            f'    <item id="{asset.item_id}" href="{_xml_escape(href, is_attr=True)}" '
            f'media-type="{_xml_escape(asset.media_type, is_attr=True)}" />'
        )

    opf = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">\n'
        '  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n'
        f'    <dc:identifier id="pub-id">{_xml_escape(book_id)}</dc:identifier>\n'
        f"    <dc:title>{_xml_escape(book_title)}</dc:title>\n"
        f"{creators}\n"
        f"    <dc:language>{_xml_escape(language)}</dc:language>{desc_tag}\n"
        f'    <meta property="dcterms:modified">{_xml_escape(modified_iso)}</meta>\n'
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
    chapter_payloads: list[tuple[str, str, str, str, list[tuple[str, str]], str]] = []
    for i, art in enumerate(articles, start=1):
        filename = chapter_map[art.url_path]
        xhtml, headings, props = _render_chapter_xhtml(
            art,
            chapter_filename=filename,
            base_origin=base_origin,
            base_path=norm_base,
            chapter_map=chapter_map,
            assets=assets,
        )
        chapter_payloads.append((f"ch{i:02d}", filename, art.title, xhtml, headings, props))

    latest_mod = max((_normalize_iso_timestamp(a.modified) for a in articles), default=_normalize_iso_timestamp(""))
    book_id_seed = "|".join([base_origin, title, *(a.url_path for a in articles)])
    book_id = f"urn:sha256:{hashlib.sha256(book_id_seed.encode('utf-8')).hexdigest()[:32]}"

    toc_chapters = [(fname, ctitle, heads) for _, fname, ctitle, _, heads, _ in chapter_payloads]
    nav_xhtml = _render_nav_xhtml(title, language, toc_chapters)
    toc_ncx = _render_toc_ncx(book_id=book_id, book_title=title, chapters=toc_chapters)
    content_opf = _render_content_opf(
        book_id=book_id,
        book_title=title,
        authors=authors,
        language=language,
        description=description,
        modified_iso=latest_mod,
        chapters=[(cid, fname, props) for cid, fname, _, _, _, props in chapter_payloads],
        assets=assets.assets,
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
            build_epub(site_root, parts, dest, book_title=title, base_path=base_path)
        except (OSError, ValueError) as exc:
            print(f"Could not write {dest}: {exc}", file=sys.stderr)
            return False
        print(f"Wrote {dest} ({len(parts)} {'chapter' if len(parts) == 1 else 'chapters'})")
        return True

    def series_dest(slug: str) -> Path:
        return args.out_dir / f"series-{_safe_filename_slug(slug)}.epub"

    if args.all_series:
        # A list, so that one broken series does not keep the others from being written.
        done = [export(series_dest(slug), series=slug) for slug in list_all_series(site_root)]
        return 0 if all(done) else 1

    if args.series:
        return 0 if export(args.out or series_dest(args.series), series=args.series) else 1

    post_path = args.post or f"/posts/{args.slug.strip('/')}/"
    slug_name = _safe_filename_slug(_strip_base_path(_normalize_path(post_path), base_path).strip("/").split("/")[-1] or "article")
    return 0 if export(args.out or args.out_dir / f"{slug_name}.epub", post=post_path) else 1


if __name__ == "__main__":
    raise SystemExit(main())
