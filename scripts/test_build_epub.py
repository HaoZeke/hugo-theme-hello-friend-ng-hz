from __future__ import annotations

import contextlib
import io
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_epub  # noqa: E402

SAMPLE_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc`\x00\x00"
    b"\x00\x02\x00\x01\xe2!\xbc3\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _write_site(root: Path) -> None:
    (root / "ox-hugo").mkdir(parents=True)
    (root / "ox-hugo" / "plot.png").write_bytes(SAMPLE_PNG)

    p1 = root / "posts" / "part-one"
    p1.mkdir(parents=True)
    (p1 / "index.html").write_text(
        """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Part One :: Ada Lovelace</title>
  <link rel="canonical" href="https://example.com/posts/part-one/">
  <link rel="license" href="https://creativecommons.org/licenses/by/4.0/">
  <meta name="description" content="Introductory chapter on Fortran bindings.">
  <meta name="author" content="Ada Lovelace">
  <meta property="article:published_time" content="2026-06-01T12:00:00Z">
  <meta property="article:modified_time" content="2026-12-20T09:30:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name"><a href="https://example.com/posts/part-one/">Part One: Basics</a></h1>
      <span class="p-author">Ada Lovelace</span>
      <div class="post-content e-content">
        <div class="heading-line heading-line--h2"><h2 id="overview">Overview</h2><a class="heading-anchor"
          href="#overview" aria-label="Permalink: Overview"></a></div>
        <p>Read <a href="/posts/part-two/#details">Part Two</a> or <a href="/about/">About</a>.</p>
        <p>Inline math \\( E = mc^2 \\) and code <code>x &lt; y</code>.</p>
        <pre><code class="language-fortran">subroutine f(x)
  real :: x
end subroutine</code></pre>
        <button class="copy-code-button" onclick="copy()">Copy</button>
        <script>console.log("should be stripped");</script>
        <figure>
          <img src="/ox-hugo/plot.png" srcset="/ox-hugo/plot.png 1x" loading="lazy" alt="Convergence plot">
          <figcaption>Sample plot</figcaption>
        </figure>
        <div class="post-series-bottom"><p>Series nav chrome</p></div>
        <div class="cite-this-page"><p>Cite box</p></div>
      </div>
    </article>
  </main>
</body>
</html>
""",
        encoding="utf-8",
    )

    p2 = root / "posts" / "part-two"
    p2.mkdir(parents=True)
    (p2 / "index.html").write_text(
        """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Part Two :: Ada Lovelace</title>
  <link rel="canonical" href="https://example.com/posts/part-two/">
  <link rel="license" href="https://creativecommons.org/licenses/by/4.0/">
  <meta name="description" content="Second chapter.">
  <meta property="article:published_time" content="2026-07-01T00:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">Part Two: Dispatch</h1>
      <span class="p-author">Ada Lovelace</span>
      <div class="post-content e-content">
        <h2 id="details">Details</h2>
        <p>Back to <a href="/posts/part-one/">Part One</a>.</p>
        <img src="/ox-hugo/plot.png" alt="Shared plot">
      </div>
    </article>
  </main>
</body>
</html>
""",
        encoding="utf-8",
    )

    s1 = root / "series" / "fortran-python"
    s1.mkdir(parents=True)
    (s1 / "index.html").write_text(
        """<!doctype html>
<html lang="en">
<head><meta charset="UTF-8"><title>Bridging Fortran &amp; Python</title></head>
<body>
  <main>
    <h1>Bridging Fortran &amp; Python</h1>
    <ol>
      <li class="series-entry"><a class="series-part" href="/posts/part-one/">Part One: Basics</a></li>
      <li class="series-entry"><a class="series-part" href="/posts/part-two/">Part Two: Dispatch</a></li>
    </ol>
  </main>
</body>
</html>
""",
        encoding="utf-8",
    )


def _show_cover(root: Path, src: str) -> None:
    """Put a cover on the page of the series, as the theme does."""
    page = root / "series" / "fortran-python" / "index.html"
    figure = f'<figure class="series-cover"><a href="/read/?book=fortran-python"><img src="{src}" alt=""></a></figure>'
    page.write_text(page.read_text(encoding="utf-8").replace("<ol>", f"{figure}<ol>"), encoding="utf-8")


OPF = "{http://www.idpf.org/2007/opf}"
XHTML = "{http://www.w3.org/1999/xhtml}"
SVG = "{http://www.w3.org/2000/svg}"
MATHML = "{http://www.w3.org/1998/Math/MathML}"
XLINK_HREF = "{http://www.w3.org/1999/xlink}href"


def _write_post(root: Path, slug: str, body: str) -> str:
    """Write a built post around an article body and return its URL path."""
    post_dir = root / "posts" / slug
    post_dir.mkdir(parents=True)
    (post_dir / "index.html").write_text(
        f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>{slug}</title>
  <link rel="canonical" href="https://example.com/posts/{slug}/">
  <meta property="article:published_time" content="2026-12-21T00:00:00Z">
</head>
<body><main><article><h1>{slug}</h1><div class="post-content">{body}</div></article></main></body>
</html>
""",
        encoding="utf-8",
    )
    return f"/posts/{slug}/"


def _read_book(path: Path) -> dict[str, ET.Element]:
    with zipfile.ZipFile(path, "r") as zf:
        return {
            name.removeprefix("OEBPS/"): ET.fromstring(zf.read(name))
            for name in zf.namelist()
            if name.endswith((".xhtml", ".opf", ".ncx"))
        }


class TestBuildEpub(unittest.TestCase):
    def test_single_post_epub_structure_and_stripping(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "part-one.epub"
            _write_site(root)

            build_epub.build_epub(root, ["/posts/part-one/"], out)
            self.assertTrue(out.is_file())

            with zipfile.ZipFile(out, "r") as zf:
                infos = zf.infolist()
                self.assertEqual(infos[0].filename, "mimetype")
                self.assertEqual(infos[0].compress_type, zipfile.ZIP_STORED)
                self.assertEqual(zf.read("mimetype"), b"application/epub+zip")

                names = set(zf.namelist())
                self.assertIn("META-INF/container.xml", names)
                self.assertIn("OEBPS/content.opf", names)
                self.assertIn("OEBPS/nav.xhtml", names)
                self.assertIn("OEBPS/toc.ncx", names)
                self.assertIn("OEBPS/style.css", names)
                self.assertIn("OEBPS/ch01.xhtml", names)

                img_entries = [n for n in names if n.startswith("OEBPS/images/")]
                self.assertEqual(len(img_entries), 1)
                self.assertEqual(zf.read(img_entries[0]), SAMPLE_PNG)

                # All XML files parse strictly
                for xml_name in (
                    "META-INF/container.xml",
                    "OEBPS/content.opf",
                    "OEBPS/nav.xhtml",
                    "OEBPS/toc.ncx",
                    "OEBPS/ch01.xhtml",
                ):
                    ET.fromstring(zf.read(xml_name))

                opf = ET.fromstring(zf.read("OEBPS/content.opf"))
                opf_ns = {"opf": "http://www.idpf.org/2007/opf", "dc": "http://purl.org/dc/elements/1.1/"}
                pub_id = opf.findtext(".//dc:identifier", namespaces=opf_ns)
                self.assertTrue(pub_id)
                ncx_item = opf.find(".//opf:manifest/opf:item[@id='ncx']", namespaces=opf_ns)
                self.assertIsNotNone(ncx_item)
                self.assertEqual(ncx_item.attrib["href"], "toc.ncx")
                self.assertEqual(ncx_item.attrib["media-type"], "application/x-dtbncx+xml")
                spine_el = opf.find(".//opf:spine", namespaces=opf_ns)
                self.assertIsNotNone(spine_el)
                self.assertEqual(spine_el.attrib.get("toc"), "ncx")

                ncx = ET.fromstring(zf.read("OEBPS/toc.ncx"))
                ncx_ns = {"ncx": "http://www.daisy.org/z3986/2005/ncx/"}
                uid_meta = ncx.find(".//ncx:head/ncx:meta[@name='dtb:uid']", namespaces=ncx_ns)
                self.assertIsNotNone(uid_meta)
                self.assertEqual(uid_meta.attrib["content"], pub_id)
                self.assertEqual(ncx.findtext(".//ncx:docTitle/ncx:text", namespaces=ncx_ns), "Part One: Basics")
                nav_points = ncx.findall(".//ncx:navPoint", namespaces=ncx_ns)
                self.assertEqual(
                    [(np.attrib["id"], np.attrib["playOrder"]) for np in nav_points],
                    [("navPoint-1", "1"), ("navPoint-2", "2")],
                )
                self.assertEqual(
                    [np.find("ncx:content", namespaces=ncx_ns).attrib["src"] for np in nav_points],
                    ["ch01.xhtml", "ch01.xhtml#overview"],
                )

                ch1 = zf.read("OEBPS/ch01.xhtml").decode("utf-8")
                self.assertIn("Part One: Basics", ch1)
                self.assertIn("subroutine f(x)", ch1)
                self.assertNotIn("should be stripped", ch1)
                self.assertNotIn("copy-code-button", ch1)
                self.assertNotIn("Series nav chrome", ch1)
                self.assertNotIn("Cite box", ch1)
                self.assertNotIn("srcset=", ch1)
                self.assertIn('<h2 id="overview">Overview</h2>', ch1)
                self.assertNotIn("heading-", ch1)
                self.assertIn('href="https://example.com/about/"', ch1)
                self.assertIn('src="images/plot-', ch1)

                nav = zf.read("OEBPS/nav.xhtml").decode("utf-8")
                self.assertIn("ch01.xhtml#overview", nav)
                self.assertIn("Overview", nav)

                nav_root = ET.fromstring(nav.encode("utf-8"))
                xhtml_ns = {"x": "http://www.w3.org/1999/xhtml"}
                epub_type_attr = "{http://www.idpf.org/2007/ops}type"
                landmarks_nav = next(
                    (
                        el
                        for el in nav_root.findall(".//x:nav", namespaces=xhtml_ns)
                        if el.attrib.get(epub_type_attr) == "landmarks"
                    ),
                    None,
                )
                self.assertIsNotNone(landmarks_nav)
                self.assertEqual(landmarks_nav.attrib.get("hidden"), "")
                landmark_links = {
                    a.attrib.get(epub_type_attr): a.attrib.get("href")
                    for a in landmarks_nav.findall(".//x:a", namespaces=xhtml_ns)
                }
                self.assertEqual(landmark_links, {"bodymatter": "ch01.xhtml"})

    def test_series_anthology_order_dedup_and_internal_links(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "series.epub"
            _write_site(root)

            title, parts = build_epub.discover_series(root, "fortran-python")
            self.assertEqual(title, "Bridging Fortran & Python")
            self.assertEqual(parts, ["/posts/part-one/", "/posts/part-two/"])

            build_epub.build_epub(root, parts, out, book_title=title)

            with zipfile.ZipFile(out, "r") as zf:
                names = set(zf.namelist())
                self.assertIn("OEBPS/ch01.xhtml", names)
                self.assertIn("OEBPS/ch02.xhtml", names)
                # Shared plot.png must be embedded only once
                img_entries = [n for n in names if n.startswith("OEBPS/images/")]
                self.assertEqual(len(img_entries), 1)

                ch1 = zf.read("OEBPS/ch01.xhtml").decode("utf-8")
                ch2 = zf.read("OEBPS/ch02.xhtml").decode("utf-8")
                self.assertIn('href="ch02.xhtml#details"', ch1)
                self.assertIn('href="ch01.xhtml"', ch2)

                opf = ET.fromstring(zf.read("OEBPS/content.opf"))
                ns = {"opf": "http://www.idpf.org/2007/opf", "dc": "http://purl.org/dc/elements/1.1/"}
                self.assertEqual(opf.findtext(".//dc:title", namespaces=ns), "Bridging Fortran & Python")
                rights = [el.text for el in opf.findall(".//dc:rights", namespaces=ns)]
                self.assertEqual(rights, ["https://creativecommons.org/licenses/by/4.0/"])
                spine_el = opf.find(".//opf:spine", namespaces=ns)
                self.assertIsNotNone(spine_el)
                self.assertEqual(spine_el.attrib.get("toc"), "ncx")
                spine = [el.attrib["idref"] for el in opf.findall(".//opf:spine/opf:itemref", namespaces=ns)]
                self.assertEqual(spine, ["ch01", "ch02"])

                self.assertIn("OEBPS/toc.ncx", names)
                ncx = ET.fromstring(zf.read("OEBPS/toc.ncx"))
                ncx_ns = {"ncx": "http://www.daisy.org/z3986/2005/ncx/"}
                uid_meta = ncx.find(".//ncx:head/ncx:meta[@name='dtb:uid']", namespaces=ncx_ns)
                self.assertIsNotNone(uid_meta)
                self.assertEqual(uid_meta.attrib["content"], opf.findtext(".//dc:identifier", namespaces=ns))
                top_points = ncx.findall("./ncx:navMap/ncx:navPoint", namespaces=ncx_ns)
                self.assertEqual(
                    [np.find("ncx:content", namespaces=ncx_ns).attrib["src"] for np in top_points],
                    ["ch01.xhtml", "ch02.xhtml"],
                )

    def test_each_chapter_names_its_license(self) -> None:
        by, by_sa = (f"https://creativecommons.org/licenses/{terms}/4.0/" for terms in ("by", "by-sa"))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            paths = [
                _write_post(root, "one", f'<p>I like <a href="{by}">this license</a>.</p>'),
                _write_post(root, "two", "<p>Text.</p>"),
                _write_post(root, "three", f'<p>Not under <a href="{by}">CC BY 4.0</a>.</p>'),
            ]
            for path, url, footer in (
                (paths[0], by, f'<footer><a href="{by}">CC BY\n4.0</a></footer>'),
                (paths[1], by_sa, ""),
            ):
                page = root / path.strip("/") / "index.html"
                html = page.read_text(encoding="utf-8")
                html = html.replace("</head>", f'<link rel="license" href="{url}"></head>')
                page.write_text(html.replace("</body>", f"{footer}</body>"), encoding="utf-8")

            build_epub.build_epub(root, paths, out, book_title="Book")
            book = _read_book(out)

        def links(chapter: str) -> list[tuple[str | None, str | None, str | None]]:
            header = book[chapter].find(f".//{XHTML}header")
            assert header is not None
            return [(a.get("rel"), a.get("href"), a.text) for a in header.iter(f"{XHTML}a")]

        # The reader of the site takes the first link for the one to the article.
        one, two, three = ((None, f"https://example.com{path}", f"https://example.com{path}") for path in paths)
        self.assertEqual(links("ch01.xhtml"), [one, ("license", by, "CC BY 4.0")])
        # Without a name on the page, the address has to do.
        self.assertEqual(links("ch02.xhtml"), [two, ("license", by_sa, by_sa)])
        self.assertEqual(links("ch03.xhtml"), [three])
        rights = [el.text for el in book["content.opf"].iter("{http://purl.org/dc/elements/1.1/}rights")]
        self.assertEqual(rights, [by, by_sa])

    def test_a_series_with_a_text_describes_its_book(self) -> None:
        first_post = "Introductory chapter on Fortran bindings."
        short, whole = "How a type gets from Fortran …", "How a type gets from Fortran to Python & back."
        intro = '<div class="archive-intro"><p>How a type gets from Fortran to Python &amp; back.</p></div>'
        for_search, for_cards = (
            f'<meta {key} content="{{}}">' for key in ('name="description"', 'property="og:description"')
        )
        cases = {
            # A page without a text has the description of the whole site.
            "no text": ("", for_search.format("A site.") + for_cards.format("A site."), first_post),
            "a text": (intro, for_search.format(short) + for_cards.format(whole.replace("&", "&amp;")), whole),
            "no tag for link cards": (intro, for_search.format(short), short),
            "a picture": ('<div class="archive-intro"><img src="/ox-hugo/plot.png" alt=""></div>', "", first_post),
        }
        for name, (text, tags, wanted) in cases.items():
            with self.subTest(name), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp) / "public"
                out = Path(tmp) / "book.epub"
                _write_site(root)
                page = root / "series" / "fortran-python" / "index.html"
                html = page.read_text(encoding="utf-8").replace("</head>", f"{tags}</head>")
                page.write_text(html.replace("<ol>", f"{text}<ol>"), encoding="utf-8")
                code = build_epub.main(["--site", str(root), "--series", "fortran-python", "--out", str(out)])
                self.assertEqual(code, 0)
                opf = _read_book(out)["content.opf"]
                descriptions = [el.text for el in opf.iter("{http://purl.org/dc/elements/1.1/}description")]
                self.assertEqual(descriptions, [wanted])

    def test_rejects_path_traversal(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            root.mkdir()
            with self.assertRaises(ValueError):
                build_epub.resolve_site_file(root, "/../../etc/passwd")

    def test_cli_all_series(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out_dir = Path(tmp) / "epubs"
            _write_site(root)
            rc = build_epub.main(["--site", str(root), "--all-series", "--out-dir", str(out_dir)])
            self.assertEqual(rc, 0)
            self.assertTrue((out_dir / "series-fortran-python.epub").is_file())

    def test_the_cover_of_a_series_is_the_cover_of_its_book(self) -> None:
        drawing = SAMPLE_PNG + b"cover"
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = root / "epub" / "series-fortran-python.epub"
            _write_site(root)
            _show_cover(root, "/epub/series-fortran-python.svg")
            out.parent.mkdir()
            out.with_suffix(".svg").write_text(f'<svg xmlns="{SVG[1:-1]}"/>', encoding="utf-8")
            out.with_suffix(".png").write_bytes(drawing)
            code = build_epub.main(["--site", str(root), "--all-series", "--out-dir", str(out.parent)])
            self.assertEqual(code, 0)
            with zipfile.ZipFile(out) as zf:
                names = [name.removeprefix("OEBPS/") for name in zf.namelist()]
                self.assertEqual(zf.read(f"OEBPS/{names[-1]}"), drawing)
            book = _read_book(out)

        # The reader of the site loads a book up to its last chapter, so the cover does not make it wait.
        self.assertEqual(names[names.index("ch02.xhtml") + 1], "cover.xhtml")
        items = {item.get("href"): item for item in book["content.opf"].iter(f"{OPF}item")}
        self.assertEqual(
            {href: item.get("media-type") for href, item in items.items() if item.get("properties") == "cover-image"},
            {names[-1]: "image/png"},
        )
        named = [meta.get("content") for meta in book["content.opf"].iter(f"{OPF}meta") if meta.get("name") == "cover"]
        self.assertEqual(named, [items[names[-1]].get("id")])
        spine = [(part.get("idref"), part.get("linear")) for part in book["content.opf"].iter(f"{OPF}itemref")]
        self.assertEqual(spine, [(items["cover.xhtml"].get("id"), "no"), ("ch01", None), ("ch02", None)])

        pictures = [(img.get("src"), img.get("alt")) for img in book["cover.xhtml"].iter(f"{XHTML}img")]
        self.assertEqual(pictures, [(names[-1], "Cover of Bridging Fortran & Python")])
        kind = "{http://www.idpf.org/2007/ops}type"
        landmarks = next(nav for nav in book["nav.xhtml"].iter(f"{XHTML}nav") if nav.get(kind) == "landmarks")
        self.assertEqual(
            [(a.get(kind), a.get("href")) for a in landmarks.iter(f"{XHTML}a")],
            [("cover", "cover.xhtml"), ("bodymatter", "ch01.xhtml")],
        )

    def test_a_cover_can_be_any_picture_of_the_site(self) -> None:
        for src in (
            "../../images/my%20cover.jpg",
            "/blog/images/my%20cover.jpg?v=2",
            "https://example.com/blog/images/my%20cover.jpg",
        ):
            with self.subTest(src=src), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp) / "public"
                out = Path(tmp) / "book.epub"
                _write_site(root)
                _show_cover(root, src)
                (root / "images").mkdir()
                (root / "images" / "my cover.jpg").write_bytes(b"a photo")
                series = ["--series", "fortran-python", "--out", str(out)]
                self.assertEqual(build_epub.main(["--site", str(root), "--base-path", "/blog", *series]), 0)
                with zipfile.ZipFile(out) as zf:
                    self.assertEqual(zf.read(zf.namelist()[-1]), b"a photo")
                items = _read_book(out)["content.opf"].iter(f"{OPF}item")
                covers = [item.get("media-type") for item in items if item.get("properties") == "cover-image"]
                self.assertEqual(covers, ["image/jpeg"])

    def test_a_book_is_not_written_without_the_cover_that_the_site_shows(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            _write_site(root)
            _show_cover(root, "/epub/series-fortran-python.svg")
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                code = build_epub.main(["--site", str(root), "--series", "fortran-python", "--out", str(out)])
            self.assertEqual(code, 1)
            self.assertIn("no picture for the cover /epub/series-fortran-python.svg", stderr.getvalue())
            self.assertFalse(out.exists())

    def test_discover_series_by_title_and_safe_filename(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            _write_site(root)
            title, parts = build_epub.discover_series(root, "bridging fortran & python")
            self.assertEqual(title, "Bridging Fortran & Python")
            self.assertEqual(parts, ["/posts/part-one/", "/posts/part-two/"])
            self.assertEqual(build_epub._safe_filename_slug("home..."), "home")
            self.assertEqual(build_epub._safe_filename_slug("c++-docs"), "c++-docs")

    def test_dark_drawing_and_fallback_belong_to_the_book(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            body = (
                '<figure data-plot-pair><a href="/day.png" data-light="/day.png" data-dark="/night.png">'
                '<picture><source srcset="/preview.png 640w"><img src="/day.png" alt="Exchange"></picture>'
                '</a><figcaption>Five atoms.</figcaption></figure>'
            )
            path = _write_post(root, "exchange", body)
            (root / "day.png").write_bytes(SAMPLE_PNG)
            (root / "night.png").write_bytes(SAMPLE_PNG + b"night")
            build_epub.build_epub(root, [path], out)
            book = _read_book(out)
            chapter = book["ch01.xhtml"]
            picture = chapter.find(f".//{XHTML}picture")
            source, image = list(picture)
            self.assertEqual(source.tag, f"{XHTML}source")
            self.assertEqual(source.get("media"), "(prefers-color-scheme: dark)")
            self.assertEqual(image.tag, f"{XHTML}img")
            self.assertEqual(image.get("alt"), "Exchange")
            self.assertEqual(chapter.find(f".//{XHTML}figcaption").text, "Five atoms.")
            manifest = {item.get("href") for item in book["content.opf"].iter(f"{OPF}item")}
            with zipfile.ZipFile(out) as archive:
                for address, suffix in [(image.get("src"), b""), (source.get("srcset"), b"night")]:
                    self.assertIn(address, manifest)
                    self.assertEqual(archive.read("OEBPS/" + address), SAMPLE_PNG + suffix)
            for case, missing in enumerate(("https://other.example/night.png", "/missing.png")):
                post = _write_post(root, f"fallback-{case}", body.replace("/night.png", missing))
                build_epub.build_epub(root, [post], out)
                chapter = _read_book(out)["ch01.xhtml"]
                self.assertIsNone(chapter.find(f".//{XHTML}source"))
                self.assertEqual(chapter.find(f".//{XHTML}img").get("alt"), "Exchange")

    def test_a_plot_uses_the_book_styles_and_the_type_of_its_bundled_image(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            path = _write_post(
                root,
                "two-curves",
                '<link rel="stylesheet" href="/css/drawing.css">'
                '<figure><a href="/day.png" data-light="/day.png" data-dark="/night.webp">'
                '<picture><img src="/day.png" alt="Two curves"></picture></a></figure>',
            )
            (root / "day.png").write_bytes(SAMPLE_PNG)
            (root / "night.webp").write_bytes(b"web version")
            (root / "night.png").write_bytes(SAMPLE_PNG + b"night")
            build_epub.build_epub(root, [path], out)
            book = _read_book(out)
            page = book["ch01.xhtml"]
            self.assertIsNone(page.find(f"{XHTML}body//{XHTML}link"))
            self.assertIsNotNone(page.find(f"{XHTML}head/{XHTML}link"))
            source = page.find(f".//{XHTML}picture/{XHTML}source")
            self.assertEqual(source.get("type"), "image/png")
            manifest = {item.get("href"): item.get("media-type") for item in book["content.opf"].iter(f"{OPF}item")}
            self.assertEqual(manifest[source.get("srcset")], source.get("type"))

    def test_picture_unwrapping_and_responsive_attr_stripping(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "responsive.epub"
            (root / "ox-hugo").mkdir(parents=True)
            (root / "ox-hugo" / "plot.png").write_bytes(SAMPLE_PNG)
            (root / "ox-hugo" / "plot_hu_480.webp").write_bytes(b"RIFF\x00\x00\x00\x00WEBP")

            post_dir = root / "posts" / "responsive-images"
            post_dir.mkdir(parents=True)
            (post_dir / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Responsive Images :: Example Author</title>
  <link rel="canonical" href="https://example.com/posts/responsive-images/">
  <meta property="article:published_time" content="2026-12-21T00:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">Responsive Images</h1>
      <span class="p-author">Example Author</span>
      <div class="post-content e-content">
        <figure>
          <picture>
            <source type="image/webp" srcset="/ox-hugo/plot_hu_480.webp 480w, /ox-hugo/plot_hu_800.webp 800w" sizes="(max-width: 768px) 100vw, 44rem">
            <img src="/ox-hugo/plot.png" srcset="/ox-hugo/plot.png 1x, /ox-hugo/plot.png 2x" sizes="(max-width: 768px) 100vw, 44rem" alt="Responsive plot" width="800" height="600" loading="lazy" decoding="async" fetchpriority="high">
          </picture>
          <figcaption>Responsive WebP figure</figcaption>
        </figure>
      </div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            build_epub.build_epub(root, ["/posts/responsive-images/"], out)
            with zipfile.ZipFile(out, "r") as zf:
                names = set(zf.namelist())
                img_entries = [n for n in names if n.startswith("OEBPS/images/")]
                self.assertEqual(len(img_entries), 1)
                self.assertTrue(img_entries[0].endswith(".png"))
                self.assertEqual(zf.read(img_entries[0]), SAMPLE_PNG)

                ch1 = zf.read("OEBPS/ch01.xhtml").decode("utf-8")
                ET.fromstring(ch1.encode("utf-8"))
                self.assertNotIn("<picture", ch1)
                self.assertNotIn("<source", ch1)
                self.assertNotIn(".webp", ch1)
                self.assertNotIn("srcset=", ch1)
                self.assertNotIn("sizes=", ch1)
                self.assertNotIn("loading=", ch1)
                self.assertNotIn("decoding=", ch1)
                self.assertNotIn("fetchpriority=", ch1)
                self.assertIn('src="images/plot-', ch1)
                self.assertIn('alt="Responsive plot"', ch1)
                self.assertIn('width="800"', ch1)
                self.assertIn('height="600"', ch1)
                self.assertIn("Responsive WebP figure", ch1)

    def test_popover_and_theme_chrome_stripping_preserves_static_footnotes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "chrome.epub"
            post_dir = root / "posts" / "chrome-stripping"
            post_dir.mkdir(parents=True)
            (post_dir / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Chrome Stripping :: Example Author</title>
  <link rel="canonical" href="https://example.com/posts/chrome-stripping/">
  <meta property="article:published_time" content="2026-12-21T00:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">Chrome Stripping</h1>
      <span class="p-author">Example Author</span>
      <div class="post-content e-content">
        <div class="reading-progress" aria-hidden="true"></div>
        <aside class="post-freshness" role="note"><p>Archival notice chrome</p></aside>
        <details id="toc" class="article-contents"><summary>Contents</summary><nav><ul><li>TOC item chrome</li></ul></nav></details>
        <p>Main prose with footnote<sup id="fnref:1"><a href="#fn:1" class="footnote-ref" role="doc-noteref">1</a></sup>.</p>
        <aside id="fn-popover-1" class="footnote-popover" popover="auto"><p>Auto popover chrome</p></aside>
        <div popover><p>Bare boolean popover chrome</p></div>
        <div class="footnote-popover"><p>Class popover chrome</p></div>
        <div class="shortcuts-dialog"><p>Shortcuts panel chrome</p></div>
        <div class="archive-filter"><p>Archive filter chrome</p></div>
        <div class="lightbox-dialog"><p>Lightbox dialog chrome</p></div>
        <div class="lightbox"><p>Lightbox viewer chrome</p></div>
        <aside class="related-posts"><h2>Related posts chrome</h2></aside>
        <aside class="backlinks"><h2>Backlinks chrome</h2></aside>
        <div hidden><p>Bare hidden chrome</p></div>
        <div class="footnotes" role="doc-endnotes">
          <hr>
          <ol>
            <li id="fn:1"><p>Static Goldmark footnote body. <a href="#fnref:1" class="footnote-backref" role="doc-backlink">↩</a></p></li>
            <li id="h12fn:2"><p>With a prefix.</p></li>
          </ol>
        </div>
      </div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            build_epub.build_epub(root, ["/posts/chrome-stripping/"], out)
            with zipfile.ZipFile(out, "r") as zf:
                ch1 = zf.read("OEBPS/ch01.xhtml").decode("utf-8")
                ch1_root = ET.fromstring(ch1.encode("utf-8"))
                xhtml_ns = {"x": "http://www.w3.org/1999/xhtml"}
                epub_type_attr = "{http://www.idpf.org/2007/ops}type"

                # Static Goldmark footnotes remain intact with semantic epub:type attributes
                self.assertIn('xmlns:epub="http://www.idpf.org/2007/ops"', ch1)
                self.assertIn('id="fnref:1"', ch1)
                self.assertIn('href="#fn:1"', ch1)
                self.assertIn("Static Goldmark footnote body.", ch1)
                self.assertIn('epub:type="noteref"', ch1)
                self.assertIn('epub:type="endnote"', ch1)

                fn_ref = ch1_root.find(".//x:a[@class='footnote-ref']", namespaces=xhtml_ns)
                self.assertIsNotNone(fn_ref)
                self.assertEqual(fn_ref.attrib.get(epub_type_attr), "noteref")

                for note in ("fn:1", "h12fn:2"):
                    fn_item = ch1_root.find(f".//x:li[@id='{note}']", namespaces=xhtml_ns)
                    self.assertIsNotNone(fn_item)
                    self.assertEqual(fn_item.attrib.get(epub_type_attr), "endnote")

                # Interactive popovers and theme chrome are stripped
                for stripped in (
                    "reading-progress",
                    "Archival notice chrome",
                    "TOC item chrome",
                    "Auto popover chrome",
                    "Bare boolean popover chrome",
                    "Class popover chrome",
                    "Shortcuts panel chrome",
                    "Archive filter chrome",
                    "Lightbox dialog chrome",
                    "Lightbox viewer chrome",
                    "Related posts chrome",
                    "Backlinks chrome",
                    "Bare hidden chrome",
                ):
                    self.assertNotIn(stripped, ch1)

    def test_mathml_roundtrip_and_opf_property(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "mathml.epub"
            post_dir = root / "posts" / "mathml-post"
            post_dir.mkdir(parents=True)
            (post_dir / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>MathML Post :: Example Author</title>
  <link rel="canonical" href="https://example.com/posts/mathml-post/">
  <meta property="article:published_time" content="2026-12-21T00:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">MathML Post</h1>
      <span class="p-author">Example Author</span>
      <div class="post-content e-content">
        <p>Energy <math xmlns="http://www.w3.org/1998/Math/MathML"><mrow><mi>E</mi><mo>=</mo><mi>m</mi><msup><mi>c</mi><mn>2</mn></msup></mrow></math>.</p>
        <math display="block"><mfrac><mn>1</mn><mn>2</mn></mfrac></math>
      </div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            build_epub.build_epub(root, ["/posts/mathml-post/"], out)
            with zipfile.ZipFile(out, "r") as zf:
                ch1 = zf.read("OEBPS/ch01.xhtml").decode("utf-8")
                ch1_root = ET.fromstring(ch1.encode("utf-8"))
                math_ns = {"m": "http://www.w3.org/1998/Math/MathML"}
                maths = ch1_root.findall(".//m:math", namespaces=math_ns)
                self.assertEqual(len(maths), 2)
                self.assertEqual(maths[0].findtext(".//m:mi", namespaces=math_ns), "E")
                self.assertIsNotNone(maths[0].find(".//m:msup", namespaces=math_ns))
                self.assertIsNotNone(maths[1].find(".//m:mfrac", namespaces=math_ns))

                opf = ET.fromstring(zf.read("OEBPS/content.opf"))
                opf_ns = {"opf": "http://www.idpf.org/2007/opf"}
                ch1_item = opf.find(".//opf:manifest/opf:item[@id='ch01']", namespaces=opf_ns)
                self.assertIsNotNone(ch1_item)
                self.assertIn("mathml", (ch1_item.attrib.get("properties") or "").split())

    def test_missing_local_image_and_escaping_symlink_omitted_safely(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "missing-images.epub"
            outside_secret = Path(tmp) / "outside-secret.png"
            outside_secret.write_bytes(b"TOP-SECRET-BYTES")

            (root / "ox-hugo").mkdir(parents=True)
            (root / "ox-hugo" / "escape.png").symlink_to(outside_secret)

            post_dir = root / "posts" / "missing-images"
            post_dir.mkdir(parents=True)
            (post_dir / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Missing Images :: Example Author</title>
  <link rel="canonical" href="https://example.com/posts/missing-images/">
  <meta property="article:published_time" content="2026-12-21T00:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">Missing Images</h1>
      <span class="p-author">Example Author</span>
      <div class="post-content e-content">
        <p><img src="/ox-hugo/missing.png" alt="Missing figure &amp; chart"></p>
        <p><img src="relative-missing.png" alt=""></p>
        <p><img src="/ox-hugo/escape.png" alt="Blocked symlink"></p>
        <p><img src="https://cdn.example.org/remote.png" alt="External diagram"></p>
      </div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            build_epub.build_epub(root, ["/posts/missing-images/"], out)
            with zipfile.ZipFile(out, "r") as zf:
                names = set(zf.namelist())
                img_entries = [n for n in names if n.startswith("OEBPS/images/")]
                self.assertEqual(img_entries, [])
                for name in names:
                    self.assertNotIn(b"TOP-SECRET-BYTES", zf.read(name))

                ch1 = zf.read("OEBPS/ch01.xhtml").decode("utf-8")
                ch1_root = ET.fromstring(ch1.encode("utf-8"))
                xhtml_ns = {"x": "http://www.w3.org/1999/xhtml"}

                self.assertNotIn("missing.png", ch1)
                self.assertNotIn("relative-missing.png", ch1)
                self.assertNotIn("escape.png", ch1)
                self.assertNotIn("https://example.com/ox-hugo/", ch1)
                self.assertNotIn("[]", ch1)
                self.assertIn("[Missing figure &amp; chart]", ch1)
                self.assertIn("[Blocked symlink]", ch1)

                full_text = "".join(ch1_root.itertext())
                self.assertIn("[Missing figure & chart]", full_text)
                self.assertIn("[Blocked symlink]", full_text)

                self.assertEqual(ch1_root.findall(".//x:img", namespaces=xhtml_ns), [])
                remote = ch1_root.find(".//x:a[@href='https://cdn.example.org/remote.png']", namespaces=xhtml_ns)
                self.assertEqual(remote.text, "External diagram")

    def test_webp_prefers_sibling_png_and_explicit_noncore_mime_types(self) -> None:
        self.assertEqual(build_epub.IMAGE_MIME_TYPES[".webp"], "image/webp")
        self.assertEqual(build_epub.IMAGE_MIME_TYPES[".avif"], "image/avif")

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "webp-fallback.epub"
            (root / "ox-hugo").mkdir(parents=True)
            (root / "ox-hugo" / "diagram.webp").write_bytes(b"RIFF\x00\x00\x00\x00WEBP")
            (root / "ox-hugo" / "diagram.png").write_bytes(SAMPLE_PNG)
            (root / "ox-hugo" / "solo.webp").write_bytes(b"RIFF\x00\x00\x00\x00WEBPSOLO")
            (root / "ox-hugo" / "solo.avif").write_bytes(b"\x00\x00\x00\x1cftypavif")

            post_dir = root / "posts" / "webp-images"
            post_dir.mkdir(parents=True)
            (post_dir / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>WebP Fallback :: Example Author</title>
  <link rel="canonical" href="https://example.com/posts/webp-images/">
  <meta property="article:published_time" content="2026-12-21T00:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">WebP Fallback</h1>
      <span class="p-author">Example Author</span>
      <div class="post-content e-content">
        <p><img src="/ox-hugo/diagram.webp" alt="Diagram with PNG sibling"></p>
        <p><img src="/ox-hugo/solo.webp" alt="Solo WebP"></p>
        <p><img src="/ox-hugo/solo.avif" alt="Solo AVIF"></p>
      </div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            stderr_buf = io.StringIO()
            with contextlib.redirect_stderr(stderr_buf):
                build_epub.build_epub(root, ["/posts/webp-images/"], out)

            stderr_out = stderr_buf.getvalue()
            self.assertNotIn("diagram.webp", stderr_out)
            self.assertIn("solo.webp", stderr_out)
            self.assertIn("solo.avif", stderr_out)

            with zipfile.ZipFile(out, "r") as zf:
                names = set(zf.namelist())
                img_entries = sorted(n for n in names if n.startswith("OEBPS/images/"))
                self.assertEqual(len(img_entries), 3)

                png_entries = [n for n in img_entries if n.startswith("OEBPS/images/diagram-") and n.endswith(".png")]
                webp_entries = [n for n in img_entries if n.startswith("OEBPS/images/solo-") and n.endswith(".webp")]
                avif_entries = [n for n in img_entries if n.startswith("OEBPS/images/solo-") and n.endswith(".avif")]
                self.assertEqual(len(png_entries), 1)
                self.assertEqual(len(webp_entries), 1)
                self.assertEqual(len(avif_entries), 1)
                self.assertEqual(zf.read(png_entries[0]), SAMPLE_PNG)

                ch1 = zf.read("OEBPS/ch01.xhtml").decode("utf-8")
                ET.fromstring(ch1.encode("utf-8"))
                self.assertIn('src="images/diagram-', ch1)
                self.assertNotIn("diagram.webp", ch1)

                opf = ET.fromstring(zf.read("OEBPS/content.opf"))
                opf_ns = {"opf": "http://www.idpf.org/2007/opf"}
                media_by_href = {
                    el.attrib["href"]: el.attrib["media-type"]
                    for el in opf.findall(".//opf:manifest/opf:item", namespaces=opf_ns)
                }
                self.assertEqual(media_by_href[png_entries[0].removeprefix("OEBPS/")], "image/png")
                self.assertEqual(media_by_href[webp_entries[0].removeprefix("OEBPS/")], "image/webp")
                self.assertEqual(media_by_href[avif_entries[0].removeprefix("OEBPS/")], "image/avif")

    def test_deterministic_timestamp_utc_conversion_and_fallback(self) -> None:
        self.assertEqual(build_epub._normalize_iso_timestamp(""), "1980-01-01T00:00:00Z")
        self.assertEqual(
            build_epub._normalize_iso_timestamp("2026-12-20T15:00:00+05:30"),
            "2026-12-20T09:30:00Z",
        )
        self.assertEqual(
            build_epub._normalize_iso_timestamp("2026-12-20T22:30:00-03:00"),
            "2026-12-21T01:30:00Z",
        )
        self.assertEqual(
            build_epub._normalize_iso_timestamp("2026-06-01"),
            "2026-06-01T00:00:00Z",
        )

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out1 = Path(tmp) / "undated-1.epub"
            out2 = Path(tmp) / "undated-2.epub"
            post_dir = root / "posts" / "undated"
            post_dir.mkdir(parents=True)
            (post_dir / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Undated Post :: Example Author</title>
  <link rel="canonical" href="https://example.com/posts/undated/">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">Undated Post</h1>
      <span class="p-author">Example Author</span>
      <div class="post-content e-content"><p>Deterministic output.</p></div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            build_epub.build_epub(root, ["/posts/undated/"], out1)
            build_epub.build_epub(root, ["/posts/undated/"], out2)
            self.assertEqual(out1.read_bytes(), out2.read_bytes())

            with zipfile.ZipFile(out1, "r") as zf:
                opf = ET.fromstring(zf.read("OEBPS/content.opf"))
                opf_ns = {"opf": "http://www.idpf.org/2007/opf"}
                mod_el = opf.find(".//opf:metadata/opf:meta[@property='dcterms:modified']", namespaces=opf_ns)
                self.assertIsNotNone(mod_el)
                self.assertEqual(mod_el.text, "1980-01-01T00:00:00Z")

    def test_sharp_headings_preserved_and_landmarks_omitted_when_empty(self) -> None:
        empty_nav = build_epub._render_nav_xhtml("Empty Book", "en", [])
        self.assertNotIn('epub:type="landmarks"', empty_nav)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "sharp.epub"
            post_dir = root / "posts" / "sharp-headings"
            post_dir.mkdir(parents=True)
            (post_dir / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Sharp Headings :: Ada Lovelace</title>
  <link rel="canonical" href="https://example.com/posts/sharp-headings/">
  <meta property="article:published_time" content="2026-12-21T00:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">Sharp Headings</h1>
      <span class="p-author">Ada Lovelace</span>
      <div class="post-content e-content">
        <h2 id="csharp">C# Bindings <a class="heading-anchor" href="#csharp">#</a></h2>
        <p>Notes on C#.</p>
        <h2 id="fsharp">F# Notes <a class="hanchor" href="#fsharp">#</a></h2>
        <p>Notes on F#.</p>
      </div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            build_epub.build_epub(root, ["/posts/sharp-headings/"], out)
            with zipfile.ZipFile(out, "r") as zf:
                nav_root = ET.fromstring(zf.read("OEBPS/nav.xhtml"))
                xhtml_ns = {"x": "http://www.w3.org/1999/xhtml"}
                toc_nav = nav_root.find(".//x:nav[@id='toc']", namespaces=xhtml_ns)
                self.assertIsNotNone(toc_nav)
                toc_links = {
                    a.attrib["href"]: a.text for a in toc_nav.findall(".//x:a", namespaces=xhtml_ns)
                }
                self.assertEqual(toc_links["ch01.xhtml#csharp"], "C# Bindings")
                self.assertEqual(toc_links["ch01.xhtml#fsharp"], "F# Notes")

                ncx = ET.fromstring(zf.read("OEBPS/toc.ncx"))
                ncx_ns = {"ncx": "http://www.daisy.org/z3986/2005/ncx/"}
                ncx_entries = [
                    (
                        np.find("ncx:content", namespaces=ncx_ns).attrib["src"],
                        np.findtext("ncx:navLabel/ncx:text", namespaces=ncx_ns),
                    )
                    for np in ncx.findall(".//ncx:navPoint", namespaces=ncx_ns)
                ]
                self.assertEqual(
                    ncx_entries,
                    [
                        ("ch01.xhtml", "Sharp Headings"),
                        ("ch01.xhtml#csharp", "C# Bindings"),
                        ("ch01.xhtml#fsharp", "F# Notes"),
                    ],
                )

    def test_footnote_numbers_are_no_part_of_the_contents(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            number = (
                '<sup id="fnref:1" data-pagefind-ignore="all">'
                '<a href="#fn:1" class="footnote-ref" role="doc-noteref">1</a></sup>'
            )
            path = _write_post(
                root,
                "water",
                f'<h2 id="ice">Ice<span class="footnote-tie">{number}</span></h2><p>Cold.</p>'
                '<div class="footnotes"><ol><li id="fn:1"><p>Below zero.</p></li></ol></div>',
            )
            build_epub.build_epub(root, [path], out)
            book = _read_book(out)
            numbers = book["ch01.xhtml"].findall(f".//{XHTML}h2//{XHTML}sup")
            self.assertEqual([(sup.attrib, "".join(sup.itertext())) for sup in numbers], [({"id": "fnref:1"}, "1")])
            toc = book["nav.xhtml"].find(f".//{XHTML}nav[@id='toc']")
            self.assertEqual([a.text for a in toc.iter(f"{XHTML}a")], ["water", "Ice"])
            labels = book["toc.ncx"].iter("{http://www.daisy.org/z3986/2005/ncx/}navLabel")
            self.assertEqual(["".join(label.itertext()) for label in labels], ["water", "Ice"])

    def test_same_origin_absolute_image_bundling(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "abs-images.epub"
            (root / "ox-hugo").mkdir(parents=True)
            (root / "ox-hugo" / "plot.png").write_bytes(SAMPLE_PNG)

            post_dir = root / "posts" / "abs-images"
            post_dir.mkdir(parents=True)
            (post_dir / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Absolute Images :: Example Author</title>
  <link rel="canonical" href="https://example.com/posts/abs-images/">
  <meta property="article:published_time" content="2026-12-21T00:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">Absolute Images</h1>
      <span class="p-author">Example Author</span>
      <div class="post-content e-content">
        <p><img src="https://example.com/ox-hugo/plot.png" alt="Same-origin plot"></p>
        <p><img src="/ox-hugo/plot.png" alt="Relative plot"></p>
        <p><img src="https://cdn.example.org/remote.png" alt="Cross-origin plot"></p>
      </div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            reg = build_epub.AssetRegistry(root)
            self.assertIsNone(reg.add_image("https://example.com/ox-hugo/plot.png", "/posts/abs-images/"))
            self.assertIsNone(
                reg.add_image(
                    "https://cdn.example.org/ox-hugo/plot.png",
                    "/posts/abs-images/",
                    base_origin="https://example.com",
                )
            )
            bundled = reg.add_image(
                "https://example.com/ox-hugo/plot.png",
                "/posts/abs-images/",
                base_origin="https://example.com",
            )
            self.assertIsNotNone(bundled)
            self.assertTrue(bundled.startswith("images/plot-"))

            build_epub.build_epub(root, ["/posts/abs-images/"], out)
            with zipfile.ZipFile(out, "r") as zf:
                names = set(zf.namelist())
                img_entries = [n for n in names if n.startswith("OEBPS/images/")]
                self.assertEqual(len(img_entries), 1)
                self.assertEqual(zf.read(img_entries[0]), SAMPLE_PNG)

                ch1_root = ET.fromstring(zf.read("OEBPS/ch01.xhtml"))
                xhtml_ns = {"x": "http://www.w3.org/1999/xhtml"}
                imgs = ch1_root.findall(".//x:img", namespaces=xhtml_ns)
                self.assertEqual(len(imgs), 2)
                self.assertTrue(imgs[0].attrib["src"].startswith("images/plot-"))
                self.assertEqual(imgs[0].attrib["src"], imgs[1].attrib["src"])

    def test_list_all_series_skips_hugo_alias_redirects(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            _write_site(root)
            alias_dir = root / "series" / "old-typo-slug"
            alias_dir.mkdir(parents=True)
            (alias_dir / "index.html").write_text(
                '<!DOCTYPE html><html lang="en"><head>'
                '<meta http-equiv="refresh" content="0; url=https://example.com/series/fortran-python/">'
                '</head></html>',
                encoding="utf-8",
            )
            self.assertEqual(build_epub.list_all_series(root), ["fortran-python"])

    def test_list_all_series_skips_empty_series_pages(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            _write_site(root)
            empty_dir = root / "series" / "upcoming-draft-series"
            empty_dir.mkdir(parents=True)
            (empty_dir / "index.html").write_text(
                '<!DOCTYPE html><html lang="en"><body><main>'
                '<h1>Upcoming</h1><ol class="series-parts"></ol>'
                '</main></body></html>',
                encoding="utf-8",
            )
            self.assertEqual(build_epub.list_all_series(root), ["fortran-python"])

    def test_subpath_base_path_series_and_assets(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public-subpath"
            out_dir = Path(tmp) / "epubs"
            (root / "ox-hugo").mkdir(parents=True)
            (root / "ox-hugo" / "plot.png").write_bytes(SAMPLE_PNG)

            p1 = root / "posts" / "part-one"
            p1.mkdir(parents=True)
            (p1 / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Part One :: Ada Lovelace</title>
  <link rel="canonical" href="https://example.com/blog/posts/part-one/">
  <meta property="article:published_time" content="2026-06-01T12:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">Part One</h1>
      <span class="p-author">Ada Lovelace</span>
      <div class="post-content e-content">
        <p>Read <a href="/blog/posts/part-two/#details">Part Two</a> or <a href="/blog/about/">About</a>.</p>
        <p><img src="/blog/ox-hugo/plot.png" alt="Subpath plot"></p>
      </div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            p2 = root / "posts" / "part-two"
            p2.mkdir(parents=True)
            (p2 / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Part Two :: Ada Lovelace</title>
  <link rel="canonical" href="https://example.com/blog/posts/part-two/">
  <meta property="article:published_time" content="2026-07-01T00:00:00Z">
</head>
<body>
  <main id="main-content">
    <article class="h-entry">
      <h1 class="post-title p-name">Part Two</h1>
      <span class="p-author">Ada Lovelace</span>
      <div class="post-content e-content">
        <h2 id="details">Details</h2>
        <p>Back to <a href="https://example.com/blog/posts/part-one/">Part One</a>.</p>
      </div>
    </article>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            s1 = root / "series" / "subpath-guide"
            s1.mkdir(parents=True)
            (s1 / "index.html").write_text(
                """<!doctype html>
<html lang="en">
<head><meta charset="UTF-8"><title>Subpath Guide</title></head>
<body>
  <main>
    <h1>Subpath Guide</h1>
    <ol>
      <li class="series-entry"><a class="series-part" href="/blog/posts/part-one/">Part One</a></li>
      <li class="series-entry"><a class="series-part" href="/blog/posts/part-two/">Part Two</a></li>
    </ol>
  </main>
</body>
</html>
""",
                encoding="utf-8",
            )

            rc = build_epub.main(
                ["--site", str(root), "--base-path", "/blog/", "--all-series", "--out-dir", str(out_dir)]
            )
            self.assertEqual(rc, 0)
            epub_file = out_dir / "series-subpath-guide.epub"
            self.assertTrue(epub_file.is_file())

            with zipfile.ZipFile(epub_file, "r") as zf:
                names = set(zf.namelist())
                img_entries = [n for n in names if n.startswith("OEBPS/images/")]
                self.assertEqual(len(img_entries), 1)
                self.assertEqual(zf.read(img_entries[0]), SAMPLE_PNG)

                ch1 = zf.read("OEBPS/ch01.xhtml").decode("utf-8")
                ch2 = zf.read("OEBPS/ch02.xhtml").decode("utf-8")
                self.assertIn('href="ch02.xhtml#details"', ch1)
                self.assertIn('href="https://example.com/blog/about/"', ch1)
                self.assertIn('src="images/plot-', ch1)
                self.assertIn('href="ch01.xhtml"', ch2)

    def _chapter(self, body: str) -> ET.Element:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            build_epub.build_epub(root, [_write_post(root, "sample", body)], out)
            return _read_book(out)["ch01.xhtml"].find(f".//{XHTML}div[@class='chapter-body']")

    def test_left_out_end_tags_are_implied(self) -> None:
        chapter = self._chapter(
            "<p>One<p>Two <em>words</em><ul><li>First<li>Second <b>bold<li>Third</ul>"
            "<dl><dt>Term<dd>Meaning<dt>Other<dd>More</dl>"
            "<table><thead><tr><th>A<th>B<tbody><tr><td>1<td>2<tr><td><ul><li>x</ul><td><p>4</table>"
            "<p>Last<div>Block</div>"
        )
        self.assertEqual([el.tag.removeprefix(XHTML) for el in chapter], ["p", "p", "ul", "dl", "table", "p", "div"])
        self.assertEqual(["".join(li.itertext()) for li in chapter.find(f"{XHTML}ul")], ["First", "Second bold", "Third"])
        self.assertEqual([el.tag.removeprefix(XHTML) for el in chapter.find(f"{XHTML}dl")], ["dt", "dd", "dt", "dd"])
        rows = [["".join(cell.itertext()) for cell in row] for row in chapter.iter(f"{XHTML}tr")]
        self.assertEqual(rows, [["A", "B"], ["1", "2"], ["x", "4"]])
        self.assertEqual(
            [el.tag.removeprefix(XHTML) for el in chapter.find(f"{XHTML}table")], ["thead", "tbody"]
        )

    def test_inline_svg_keeps_names_styles_and_references(self) -> None:
        chapter = self._chapter(
            '<svg viewBox="0 0 9 9" preserveAspectRatio="none"><style>.a > .b { fill: red }</style>'
            '<linearGradient id="g" gradientUnits="userSpaceOnUse"/><use xlink:href="#g"/>'
            '<foreignObject><div class="label">Text<br></div></foreignObject></svg>'
        )
        svg = chapter.find(f"{SVG}svg")
        self.assertEqual(svg.attrib, {"viewBox": "0 0 9 9", "preserveAspectRatio": "none"})
        self.assertEqual(svg.findtext(f"{SVG}style"), ".a > .b { fill: red }")
        self.assertEqual(svg.find(f"{SVG}linearGradient").get("gradientUnits"), "userSpaceOnUse")
        self.assertEqual(svg.find(f"{SVG}use").get(XLINK_HREF), "#g")
        self.assertEqual(svg.findtext(f"{SVG}foreignObject/{XHTML}div"), "Text")

    def test_only_attributes_xhtml_allows_are_kept(self) -> None:
        inline = "data:image/gif;base64,R0lGODlhAQABAAAAACw="
        chapter = self._chapter(
            '<div id="refs" class="references" entry-spacing="0" data-style="apa" aria-label="Sources" onclick="x()">'
            '<table border="1" WIDTH="300"><tr><td align="right" colspan="2">1</td></tr></table></div>'
            f'<p><img src="{inline}" width="100%" height="40%" style="border: 0" loading="lazy" srcset="{inline} 2x">'
            f'<img src="{inline}" alt="Dot" width="4" height="3"></p>'
            '<p><math display="block"><mo stretchy="false">(</mo></math></p>'
        )
        self.assertEqual(
            chapter.find(f"{XHTML}div").attrib,
            {"id": "refs", "class": "references", "data-style": "apa", "aria-label": "Sources"},
        )
        self.assertEqual(chapter.find(f".//{XHTML}table").attrib, {"style": "width: 300px"})
        self.assertEqual(chapter.find(f".//{XHTML}td").attrib, {"colspan": "2"})
        self.assertEqual(
            [img.attrib for img in chapter.iter(f"{XHTML}img")],
            [
                {"src": inline, "alt": "", "style": "width: 100%; border: 0"},
                {"src": inline, "alt": "Dot", "width": "4", "height": "3"},
            ],
        )
        math = chapter.find(f".//{MATHML}math")
        self.assertEqual((math.get("display"), math.find(f"{MATHML}mo").get("stretchy")), ("block", "false"))

    def test_code_stays_readable_without_the_theme_styles(self) -> None:
        chapter = self._chapter(
            '<div class="highlight"><pre><code><span class="line"><span class="ln">1</span>'
            '<span class="cl">end module</span></span></code></pre></div>'
            '<div class="code-tabs"><div class="code-tabs__list" role="tablist">'
            '<button role="tab" id="t1">Pixi</button><button role="tab" id="t2">uv</button></div>'
            '<div role="tabpanel" aria-labelledby="t1"><pre>pixi add numpy</pre></div>'
            '<div role="tabpanel" aria-labelledby="t2" hidden><pre>uv add numpy</pre></div></div>'
        )
        self.assertEqual("".join(chapter.find(f".//{XHTML}code").itertext()), "1  end module")
        self.assertEqual(
            ["".join(el.itertext()) for el in chapter][1:], ["Pixi", "pixi add numpy", "uv", "uv add numpy"]
        )

    def test_a_listing_does_not_have_the_size_that_web_pages_use(self) -> None:
        size = "--code-lines: 2; --code-columns: 8; --code-visibility: auto"
        listing = '<div class="highlight"><pre><code>pixi add\nnumpy</code></pre></div>'
        chapter = self._chapter(
            f'<div class="code-block" data-lang="sh" style="{size}">{listing}</div>'
            f'<div class="code-block" style="{size}; color: red">{listing}</div>'
        )
        self.assertEqual(
            [block.attrib for block in chapter],
            [{"class": "code-block", "data-lang": "sh"}, {"class": "code-block", "style": "color: red"}],
        )

    def test_unknown_tag_names_keep_their_content(self) -> None:
        self.assertEqual("".join(self._chapter("<p>Mail <o:p>me</o:p> now</p>").itertext()), "Mail me now")

    def test_links_lead_to_the_book_or_the_web(self) -> None:
        chapters = {"/posts/part-one/": "ch01.xhtml", "/posts/part-two/": "ch02.xhtml"}

        def rewrite(href: str, origin: str = "https://example.com", base_path: str = "") -> str | None:
            return build_epub._rewrite_href(href, "/posts/part-one/", origin, chapters, base_path=base_path)

        for href, expected in {
            "#here": "#here",
            "/posts/part-two/?from=toc#details": "ch02.xhtml#details",
            "../part-two": "ch02.xhtml",
            "?print=1": "ch01.xhtml",
            "HTTPS://example.com/posts/part-two/": "ch02.xhtml",
            "/search/?q=fortran#results": "https://example.com/search/?q=fortran#results",
            "/files/a%20plot.pdf": "https://example.com/files/a%20plot.pdf",
            "/files/a plot.pdf": "https://example.com/files/a%20plot.pdf",
            "//cdn.example.org/x": "https://cdn.example.org/x",
            "https://example.org/a?b=c": "https://example.org/a?b=c",
            "mailto:ada@example.com": "mailto:ada@example.com",
            "tel:+3545554321": "tel:+3545554321",
            "javascript:alert(1)": None,
            "file:///etc/passwd": None,
            "http://[broken": None,
        }.items():
            with self.subTest(href=href):
                self.assertEqual(rewrite(href), expected)
        self.assertEqual(rewrite("/blog/posts/part-two/", base_path="/blog"), "ch02.xhtml")
        self.assertEqual(rewrite("/blog/about/", base_path="/blog"), "https://example.com/blog/about/")
        self.assertEqual(rewrite("/about/", base_path="/blog"), "https://example.com/about/")
        self.assertEqual(rewrite("../part-two/", origin=""), "ch02.xhtml")
        self.assertEqual(rewrite("/about/", origin=""), "/about/")
        self.assertIsNone(self._chapter('<a href="javascript:alert(1)">x</a>').find(f"{XHTML}a").get("href"))

    def test_links_to_what_a_chapter_leaves_out_lead_to_the_web(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            paths = [
                _write_post(
                    root,
                    "one",
                    '<p id="here"><a href="#here">1</a> <a href="#comments">2</a> <a href="#%C3%A9t%C3%A9">3</a> '
                    '<a href="/posts/two/#later">4</a> <a href="/posts/two/#sharing">5</a></p>'
                    '<p id="\u00e9t\u00e9">6</p>',
                ),
                _write_post(
                    root, "two", '<h2 id="later">Later</h2><div id="sharing" class="sharing-icons">Share</div>'
                ),
            ]
            build_epub.build_epub(root, paths, out)
            chapter = _read_book(out)["ch01.xhtml"].find(f".//{XHTML}div[@class='chapter-body']")
        self.assertEqual(
            [a.get("href") for a in chapter.iter(f"{XHTML}a")],
            [
                "#here",
                "https://example.com/posts/one/#comments",
                "#%C3%A9t%C3%A9",
                "ch02.xhtml#later",
                "https://example.com/posts/two/#sharing",
            ],
        )
        # Without an address on the web, the start of the chapter is as close as a link can get.
        self.assertEqual(
            build_epub._rewrite_href(
                "#comments", "/posts/one/", "", {"/posts/one/": "ch01.xhtml"}, chapter_ids={"ch01.xhtml": {"here"}}
            ),
            "ch01.xhtml",
        )

    def test_what_a_book_may_not_hold_becomes_a_link(self) -> None:
        inline = "data:image/gif;base64,R0lGODlhAQABAAAAACw="
        chapter = self._chapter(
            f'<p><img src="{inline}" alt="Dot"></p>'
            '<p><img src="https://cdn.example.org/a%20b.png" alt="Remote  plot"></p>'
            '<p><a href="https://ci.example.org/"><img src="https://cdn.example.org/ci.svg" alt="Passing"></a></p>'
            '<div id="talk" style="height:0;padding-bottom:56%">'
            '<iframe src="https://www.youtube.com/embed/H58LOUDPpaU?start=0" title="A talk"></iframe></div>'
            '<iframe src="/widget/"></iframe>'
        )
        self.assertEqual([img.get("src") for img in chapter.iter(f"{XHTML}img")], [inline])
        self.assertEqual(
            [(a.get("href"), "".join(a.itertext())) for a in chapter.iter(f"{XHTML}a")],
            [
                ("https://cdn.example.org/a%20b.png", "Remote plot"),
                ("https://ci.example.org/", "[Passing]"),
                ("https://www.youtube.com/watch?v=H58LOUDPpaU", "A talk"),
                ("https://example.com/widget/", "https://example.com/widget/"),
            ],
        )
        self.assertEqual(chapter.find(f"{XHTML}div").attrib, {"id": "talk"})

    def test_media_and_objects_become_links(self) -> None:
        playlist = "https://www.youtube.com/embed/videoseries?list=PL123"
        live = "https://www.youtube.com/embed/live_stream?channel=UC1"
        chapter = self._chapter(
            '<video controls title="Demo"><source src="/media/demo.mp4"><track src="/media/demo.vtt">No video.</video>'
            '<audio src="https://cdn.example.org/talk.mp3" aria-label="Talk"></audio>'
            '<object data="/files/paper.pdf"><param name="view" value="Fit"></object>'
            '<object data="/files/chart.svg"><p>The chart as text</p></object>'
            '<embed src="/files/model.glb">'
            f'<iframe src="{playlist}"></iframe><iframe src="{live}"></iframe>'
            '<a href="/watch/"><video src="/media/demo.mp4" title="Preview"></video></a>'
        )
        self.assertEqual(
            [(a.get("href"), "".join(a.itertext())) for a in chapter.iter(f"{XHTML}a")],
            [
                ("https://example.com/media/demo.mp4", "Demo"),
                ("https://cdn.example.org/talk.mp3", "Talk"),
                ("https://example.com/files/paper.pdf", "https://example.com/files/paper.pdf"),
                ("https://example.com/files/model.glb", "https://example.com/files/model.glb"),
                (playlist, playlist),
                (live, live),
                ("https://example.com/watch/", "[Preview]"),
            ],
        )
        self.assertEqual([p.text for p in chapter.iter(f"{XHTML}p")], ["The chart as text"])

    def test_addresses_that_make_no_sense_leave_their_text(self) -> None:
        chapter = self._chapter(
            '<p><img src="http://[broken" alt="A plot"></p>'
            '<p><iframe src="http://[broken" title="A frame"></iframe></p>'
        )
        self.assertEqual([p.text for p in chapter], ["[A plot]", "[A frame]"])

    def test_copies_of_an_image_are_packed_once(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            paths = [_write_post(root, slug, '<p><img src="Plot%201.PNG" alt="Plot"></p>') for slug in ("one", "two")]
            for slug in ("one", "two"):
                (root / "posts" / slug / "Plot 1.PNG").write_bytes(SAMPLE_PNG)
            build_epub.build_epub(root, paths, out)
            with zipfile.ZipFile(out, "r") as zf:
                images = [name.removeprefix("OEBPS/") for name in zf.namelist() if name.startswith("OEBPS/images/")]
            book = _read_book(out)
        self.assertEqual(len(images), 1)
        self.assertRegex(images[0], r"^images/plot-1-[0-9a-f]{10}\.png$")
        shown = [book[name].find(f".//{XHTML}img").get("src") for name in ("ch01.xhtml", "ch02.xhtml")]
        self.assertEqual(shown, images * 2)
        items = book["content.opf"].iter("{http://www.idpf.org/2007/opf}item")
        self.assertEqual([el.get("href") for el in items if el.get("media-type") == "image/png"], images)

    def test_images_say_where_the_site_keeps_them(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            path = _write_post(
                root,
                "plots",
                '<p><img src="My%20plot.png" alt="Beside the post"></p>'
                '<p><img src="/blog/images/plot.webp?v=2" data-src="/other.png" alt="With a copy for e-ink"></p>'
                '<p><img src="https://example.com/blog/images/plot.png?v=2" alt="With the name of the server"></p>'
                '<p><img src="data:image/gif;base64,R0lGODlh" alt="In the page"></p>',
            )
            (root / "posts" / "plots" / "My plot.png").write_bytes(SAMPLE_PNG)
            (root / "images").mkdir()
            for name in ("plot.png", "plot.webp"):
                (root / "images" / name).write_bytes(SAMPLE_PNG)
            build_epub.build_epub(root, [path], out, base_path="/blog")
            chapter = _read_book(out)["ch01.xhtml"]
        self.assertEqual(
            [el.get("data-src") for el in chapter.iter(f"{XHTML}img")],
            ["/blog/posts/plots/My%20plot.png", "/blog/images/plot.png", "/blog/images/plot.png?v=2", None],
        )

    def test_drawings_load_nothing_from_outside_the_book(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            path = _write_post(
                root,
                "drawing",
                '<svg viewBox="0 0 9 9"><style><![CDATA[@import "https://cdn.example.org/a.css"; @font-face { '
                'font-family: F; src: url(https://cdn.example.org/f.woff2) } .a > .b { fill: red }]]></style>'
                '<g style="fill: url(/icons.svg#red); stroke: red"/>'
                '<image href="dot.png" xlink:href="dot.png"/><image href="https://cdn.example.org/dot.png"/>'
                '<use href="/icons.svg#star"/><use href="#g"/><a xlink:href="/about/"><text>About</text></a>'
                "<foreignObject><p>Text</p><math><mi>x</mi></math><svg><g/></svg></foreignObject></svg>",
            )
            (root / "posts" / "drawing" / "dot.png").write_bytes(SAMPLE_PNG)
            build_epub.build_epub(root, [path], out)
            svg = _read_book(out)["ch01.xhtml"].find(f".//{SVG}svg")
        self.assertEqual(svg.findtext(f"{SVG}style"), "@font-face { font-family: F;} .a > .b { fill: red }")
        self.assertEqual(svg.find(f"{SVG}g").attrib, {"style": "stroke: red"})
        self.assertEqual(len(svg.findall(f"{SVG}image")), 1)
        image = svg.find(f"{SVG}image")
        self.assertRegex(image.get("href"), r"^images/dot-[0-9a-f]{10}\.png$")
        self.assertEqual(image.get(XLINK_HREF), image.get("href"))
        self.assertEqual([el.attrib for el in svg.iter(f"{SVG}use")], [{}, {"href": "#g"}])
        self.assertEqual(svg.find(f"{SVG}a").get(XLINK_HREF), "https://example.com/about/")
        self.assertEqual(
            [el.tag for el in svg.find(f"{SVG}foreignObject")], [f"{XHTML}p", f"{MATHML}math", f"{SVG}svg"]
        )

    def test_styles_and_image_maps_load_nothing_from_outside_the_book(self) -> None:
        chapter = self._chapter(
            '<div style="color: red; background: url(/x;y.png) no-repeat; margin: 0">1</div>'
            """<div style="background: URL('a.png')">2</div><div style="fill: url( #g )">3</div>"""
            '<div style="background: url(data:image/gif;base64,R0lGODlh)">4</div>'
            '<map name="m"><area shape="rect" coords="0,0,1,1" href="/about/" alt="About"></map>'
        )
        self.assertEqual(
            [el.attrib for el in chapter.iter(f"{XHTML}div") if el is not chapter],
            [
                {"style": "color: red; margin: 0"},
                {},
                {"style": "fill: url( #g )"},
                {"style": "background: url(data:image/gif;base64,R0lGODlh)"},
            ],
        )
        self.assertEqual(chapter.find(f"{XHTML}map").attrib, {"name": "m"})
        self.assertEqual(chapter.find(f".//{XHTML}area").get("href"), "https://example.com/about/")

    def test_ids_are_unique(self) -> None:
        chapter = self._chapter(
            '<p id="a">1</p><p id="a">2</p><p id="">3</p><p id="two words">4</p>'
            '<div><a name="old">5</a><a name="other" id="new">6</a><a name="a">7</a><a href="#old">8</a></div>'
        )
        self.assertEqual([el.attrib for el in chapter.iter(f"{XHTML}p")], [{"id": "a"}, {}, {}, {}])
        self.assertEqual(
            [el.attrib for el in chapter.iter(f"{XHTML}a")], [{"id": "old"}, {"id": "new"}, {}, {"href": "#old"}]
        )

    def test_old_and_unfinished_html_becomes_xhtml(self) -> None:
        chapter = self._chapter(
            "<ruby>\u6f22<rp>(<rt>kan<rp>)</ruby><table><caption>T<col><col><tr><td>1</table><p>One<hr/>"
            '<center>Two</center><p><font color="red">Red</font> <tt>x</tt> <strike>y</strike> '
            '<acronym title="Application Programming Interface">API</acronym></p>'
        )
        tags = [[el.tag.removeprefix(XHTML) for el in parent] for parent in (chapter, *chapter)]
        self.assertEqual(
            tags,
            [
                ["ruby", "table", "p", "hr", "div", "p"],
                ["rp", "rt", "rp"],
                ["caption", "colgroup", "tr"],
                [],
                [],
                [],
                ["code", "s", "abbr"],
            ],
        )
        self.assertEqual(len(chapter.findall(f".//{XHTML}colgroup/{XHTML}col")), 2)
        self.assertEqual("".join(chapter[-1].itertext()), "Red x y API")

    def test_task_lists_show_what_is_done(self) -> None:
        chapter = self._chapter(
            '<ul><li><input type="checkbox" checked disabled> Done<li><input type="checkbox" disabled> Open</ul>'
            '<p><input type="text" value="gone"></p>'
        )
        self.assertEqual(["".join(li.itertext()) for li in chapter.iter(f"{XHTML}li")], ["\u2611 Done", "\u2610 Open"])
        self.assertEqual("".join(chapter.find(f"{XHTML}p").itertext()), "")

    def test_tabs_inside_a_tab_appear_once(self) -> None:
        def tabs(name: str, content: str) -> str:
            return (
                f'<div class="code-tabs"><div role="tablist"><button role="tab" id="{name}">{name}</button></div>'
                f'<div role="tabpanel" aria-labelledby="{name}">{content}</div></div>'
            )

        chapter = self._chapter(tabs("Outer", tabs("Inner", "<pre>code</pre>")))
        self.assertEqual(["".join(el.itertext()) for el in chapter], ["Outer", "Inner", "code"])

    def test_series_names_never_share_a_book(self) -> None:
        # layouts/partials/series-epub-href.html makes the same names.
        for slug, name in {
            "fortran-python": "series-fortran-python.epub",
            "home...": "series-home.epub",
            "bridging-fortran--python": "series-bridging-fortran-python.epub",
            "c": "series-c.epub",
            "c++": "series-c++.epub",
            "c#": "series-c-951a4d36.epub",
            "\u5165\u9580": "series-book-d260f6e6.epub",
            "\u5fdc\u7528": "series-book-b691237e.epub",
        }.items():
            with self.subTest(slug=slug):
                self.assertEqual(build_epub._series_filename(slug), name)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out_dir = Path(tmp) / "epubs"
            _write_post(root, "c#", "<p>Text</p>")
            for slug in ("c", "c#"):
                page = root / "series" / slug / "index.html"
                page.parent.mkdir(parents=True)
                page.write_text(f'<h1>{slug.upper()}</h1><a class="series-part" href="/posts/c%23/">Part</a>')
            with contextlib.redirect_stdout(io.StringIO()):
                for args in (["--all-series"], ["--series", "c#", "--out", str(out_dir / "one.epub")]):
                    self.assertEqual(build_epub.main(["--site", str(root), "--out-dir", str(out_dir), *args]), 0)
            title = ".//{http://purl.org/dc/elements/1.1/}title"
            self.assertEqual(
                {path.name: _read_book(path)["content.opf"].findtext(title) for path in out_dir.iterdir()},
                {"series-c.epub": "C", "series-c-951a4d36.epub": "C#", "one.epub": "C#"},
            )

    def test_impossible_dates_fall_back(self) -> None:
        self.assertEqual(build_epub._normalize_iso_timestamp("0001-01-01T00:00:00Z"), "0001-01-01T00:00:00Z")
        for raw in ("0001-01-01T00:00:00+05:00", "2026-13-45", "yesterday"):
            with self.subTest(raw=raw):
                self.assertEqual(build_epub._normalize_iso_timestamp(raw), build_epub.DEFAULT_MODIFIED_ISO)

    def test_a_page_is_no_image(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            _write_site(root)
            assets = build_epub.AssetRegistry(root)
            self.assertIsNone(assets.add_image("/posts/part-one", "/posts/part-two/"))
            self.assertEqual(assets.assets, [])

    def test_repeated_posts_and_heading_ids_appear_once(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            path = _write_post(root, "twice", '<h2 id="a">First</h2><h2 id="a">Second</h2>')
            build_epub.build_epub(root, [path, "posts/twice"], out)
            book = _read_book(out)
            self.assertEqual(sorted(name for name in book if name.startswith("ch")), ["ch01.xhtml"])
            toc = book["nav.xhtml"].find(f".//{XHTML}nav[@id='toc']")
            self.assertEqual([a.text for a in toc.iter(f"{XHTML}a")], ["twice", "First"])

    def test_failed_write_leaves_the_previous_book(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out = Path(tmp) / "book.epub"
            out.write_bytes(b"previous")
            path = _write_post(root, "sample", "<p>Text</p>")
            with mock.patch.object(zipfile.ZipFile, "writestr", side_effect=OSError("disk full")):
                with self.assertRaises(OSError):
                    build_epub.build_epub(root, [path], out)
            self.assertEqual(out.read_bytes(), b"previous")
            self.assertEqual([p.name for p in Path(tmp).iterdir() if p.suffix == ".part"], [])

    def test_cli_names_the_book_it_could_not_write(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            out_dir = Path(tmp) / "epubs"
            _write_site(root)
            broken = root / "series" / "broken"
            broken.mkdir(parents=True)
            (broken / "index.html").write_text('<h1>Broken</h1><a class="series-part" href="/posts/gone/">Gone</a>')

            def run(*args: str) -> tuple[int, str, str]:
                stdout, stderr = io.StringIO(), io.StringIO()
                with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                    code = build_epub.main(["--site", str(root), "--out-dir", str(out_dir), *args])
                return code, stdout.getvalue(), stderr.getvalue()

            code, stdout, stderr = run("--all-series")
            self.assertEqual(code, 1)
            self.assertIn("series-fortran-python.epub (2 chapters)", stdout)
            self.assertIn("series-broken.epub: Article HTML not found", stderr)
            code, stdout, _ = run("--slug", "part-one")
            self.assertEqual(code, 0)
            self.assertIn("part-one.epub (1 chapter)", stdout)
            self.assertEqual(run("--series", "nowhere")[0], 1)

    def test_accessibility_metadata_and_dpub_aria_roles_are_factual(self) -> None:
        def meta_values(opf_root: ET.Element, prop: str) -> list[str]:
            return [
                (el.text or "").strip()
                for el in opf_root.findall(f".//{OPF}metadata/{OPF}meta[@property='{prop}']")
            ]

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "public"
            (root / "img").mkdir(parents=True)
            (root / "img" / "a.png").write_bytes(SAMPLE_PNG)

            # 1. Text-only book: no visual accessMode, no alternativeText, no MathML.
            text_post = _write_post(root, "plain", "<h2 id='s1'>Section</h2><p>Pure text.</p>")
            text_epub = Path(tmp) / "plain.epub"
            build_epub.build_epub(root, [text_post], text_epub)
            plain_book = _read_book(text_epub)
            opf = plain_book["content.opf"]
            self.assertEqual(meta_values(opf, "schema:accessMode"), ["textual"])
            self.assertEqual(meta_values(opf, "schema:accessModeSufficient"), ["textual"])
            feats = meta_values(opf, "schema:accessibilityFeature")
            for required in ("displayTransformability", "readingOrder", "structuralNavigation", "tableOfContents"):
                self.assertIn(required, feats)
            self.assertNotIn("MathML", feats)
            self.assertNotIn("alternativeText", feats)
            self.assertEqual(meta_values(opf, "schema:accessibilityHazard"), ["none"])
            self.assertTrue(meta_values(opf, "schema:accessibilitySummary"))

            # 2. Math + described image + footnotes + bibliography: factual MathML, alternativeText, DPUB-ARIA roles.
            rich_body = (
                "<p>Note<sup id='fnref:1'><a class='footnote-ref' href='#fn:1'>1</a></sup> and "
                "<math><mi>E</mi><mo>=</mo><mi>m</mi><msup><mi>c</mi><mn>2</mn></msup></math>.</p>"
                "<p><img src='/img/a.png' alt='Sample curve'><img src='/img/a.png' alt=''></p>"
                "<div id='refs'><div id='ref-knuth' class='csl-entry'>Knuth (1984) "
                "<a class='citation-backref' href='#fnref:1'>&#8617;</a></div></div>"
                "<div class='footnotes'><ol><li id='fn:1'><p>Body "
                "<a class='footnote-backref' href='#fnref:1'>&#8617;</a></p></li></ol></div>"
            )
            rich_post = _write_post(root, "rich", rich_body)
            rich_epub = Path(tmp) / "rich.epub"
            build_epub.build_epub(root, [rich_post], rich_epub)
            rich_book = _read_book(rich_epub)
            rich_opf = rich_book["content.opf"]
            self.assertEqual(meta_values(rich_opf, "schema:accessMode"), ["textual", "visual"])
            self.assertEqual(meta_values(rich_opf, "schema:accessModeSufficient"), ["textual", "textual,visual"])
            rich_feats = meta_values(rich_opf, "schema:accessibilityFeature")
            self.assertIn("MathML", rich_feats)
            self.assertIn("alternativeText", rich_feats)

            nav_toc = rich_book["nav.xhtml"].find(f".//{XHTML}nav[@id='toc']")
            self.assertIsNotNone(nav_toc)
            self.assertEqual(nav_toc.get("role"), "doc-toc")
            self.assertEqual(nav_toc.get("aria-labelledby"), "toc-heading")

            ch1 = rich_book["ch01.xhtml"]
            chapter_sec = ch1.find(f".//{XHTML}section[@role='doc-chapter']")
            self.assertIsNotNone(chapter_sec)
            self.assertEqual(chapter_sec.get("{http://www.idpf.org/2007/ops}type"), "chapter")
            self.assertIsNotNone(chapter_sec.find(f"{XHTML}article"))
            noteref = ch1.find(f".//{XHTML}a[@class='footnote-ref']")
            self.assertEqual(noteref.get("role"), "doc-noteref")
            endnotes = ch1.find(f".//{XHTML}div[@class='footnotes']")
            self.assertEqual(endnotes.get("role"), "doc-endnotes")
            self.assertEqual(endnotes.get("{http://www.idpf.org/2007/ops}type"), "endnotes")
            backrefs = ch1.findall(f".//{XHTML}a[@role='doc-backlink']")
            self.assertEqual(len(backrefs), 2)
            bib = ch1.find(f".//{XHTML}div[@id='refs']")
            self.assertEqual(bib.get("role"), "doc-bibliography")
            self.assertEqual(bib.get("{http://www.idpf.org/2007/ops}type"), "bibliography")

            # 3. Missing-alt image and unlabelled SVG must NOT claim alternativeText or textual-only sufficiency.
            missing_body = (
                "<p><img src='/img/a.png'></p>"
                "<svg width='10' height='10'><rect width='10' height='10'/></svg>"
            )
            missing_post = _write_post(root, "missing-alt", missing_body)
            missing_epub = Path(tmp) / "missing.epub"
            build_epub.build_epub(root, [missing_post], missing_epub)
            missing_opf = _read_book(missing_epub)["content.opf"]
            self.assertEqual(meta_values(missing_opf, "schema:accessMode"), ["textual", "visual"])
            self.assertEqual(meta_values(missing_opf, "schema:accessModeSufficient"), ["textual,visual"])
            self.assertNotIn("alternativeText", meta_values(missing_opf, "schema:accessibilityFeature"))
            self.assertIn("2 visual elements lack alternative text.", meta_values(missing_opf, "schema:accessibilitySummary")[0])

            # 4. OPF package xml:lang, AA contrast on code line numbers, and empty <th> demotion to <td>.
            xml_lang = "{http://www.w3.org/XML/1998/namespace}lang"
            self.assertEqual(opf.get(xml_lang), "en")
            with zipfile.ZipFile(text_epub, "r") as zf:
                css = zf.read("OEBPS/style.css").decode("utf-8")
            self.assertIn(".ln {\n  color: #595959;\n}", css)
            self.assertNotIn("color: #777;", css)

            table_chapter = self._chapter(
                "<table><thead><tr>"
                '<th scope="col" abbr="empty"></th>'
                '<th scope="col">&nbsp;</th>'
                '<th scope="col" aria-label="Status"></th>'
                '<th scope="col">Metric</th>'
                "</tr></thead><tbody><tr><td>a</td><td>b</td><td>c</td><td>1</td></tr></tbody></table>"
            )
            header_cells = list(table_chapter.findall(f".//{XHTML}thead/{XHTML}tr/*"))
            self.assertEqual([c.tag.removeprefix(XHTML) for c in header_cells], ["td", "td", "th", "th"])
            self.assertNotIn("scope", header_cells[0].attrib)
            self.assertNotIn("abbr", header_cells[0].attrib)
            self.assertNotIn("scope", header_cells[1].attrib)
            self.assertEqual(header_cells[2].get("aria-label"), "Status")
            self.assertEqual(header_cells[3].get("scope"), "col")


if __name__ == "__main__":
    unittest.main()
