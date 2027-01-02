# Upgrading

What to look at in your site when you move to a new version of the theme. The [changelog](../CHANGELOG.md) lists every change.

---

## From Version 5.1 to 5.2

There is nothing to set. A person who opens a feed in a browser gets a page with a link to each entry again. Since version 158 of November 2026, Chrome shows a feed without one, because it no longer runs XSLT, which made the page. Firefox and Safari [plan to drop it](https://developer.chrome.com/docs/web-platform/deprecating-xslt) too.

- **Your own `layouts/_default/rss.xml` or `layouts/_default/list.atom.xml`:** Copy it from the theme again, or take over three lines. Write `{{- $view := partial "feed-page.html" . }}` above the line that prints `<?xml`, `{{ $view.stylesheet }}` in place of the line with `xml-stylesheet`, and `{{ $view.script }}` right above `</rss>` or `</feed>`. Until then, Firefox still shows your RSS feed with `static/rss.xsl`, which stays in the theme for such copies.
- **Your `_headers` file:** Take out a rule that gives a feed a `Content-Type` such as `application/atom+xml`. Firefox downloads such a feed, and Chrome shows its source. With `application/xml`, both show the page, and feed readers take it too.
- **If you run `scripts/check-site.ts`:** It reports such a rule, a feed that depends on XSLT, and a feed whose stylesheet or script is not there.
- **Your `Content-Security-Policy`:** The page needs `'self'` in `script-src` and in `style-src`.
- **Your own translations:** The text `feedNotice` in `i18n/` is new.

---

## From Version 5.0 to 5.1

There is nothing to set. A phone answers sooner while the scripts of a long article start. Words after a formula can be highlighted and quoted also where MathJax draws in the browser.

- **Your own `layouts/partials/javascript.html`:** Copy it from the theme again. The links to the lines of a listing have a script of their own now, `assets/js/code-lines.ts`, which an older copy does not load.
- **Highlights that go over a formula:** Where MathJax draws in the browser, the list of notes can say that such a highlight is "no longer in the text". Highlight the passage again. Nothing changes on a site that [draws its formulas when it is built](features.md#formulas-from-the-build).

---

## From Version 4 to 5

A site that loads the theme as a [Hugo Module](../README.md#option-a-hugo-modules-recommended) has to change a path. With a Git submodule, there is nothing to set. The last two points are for sites with templates or styles of their own.

- **A Hugo Module:** The path of the theme ends in `/v5` now. Write `path = "github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/v5"` below `[[module.imports]]`, and run `hugo mod get -u` and then `hugo mod tidy`. You can name a release by its number from now on, for example `hugo mod get github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/v5@v5.0.0`.
- **With the old path:** Your site still builds, and stays at the commit of version 4 that its `go.mod` names. `hugo mod get -u` changes nothing there, and does not say so. A new site cannot load the theme from the old path: Go answers `no matching versions for query "upgrade"`.
- **Your own `layouts/_default/single.html` or `layouts/posts/single.html`:** Copy it from the theme again. The `<main>` of a page with the [catalog of packages](features.md#maintained-packages-catalog) has the class `post--packages` now. Without it, the page has a gap above and below the catalog.
- **Your own styles with `:has(.packages-catalog)`:** Ask for that class instead. A rule such as `.post:has(.packages-catalog) p` makes long articles slow on a phone while they load. See [Performance](../CONTRIBUTING.md#performance--progressive-enhancement).

---

## From Version 4.56 to 4.57

There is nothing to set. The viewer for pictures has a button **Actual size** when a picture is larger than the window. See [Actual size](features.md#dark-aware-scientific-plots-diagrams--drawings).

- **Your own `layouts/partials/script-i18n.html`:** Copy it from the theme again, or add `"imageViewerActualSize"` to its list.
- **Your own translations:** The text `imageViewerActualSize` in `i18n/` is new.

---

## From Version 4.55 to 4.56

There is nothing to set. The scripts of the theme now turn text into markup and into addresses of scripts through one [Trusted Types](https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API) policy, so your site can refuse all other text there.

- **To turn this on:** Use version 4.56.1 or newer, and add `require-trusted-types-for 'script'; trusted-types hello-friend-ng-hz default` to your `Content-Security-Policy`. All scripts of a page share the policy, so the header needs no `'allow-duplicates'`.
- **With version 4.56.0:** Leave these two directives out. Only the first script of a page gets its policy there, and the browser refuses the next one. Books do not open then, and search, link previews, and reading offline can stop as well.

---

## From Version 4.52 to 4.53

There is nothing to set. Sites with `[params.antics]` get a small **analytics: on** button in the footer, with which a visitor turns the count off. See [Antics](features.md#antics).

- **Your own `layouts/partials/footer.html`:** Copy it from the theme again, or add `<button type="button" hidden class="analytics-switch" data-antics-switch></button>` to yours.
- **Your own privacy page:** The browser keeps the word `off` under `antics` in its local storage after a visitor has turned the count off, and nothing before that.
- **A footer without the button:** Set `visitorSwitch = false` under `[params.antics]`.

---

## From Version 4.46 to 4.47

There is nothing to set. Sites with `[params.epub]` and a `layout: "reader"` page can now publish an [OPDS 2.0](features.md#reading-the-books-in-the-browser-layout-reader) catalog at `/read/opds.json` by adding `"OPDS"` to `outputs` on the reader page (or via `[[cascade]]` targeting `"/read"`). When enabled, the theme emits `<link rel="catalog" type="application/opds+json" href="...">` in `<head>`, links the catalog from `/read/` and `/feeds/`, and validates the catalog and its book/cover links in `scripts/check-site.ts`.

- **Your own `layouts/partials/head.html`, `layouts/_default/reader.html`, or `layouts/_default/feeds.html`:** Copy them from the theme again so the OPDS discovery and subscription links take effect.
- **Your own translations:** The text `readerOpdsCatalog` in `i18n/` is new.
- **Static hosting headers:** Serve `/read/opds.json` with `Content-Type: application/opds+json; charset=utf-8` in `static/_headers`.

---

## From Version 4.39 to 4.40

There is nothing to set. Sites with `[params.search] enable = true` now keep the native `<dialog>` command palette available even when DocSearch is enabled (via `Ctrl+Shift+P` / `Cmd+Shift+P`, `>`, or the footer **Commands** button), overflowing multi-line code blocks offer a **Wrap** / **Unwrap** toggle, article citation panels offer one-click plain-text copy plus offline `.ris`, `.bib`, and `.json` (CSL-JSON) downloads, heading anchor links copy their section URL on click, and print styles show external prose link URLs inline.

- **Speculation Rules:** Add `"SpeculationRules"` to `[outputs].home` to publish `/speculation-rules.json` and pair it with `Speculation-Rules: "/speculation-rules.json"` and `Content-Type: application/speculationrules+json; charset=utf-8` in `static/_headers`.
- **Web App Manifest:** Add `"WebManifest"` to `[outputs].home` and configure `[params.manifest]` (icons with `any` and `maskable` purposes, plus optional `shortcuts`) to generate `/site.webmanifest` from `hugo.toml` instead of maintaining a static file.
- **Your own copies of templates:** If your site overrides `layouts/partials/cite-this-page.html`, `layouts/partials/command-palette.html`, `layouts/partials/favicons.html`, `layouts/partials/footer.html`, `layouts/partials/javascript.html`, `layouts/partials/keyboard-shortcuts.html`, or `layouts/partials/script-i18n.html`, copy them from the theme again.
- **Your own translations:** The texts `commands`, `shortcutOpenCommands`, `wrapCode`, `unwrapCode`, `wrapCodeLabel`, `unwrapCodeLabel`, `codeLinesWrapped`, and `codeLinesUnwrapped` in `i18n/` are new.

---

## From Version 4.38 to 4.39

There is nothing to set. The theme now emits RFC 4287 Atom 1.0 feeds (opt-in via `[outputs]`), `fediverse:creator` meta tags, Highwire Press `citation_*` metadata, and richer Schema.org JSON-LD (`BlogPosting`, `BreadcrumbList`, `WebSite`, `SearchAction`, `wordCount`, `timeRequired`, `keywords`, `articleSection`), and guards MathJax dynamic font loads across rapid chapter changes in the reader.

- **Atom 1.0 feeds:** Add `"Atom"` to `home`, `section`, and `term` under `[outputs]` in site config to publish `/atom.xml` and section/taxonomy `atom.xml` feeds, and pass `--require-atom` to `scripts/check-site.ts`. `scripts/notify-hub.ts` automatically pings WebSub hubs for changed Atom feeds.
- **LCP image priority:** Set `lcpFirstImage = true` under `[params.responsiveImages]` to add `fetchpriority="high"` and `loading="eager"` to the first inline article image (Markdown image or `figure`/`image` shortcode) when a page has no `cover` hero.
- **Fediverse author attribution:** Derived automatically from a Mastodon URL in `[params.author.sameAs]` or `[[params.social]]` (`@user@instance`), or set explicitly via `fediverse = "@user@instance"` in `[params.author]` (or per-page front matter).
- **Your own `layouts/partials/head.html` or `layouts/_default/feeds.html`:** Copy them from the theme again so the new metadata partials and Atom links take effect.

---

## From Version 4.36 to 4.37

There is nothing to set. The texts that the scripts of the theme write (search results, filters, the command palette, footnotes, code blocks, the lightbox, reading shelves, and the reader) now come from `i18n/` in the language of the site. `layouts/partials/script-i18n.html` writes them into a single non-executable `<script type="application/json" id="site-i18n">` element, so strict Content Security Policy headers stay unchanged. All seven bundled translation files (`en`, `de`, `es`, `fr`, `hi`, `it`, `pt-br`) carry the full set of 585 keys.

- **Your own `layouts/_default/baseof.html`:** Copy it from the theme again, or include `{{ partial "script-i18n.html" . }}` inside `<body>`. Without it, scripts fall back to English.
- **Your own copies of partials:** If your site overrides `archive-search.html`, `archive-year.html`, `collections.html`, `command-palette.html`, `footer.html`, `meerkat-contributions.html`, `meerkat-rollup.html`, `ookcite-reading-list.html`, `layouts/_default/_markup/render-table.html`, or `layouts/shortcodes/sembr-toggle.html`, copy them from the theme again so template-rendered strings stay aligned with the script catalog.
- **Your own translations:** Add the new keys from `i18n/en.toml` (see `layouts/partials/script-i18n.html` for the keys passed to scripts).

---

## From Version 4.30 to 4.31

There is nothing to set. Highlights in the [reader](features.md#reading-the-books-in-the-browser-layout-reader) come in four colors now, each with a name that the reader can change. The notes panel filters by color or bookmarks, and both the Markdown copy and the `.annotations` file keep the colors and custom names.

- **Your own `layouts/partials/reader-frame.html` or `layouts/partials/keyboard-shortcuts.html`:** Copy them from the theme again. The script of the reader needs the new color buttons, color name fields, and filter control in `reader-frame.html`.
- **Your own translations:** The texts `shortcutHighlightColor`, `readerCopyShownNotes`, `readerNameColors`, `readerHighlightColor`, `readerColorGreen`, `readerColorYellow`, `readerColorBlue`, `readerColorPink`, `readerShowMarks`, `readerBookmarks`, and `readerFilterEmpty` in `i18n/` are new.

---

## From Version 4.29 to 4.30

There is nothing to set. The options of the [reader](features.md#reading-the-books-in-the-browser-layout-reader) have two more fonts now, one for readers with low vision and one for readers with dyslexia. The pages of a book can also be sepia or have a high contrast. In the usual colors, links and secondary texts of an open book have a little more contrast than on the other pages.

- **Your own `layouts/partials/reader-options.html`:** Copy it from the theme again to offer the new choices.
- **Your own `layouts/partials/head.html`:** Copy it from the theme again. It publishes the files of the fonts.
- **Your own translations:** The texts `readerPaper`, `readerPaperUsual`, `readerPaperSepia`, and `readerPaperContrast` in `i18n/` are new.

---

## From Version 4.27 to 4.28

There is nothing to set. A browser [leaves out the words of listings](features.md#code-blocks-filename-headers--synced-code-tabs) that are far from the view now, so a page with much code answers sooner. The search of Safari 18 also finds words in footnotes, comments, and webmentions now.

- **Comments of Babbler:** With `loading = "lazy"` in [`[params.comments.babbler]`](features.md#babbler-paramscommentsbabbler--paramsbabbler--paramsttechcomments), the comments come when a reader has almost reached them. A long article loads about 110 KB less then. Without the setting, they come with the page, as before.
- **Pictures in `static/`:** The page states their size now, as it does for pictures in `assets/` and beside the article. So the text stays where it is when they load, and a link to a heading below them leads to the right place.
- **Your own `layouts/_default/_markup/render-codeblock.html`:** Copy it from the theme again. It counts the lines and columns of a listing. Without that, all listings are laid out at once, as before.
- **Your own styles for listings:** The space around the code is on `.highlight > pre > code` now, not on `.highlight > pre`. To change it, set `--code-pad-block` and `--code-pad-inline` on `.highlight-wrapper` and `.highlight`. A line number takes two columns more than its digits in every font. If you give `.ln` another space, a listing can get another width once it comes into view.

---

## From Version 4.26 to 4.27

There is nothing to set. The options of the [reader](features.md#reading-the-books-in-the-browser-layout-reader) have the space between letters now, and its pages follow a screen reader, the Tab key, and the search of the browser. In Safari, the notes of the reader and the page for [reading offline](features.md#reading-offline) say that the browser can delete what it has kept.

- **Your own styles for headings:** In an article, an `h2` or `h3` stands beside the link to it now, and a `<div class="heading-line heading-line--h2">` or `--h3` holds both. Screen readers passed over some headings when the link was a part of them. Set the margins and the size on this line. A color or a font for `h2` and `h3` works as before, but selectors such as `.post-content > h2` or `h2 + p` do not find these headings.
- **Your own copies of templates:** If your site has its own copy of one of these, copy it from the theme again: `layouts/_default/_markup/render-heading.html`, `layouts/_default/offline.html`, and `feed-abs-html.html`, `reader-frame.html`, and `reader-options.html` in `layouts/partials/`. The script of the reader needs the new part of `reader-frame.html`.
- **Your own translations:** The texts `readerLetters`, `readerNotesPassing`, and `offlinePassing` in `i18n/` are new, and `readerMoveNotes` has other words.

---

## From Version 4.25 to 4.26

There is nothing to set. In the [reader](features.md#reading-the-books-in-the-browser-layout-reader), the panel with the notes can save them as a file now, and open such a file on another device.

- **Your own `layouts/partials/reader-frame.html`:** Copy it from the theme again. The script of the reader needs its new parts.
- **Your own translations:** The texts `readerMoveNotes`, `readerMoveNotesHint`, `readerSaveNotes`, and `readerOpenNotes` in `i18n/` are new, and `readerNotesUnkept` has other words.

---

## From Version 4.24 to 4.25

There is nothing to set. ["Cite this page"](features.md#bibtex-citation-box-cite-this-page) can save the citation as a RIS file now, for programs such as EndNote, RefWorks, and Zotero.

- **Your own copies of templates:** If your site has its own copy of one of these from `layouts/partials/`, copy it from the theme again: `cite-this-page.html`, `command-palette.html`, `head.html`, `ookcite-reading-list.html`, `ookcite-work.html`, `packages-catalog.html`, `post-code.html`, `reader-frame.html`, `reader-options.html`, `responsive-image.html`, and `webmention.html`.
- **Your own styles for `/packages/`:** The row of a package is a `<div class="pkg-row">` now, not an `<article>`.
- **The look of lists:** The number of posts behind a year and the introduction of `/packages/` are in the font of the text now, so that a list loads one font file of about 100 KB less. For the font of the headings, set `font-family: var(--font-serif)` on `.archive-year__count` and `.packages-lede` in your own styles.
- **Your own `assets/scss/_fonts.scss`:** It works as before. For the parts of `Inter UI` with arrows and other signs, copy the rules for `Inter UI` and `Hack` from the theme again.

---

## From Version 4.23 to 4.24

With [`quotedLead`](features.md#json-feed-11--configurable-rss-paramsrss) in `[params.rss]`, feeds can send a quotation at the top of an article as a normal paragraph and extend short JSON feed summaries. Nothing changes unless you set it. If your site has its own copy of `feed-abs-html.html`, `jsonfeed-item.html`, or `plain-text.html` in `layouts/partials/`, copy it from the theme again before you use the setting.

---

## From Version 4.22 to 4.23

There is nothing to set. If your site has its own copy of `layouts/_default/rss.xml`, copy it from the theme again.

- **[RSS feeds](features.md#json-feed-11--configurable-rss-paramsrss):** Since version 4.23.1, the entry of an article with a `description` in its front matter has this text, not the start of the article.

---

## From Version 4.21 to 4.22

If your site has [`[params.offline]`](features.md#reading-offline), its readers can open the books they have opened again without a connection now, not only the articles. There is nothing to set. Put `offline: false` into the front matter of the reader's page if you do not want this.

- **Your own `layouts/partials/offline.html` or `layouts/_default/offline.html`:** Copy it from the theme again. The first one tells the reader that the browser can keep its books, and the second one says which entries of the list are books.
- **Your own translations:** The texts `offlineIntro`, `offlineList`, `offlineEmpty`, and `offlineRemove` in `i18n/` are about articles and books now, and `offlineBook` is new.

---

## From Version 4.20 to 4.21

There is nothing to set. If your site has its own copy of one of these, copy it from the theme again: `list.jsonfeed.json` and `rss.xml` in `layouts/_default/`, `layouts/home.jsonfeed.json`, and `layouts/partials/jsonfeed-item.html`.

- **[Footnotes](features.md#footnotes--native-popovers):** Since version 4.21.1, their numbers are no part of the search index, of a book's contents, or of the names of links to headings. If your site has its own copy of one of these, copy it from the theme again: `layouts/_default/_markup/render-heading.html`, and `footnote-numbers.html` and `search-text.html` in `layouts/partials/`.
- **RSS feeds:** The feed of a list has the title of its JSON feed now, such as "News — My Site" in place of "News on My Site". Its description is the text of the list, if the list has one.
- **Books:** Each chapter names the license of its article.

---

## From Version 4.19 to 4.20

A category can have [a license for its articles](features.md#the-license-of-an-article-license) now, and a single feed can have [settings of its own](features.md#json-feed-11--configurable-rss-paramsrss). If your site has its own copy of one of these, copy it from the theme again before you use them: `article-terms.html`, `footer.html`, and `license.html` in `layouts/partials/`, `feeds.html`, `list.jsonfeed.json`, and `rss.xml` in `layouts/_default/`, `layouts/home.jsonfeed.json`, and `layouts/index.llmstxt.txt`.

- **Footer:** The footer of an article with its own `license` has that license, not the one of the site. With `license: false` it has none.
- **JSON feeds:** If your site has `fullTextItems = 0` in `[params.rss]`, and no limit for its RSS feeds, the JSON feeds have every entry now, not only the latest 20. Take out the line to keep them short.
- **[DOIs](features.md#the-doi-of-an-article-doi):** `scripts/fetch-dois.ts` also finds a blog at Rogue Scholar that is only a part of your site.
- **Your own `layouts/posts/single.html` or `layouts/_default/single.html`:** Copy the line with the partial `footnote-numbers.html` from the theme. It keeps [the number of a footnote](features.md#footnotes--native-popovers) beside the word before it, on the page and in the reader.

---

## From Version 4.18 to 4.19

A new command [puts single articles into an archive such as Zenodo](features.md#the-doi-of-an-article-doi), which registers a DOI for each of them. A site that does not run it stays as it is.

---

## From Version 4.17 to 4.18

The home page and each article can name [the organizations of the author](features.md#author-identity-json-ld-graph--reference-managers) to programs now, with their IDs from ROR. A site without the new setting stays as it is. If your site has its own `layouts/partials/head.html`, copy it from the theme again before you use it.

---

## From Version 4.16 to 4.17

The home page has [an h-card](features.md#the-card-of-the-home-page-paramshcard) now, which says who the site is to services such as Bridgy Fed. Readers do not see it. If your site has its own `layouts/index.html`, copy it from the theme again, and copy `layouts/partials/head.html` before you use `me` in [`[[params.follow]]`](features.md#other-ways-to-follow-a-site-paramsfollow).

- **[Webmentions](features.md#webmentions):** `scripts/send-webmentions.ts` leaves out the line with the ways to follow the site.

---

## From Version 4.15 to 4.16

The font for code is [in two parts](customization.md#bundled-self-hosted-fonts) now, and most pages load only the first one, a third of the whole.

- **Your own `preload` in `[params.fonts]`:** If it names a font of `Cascadia`, name the first part instead, for example `/fonts/Cascadia/CascadiaCodePL-Regular-latin.woff2`. Otherwise browsers load the whole font as well.
- **Your own `assets/scss/_fonts.scss`:** It works as before, with the whole fonts. For the parts, copy the rules for `Cascadia` and the line `@use "font_ranges";` from the theme.

---

## From Version 4.14 to 4.15

MathJax can [draw the formulas when you build your site](features.md#formulas-from-the-build) now, so that no page needs a script for them. A site whose build does not run the new command stays as it is.

---

## From Version 4.13 to 4.14

The feeds can name [a hub that tells readers about new articles](features.md#new-articles-at-once-websubhub) now, and each article can lead to [other ways to follow the site](features.md#other-ways-to-follow-a-site-paramsfollow). A site without the new settings stays as it is. If your site has its own copy of one of these, copy it from the theme again before you use them: `rss.xml`, `list.jsonfeed.json`, and `feeds.html` in `layouts/_default/`, `layouts/home.jsonfeed.json`, and `layouts/partials/article-terms.html`.

- **[Checks](features.md#scriptscheck-sitets-built-site--feed-validator):** `scripts/check-site.ts` stops at an RSS feed that gives the address of another file as its own.

---

## From Version 4.12 to 4.13

Articles can name [their license and their DOI](features.md#licenses-dois--archived-copies) now. A site without the new settings stays as it is. If your site has its own copy of one of these, copy it from the theme again before you use them: `article-terms.html`, `cite-this-page.html`, `footer.html`, and `head.html` in `layouts/partials/`, `layouts/_default/rss.xml`, and `layouts/index.llmstxt.txt`.

- **Your own styles:** The line with the revision below an article has the classes `article-fact` and `article-fact__label` now, in place of `article-revision` and `article-revision__label`.
- **[Reading offline](features.md#reading-offline):** `scripts/check-site.ts` stops at a rule in `_headers` that lets a cache keep the service worker.

---

## From Version 4.11 to 4.12

Readers can [read the articles they have opened offline](features.md#reading-offline) now. A site without the new setting stays as it is. Before you turn it on, copy `footer.html` and `javascript.html` in `layouts/partials/` from the theme again if your site has its own, since they link the list of articles and load the script.

---

## From Version 4.10 to 4.11

A voice can read the books of the [reader](features.md#reading-the-books-in-the-browser-layout-reader) aloud. If your site has its own copy of `reader-frame.html` or `reader-icon.html` in `layouts/partials/`, copy it from the theme again. The scripts look for the new parts, and no book opens without them. The new `keyboard-shortcuts.html` lists the new key.

---

## From Version 4.9 to 4.10

Each page can have [a copy in Markdown](features.md#a-copy-of-each-page-in-markdown-markdowncopy) now. A site without the new setting stays as it is. Before you turn it on, copy `head.html` and `sharing-icons.html` in `layouts/partials/` and `layouts/index.llmstxt.txt` from the theme again if your site has its own, since they write the links.

---

## From Version 4.8 to 4.9

MathJax 4 draws the formulas now, in place of MathJax 3. If your site has only settings and pages, there is nothing to change. Otherwise look at these:

- **Your own `assets/js/mathjax-config.ts` or `layouts/partials/mathjax.html`.** Copy both from the theme again, and put your changes back. With the old settings, MathJax takes its fonts from cdn.jsdelivr.net, and it cannot start the worker for speech where a policy forbids `blob:` addresses.
- **A `Content-Security-Policy`.** Add `data:` to `font-src`. MathJax writes a small font into its style sheet for readers who choose SVG in the menu of a formula.

A site can have [its own copy of MathJax](features.md#your-own-copy-of-mathjax) now, and then no page with formulas asks unpkg.com.

---

## From Version 4.7 to 4.8

The [reader](features.md#reading-the-books-in-the-browser-layout-reader) can keep highlights, bookmarks, and notes. If your site has its own copy of `reader-frame.html` or `reader-icon.html` in `layouts/partials/`, copy it from the theme again. The scripts look for the new parts, and no book opens without them. The new `keyboard-shortcuts.html` lists the new keys.

---

## From Version 4.4 to 4.5

The books of your series can now be [read in the browser](features.md#reading-the-books-in-the-browser-layout-reader). A site without the new page stays as it is. Before you add it:

- Build the books again. The reader finds the images of a book through addresses that a book from an older version does not have.
- Copy these files from the theme again if your site has its own: `head.html`, `javascript.html`, `keyboard-shortcuts.html`, and `snapper-active.html` in `layouts/partials/`, which prepare the page, and `collections.html`, `feed-links.html`, and `series.html` there as well as `layouts/series/list.html`, which link to it.

---

## From Version 4.0 to 4.1

`scripts/check-site.ts` finds more than before, so a build that runs it can stop at something new:

- A file that is missing on your site, when it is a version of an image in a `srcset`, a frame, the `poster` or a track of a video, the web manifest, or an icon in the manifest.
- A link that names your own server with `http:`, and leads nowhere.
- A script, style, image, frame, or form that the `Content-Security-Policy` in your `_headers` file blocks.
- An item in an RSS feed that leads to no page or file of your site.
- With `--strict-authors`, an article without `<meta name="prism.genre" content="blogentry">`. The theme writes it in `layouts/partials/head.html`, and reference managers such as Zotero read it.

---

## From Version 3 to 4

Every script of the theme is written in TypeScript now. The names that end in `.js`, some of which still worked in version 3, are gone. If your site has only settings and pages, there is nothing to change, unless its build runs `prepare-snapper.mjs`.

### Commands

`scripts/prepare-snapper.mjs` is `scripts/prepare-snapper.ts` now and needs **Node.js 22.18 or newer**. Its options are the same. Run it [after every other command](features.md#preparing-the-pages-after-the-build) that reads the pages of the built site.

### Copies of Templates

A copy of `layouts/partials/javascript.html` asks for files that are gone. This finds the places:

```bash
grep -rnE 'js/[A-Za-z0-9-]+\.js' layouts/
```

Copy the file from the theme again, or write `.ts` instead of `.js` for `babbler-count`, `keyboard-shortcuts`, `ookcite-embed`, `sembr`, and `smart-404`. The old template puts `sembr.js` through `resources.Minify`, and `sembr.ts` needs `js.Build` in its place:

```go-html-template
{{- $sembr := resources.Get "js/sembr.ts" | js.Build $jsOpts | resources.Fingerprint "sha512" }}
```

Copy `layouts/_default/baseof.html` again if you have your own. Its `<html>` element now says whether each sentence gets a line of its own from the start. With an old copy the text moves once the script has come.

The files of DocSearch have moved from `assets/vendor/docsearch/` to `assets/third-party/docsearch/`, so a copy of `footer.html` needs the new path. Your site serves them below `/third-party/` instead of `/vendor/`. That matters if you have rules for these paths, for example in a `_headers` file.

### Scripts and Styles of Your Own

- If your site has a file of its own for one of the five scripts above in `assets/js/`, rename it to `.ts`. Hugo prints a warning about every file with an old name.
- The mark in front of a sentence is an empty `<span class="snapper-br">`, and its `::before` starts the line. The attributes `data-snapper-cuts`, `data-snapper-preline`, and `data-sembr-active-engine` are gone, and so is the variable `window.__snapperWasm`. The function `window.toggleSembr()` stays.
- The theme's `package.json` says `"type": "module"` now. A `.js` file of your own inside the theme's folder that uses `require` has to end in `.cjs`.

---

## From Version 3.0 to 3.1

### Hugo 0.158 and Newer

The theme works with the current version of Hugo and with every one since 0.141. Hugo 0.158 gave three settings of a language new names, and it stops at the old ones from 0.173 on:

| Before | Since Hugo 0.158 |
| :--- | :--- |
| `languageCode` | `locale` |
| `languageName` | `label` |
| `languageDirection` | `direction` |

Older versions know only the names on the left, so change them in your configuration when you change your version of Hugo.

### A Copy of `head.html`

The file `config/postcss.config.js` is gone. If your site has its own `layouts/partials/head.html`, replace `css.PostCSS (dict "config" "config/postcss.config.js")` in it with this:

```go-html-template
css.PostCSS (dict "use" "autoprefixer" "noMap" true)
```

`postcss`, `postcss-cli`, and `autoprefixer` have to be in the same `node_modules` folder then.

The rule for the fade from one page to the next has moved from the style sheet to this file. Without its `<style>` element, pages change without the fade.

### Scripts of Your Own

`babbler-count`, `keyboard-shortcuts`, and `smart-404` are written in TypeScript now too. Copies of templates can go on asking for the names in `.js` until version 4. But if your site has a file of its own with one of these names in `assets/js/`, rename it to `.ts`, or it no longer replaces the theme's file.

---

## From Version 2 to 3

The scripts of the theme are written in TypeScript now, and their files end in `.ts`. Hugo and Node.js read these files as they are, so your build needs no new step. If your site has only settings and pages, there is nothing to change, unless its build runs one of the theme's [commands](#commands).

### Copies of Templates

A template or partial that you copied into your `layouts/` still asks for the old names, such as `js/bundle.js`. Hugo then stops, or it leaves the script out without a message. This finds the places:

```bash
grep -rnE 'js/[A-Za-z0-9-]+\.js' layouts/
```

Copy the file from the theme again, or write `.ts` instead of `.js`. Until version 4, copies can go on asking for `babbler-count.js`, `keyboard-shortcuts.js`, `ookcite-embed.js`, `sembr.js`, and `smart-404.js`.

A list with a filter also needs every part that its script looks for. [Overriding Theme Partials](customization.md#overriding-theme-partials--translations) says which partials that concerns.

### Scripts of Your Own

A file in your `assets/js/` replaces the theme's file of the same name. You may have a `mathjax-config.js` there, for example, with macros of your own. Rename it to `mathjax-config.ts`. Its content can stay as it is. The theme does not read the old name any more, and Hugo prints a warning about every file that has one.

Scripts that you load with `customJS` keep their names.

### Commands

`check-site`, `fetch-webmentions`, and `send-webmentions` in `scripts/` end in `.ts` instead of `.mjs`. Change the names wherever your build calls them. A step that goes on after an error, such as one with `|| true`, does not tell you that the old file is gone.

- They need **Node.js 22.18 or newer**. Older versions stop with a `SyntaxError` or with `ERR_UNKNOWN_FILE_EXTENSION`. Some hosting services use an older version unless you choose one.
- `check-site.ts` uses other files of the theme, so run it from the theme's folder instead of a copy. It finds `parse5` in the folder where you start it, or through a `NODE_PATH` that names a `node_modules` folder.
- A webmention.io token that starts with a hyphen has to follow an equals sign: `--token=-abc`.

### Styles of Your Own

Three parts of a page have lost the class `is-active`. An attribute says the same thing, and says it to screen readers too:

| Part | Selector |
| :--- | :--- |
| The current link in the table of contents | `.article-contents a[aria-current="location"]` |
| The number of an open footnote | `.footnote-popover__btn[aria-expanded="true"]` |
| The chosen code tab | `.code-tabs__tab[aria-selected="true"]` |
