# Hello Friend NG-HZ

A fast, accessible Hugo theme built for technical writing, research notes, and long-form engineering blogs.

[![Hugo >= 0.141 Extended](https://img.shields.io/badge/Hugo-%3E%3D%200.141%20Extended-FF4088?logo=hugo&logoColor=white)](https://gohugo.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-095699.svg)](LICENSE.md)
[![Live Demo](https://img.shields.io/badge/Demo-rgoswami.me-292a2d)](https://rgoswami.me)

| Dark Theme | Light Theme |
| :---: | :---: |
| ![Dark theme preview](images/screenshot.png) | ![Light theme preview](images/screenshot-light.png) |

---

## Why Hello Friend NG-HZ?

| Area | What ships out of the box |
| :--- | :--- |
| **Modern CSS architecture** | Canonical cascade layers (`@layer reset, tokens, base, layout, components, utilities`), **zero `!important` overrides**, unified `color-scheme` + `light-dark()` + `oklch` `color-mix()`, `@container` queries (`post`, `posts`, `footer`), CSS logical properties, `content-visibility: auto`, smooth `<details>` disclosure (`interpolate-size: allow-keywords`), fluid `clamp()` typography, dedicated `@media print` stylesheet, WOFF2-only self-hosted webfonts with metric-adjusted fallbacks and `<link rel="preload">`, and `prefers-reduced-motion`, `prefers-contrast`, and `forced-colors` support. |
| **Strict-CSP zero-FOUC theming** | Externalized `theme-init.ts` + `theme.ts` (zero executable inline `<script>` tags, zero default inline `style=` attributes, esbuild `js.Build` + SHA-512 SRI) honors `localStorage`, follows live OS `prefers-color-scheme` changes, respects `defaultTheme` (`"dark"`, `"light"`, or `"auto"`), and syncs paired light/dark `<meta name="theme-color">` tags. |
| **Technical & research writing** | Sticky CSS Grid TOC sidebar (`>= 75rem`) with scrollspy + zero-JS CSS scroll-driven reading progress bar, auto-gated **MathJax 4** (from unpkg.com or your own copy, or at build time, so that pages need no script for formulas) or zero-CDN build-time **KaTeX MathML** (`transform.ToMath`), adaptive light/dark Chroma syntax (`[params.syntax] theme = "auto"`), fenced code filename headers, diff tinting & synced `{{< code-tabs >}}`, Tufte-style margin `{{< sidenote >}}` & editorial freshness notices, GitHub/Obsidian Markdown alert blockquotes (`render-blockquote.html`), build-time internal **backlinks** & **related posts**, one-click **BibTeX `@online`** "Cite this page", **licenses and DOIs** of articles (with a command that gets the DOIs from Rogue Scholar, and one that asks the Internet Archive for copies), reproducible code checkout panels (`data/post_code.toml`), maintained **Packages Catalog** (`{{< packages-catalog >}}`), multi-part **series** navigation, with an EPUB of every series and a **reader** that opens it in the browser, reads it aloud, and keeps highlights, bookmarks and notes, zero-CDN **native HTML Popover API footnotes** (with legacy Littlefoot opt-in), optional **previews of links** within the site, dark-aware scientific **plots & diagrams** with native `<dialog>` lightbox & original-colors toggle, native dependency-free code folding, optional **R code that readers can run and change** in the page, optional per-page **Light/Dark PDF** downloads, and optional **reading offline** of the articles and books that somebody has opened. |
| **Ecosystem integrations (opt-in)** | First-class partials, shortcodes, assets, and footer badges for **Antics** (cookieless analytics, error/outbound tracking, visitor badges & dashboard widgets), **Babbler** (theme-synced comments, RSS/exports/counts & hosted search with local fallback), **OwlRSS** (feed reader badge), **Meerkat** (build-time OSS rollups, project snapshots & upstream contributions), **Snapper** (semantic line breaks with precomputed offsets, WASM, or zero-config JS fallback), and **OokCite** (collections, single-work cards, standalone BibTeX, zero-JS reading lists & Pandoc `#refs` enrichment). |
| **Fast & zero-CDN by default** | Zero jQuery, esbuild-bundled deferred SRI-fingerprinted (`sha512`) local JS, built-in zero-dependency full-text search (`/search/`), client-side archive filtering & year counts, native `<dialog>` command palette (`Ctrl+K` / `/`), smart 404 suggestions, WCAG 2.1.4 toggleable keyboard shortcuts (`?`, `t`, `s`, `l`), optional self-hosted first-party **Algolia DocSearch v3.9.0** (`Ctrl+K` / `Cmd+K`, fingerprinted with Hugo Pipes SHA-384 SRI), opt-in **Pagefind** static search (standalone or hybrid `fallback = "pagefind"` offline archive), or **Babbler hosted search**, flagless autonym language switcher, automatic `<picture>` WebP responsive `srcset` image pipeline + LCP `fetchpriority="high"`, and zero third-party network requests on pages that do not opt in. |
| **Accessible, IndieWeb & QA-ready** | WCAG 2.2 AA contrast across both palettes, `44px` minimum touch targets, semantic landmarks and skip link, keyboard-scrollable tables, accessible heading permalinks, code copy & sharing buttons, **microformats2** (`h-entry`, `h-card`, `h-cite`, `u-syndication`, `u-in-reply-to` / `u-bookmark-of` / `u-like-of` / `u-repost-of`), **Webmentions** (static display, submission form, `scripts/fetch-webmentions.ts` fetcher, and SSRF-hardened `scripts/send-webmentions.ts` sender), **JSON Feed 1.1**, full-text **RSS** (for all entries or only the latest ones) with browser XSL styling (`rss.xsl`), per-tag/series/section feeds, an optional **WebSub** hub for them (told of changes by `scripts/notify-hub.ts`), links to **other ways to follow** the site (mail, Mastodon, Bluesky), `/feeds/` directory & **Blogroll + OPML 2.0** export, opt-in build-time Open Graph social cards (`ogCard`), **`robots.txt`**, optional **`llms.txt`** and a **copy of each page in Markdown**, JSON-LD `@graph` (`WebSite` / `BlogPosting` + `Person` with ORCID), Zotero metadata (`prism.genre`), and bundled CI validators (`scripts/check-site.ts`, `scripts/check_post_code.py`). |

See it running in production at **[rgoswami.me](https://rgoswami.me)**.

---

## Requirements

- **Hugo Extended** `>= 0.141.0` (uses `css.Sass` with Dart Sass, `css.PostCSS`, and `try`)
- **Dart Sass** (`sass-embedded`) available on `PATH`
- **Node.js** with `postcss`, `postcss-cli`, and `autoprefixer`, all three in the same `node_modules` folder. The commands in `scripts/` that end in `.ts` need Node.js `>= 22.18`.

---

## Quick Start

### Option A: Hugo Modules (Recommended)

Initialize Hugo Modules in your site root (requires Go):

```bash
hugo mod init github.com/<your-user>/<your-site>
```

Import the theme in `hugo.toml` (or `config.toml`):

```toml
[module]
  [[module.imports]]
    path = "github.com/HaoZeke/hugo-theme-hello-friend-ng-hz"
```

`hugo mod get -u` moves your site to the newest commit on `main`, which is the latest release. To choose a release yourself, name its commit, which the [releases](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/releases) show beside each tag:

```bash
hugo mod get github.com/HaoZeke/hugo-theme-hello-friend-ng-hz@<commit>
```

A version number such as `v4.1.3` does not work here. For version 4 of a module, Go wants a path that ends in `/v4`, and this one does not.

### Option B: Git Submodule

Add the theme inside your existing Hugo site:

```bash
git submodule add https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz.git themes/hello-friend-ng-hz
```

Then set `theme = "hello-friend-ng-hz"` in `hugo.toml`.

### Try `exampleSite` Locally

Clone the repository and preview the example site in two commands:

```bash
git clone https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz.git
hugo server -s hugo-theme-hello-friend-ng-hz/exampleSite --themesDir=../.. -t hugo-theme-hello-friend-ng-hz
```

> If `postcss`, `autoprefixer`, or Dart Sass are not installed globally, install them with `npm install --no-save postcss postcss-cli autoprefixer sass-embedded` before running Hugo.

---

## Minimal `hugo.toml` Starter

Copy this starter into `hugo.toml` (or `config.toml`) to enable Chroma highlighting, built-in full-text search, RSS + JSON Feed 1.1, series, and dark/light theming:

```toml
baseURL = "https://example.com/"
locale = "en-us" # Hugo before 0.158 calls this languageCode
title = "My Technical Blog"
theme = "hello-friend-ng-hz" # omit if using [[module.imports]]

enableEmoji = true
enableRobotsTXT = true

[outputs]
  home = ["HTML", "RSS", "JSON", "JSONFeed"]

[taxonomies]
  tag = "tags"
  category = "categories"
  author = "author"
  series = "series"

[markup]
  [markup.highlight]
    codeFences = true
    guessSyntax = true
    lineNos = true
    lineNumbersInTable = false
    noClasses = false
  [markup.tableOfContents]
    startLevel = 2
    endLevel = 3
  [markup.goldmark.renderer]
    unsafe = true # needed if using raw HTML alert blocks in Markdown

[params]
  description = "Technical writing, engineering notes, and research."
  homeSubtitle = "Engineering notes, tutorials, and long-form essays"
  defaultTheme = "dark" # "dark", "light", or "auto"
  showLatestPost = true
  littlefoot = true
  readOtherPosts = "Read other posts"
  disableReadOtherPosts = false

  [params.author]
    name = "Jane Doe"
    byline = "Jane Doe"
    page = "/about/"

  [params.logo]
    logoText = "cd /home/"
    logoHomeLink = "/"

  [params.search]
    enable = true
    searchableSections = ["posts"]

  [[params.social]]
    name = "github"
    url = "https://github.com/your-handle"

  [[params.social]]
    name = "email"
    url = "mailto:you@example.com"

[menu]
  [[menu.main]]
    identifier = "about"
    name = "About"
    url = "/about/"
  [[menu.main]]
    identifier = "posts"
    name = "Posts"
    url = "/posts/"
  [[menu.main]]
    identifier = "series"
    name = "Series"
    url = "/series/"
  [[menu.other]]
    identifier = "tags"
    name = "Tags"
    url = "/tags/"
  [[menu.other]]
    identifier = "categories"
    name = "Categories"
    url = "/categories/"
```

To activate the built-in `/search/` page, create `content/search/_index.md`:

```markdown
---
title: "Search"
---
```

For hybrid instant search + offline archive search, pair self-hosted DocSearch (bundled in `assets/third-party/docsearch/` and fingerprinted with SHA-384 SRI by Hugo Pipes, with optional `docsearchCss` / `docsearchJs` CDN overrides) with a Pagefind static index on `/search/`:

```toml
[params.search]
  enable = true
  backend = "docsearch"
  fallback = "pagefind" # run `npx pagefind --site public` after `hugo`
  searchableSections = ["posts"]
```

When readers are offline, open `/search/` directly, or follow the DocSearch no-results link, `/search/` queries the Pagefind bundle first and falls back transparently to `index.json`. A large site can [split that index into two smaller downloads](docs/customization.md#packed-search-index).

---

## Documentation

For a series of articles, see how to [keep the citation keys distinct](docs/features.md#bibtex-citation-box-cite-this-page)
and [supply light and dark plots](docs/features.md#dark-aware-scientific-plots-diagrams--drawings) for the reader.

A tag and a series can have the same name. See [Tag previews](docs/customization.md#tag-previews)
for the title and description that appear when you share a tag.

- **[Features Guide](docs/features.md)** — Alerts, sticky TOC, auto-gated MathJax 4, in the browser or at build time (`draw-formulas.ts`), syntax highlighting & native code copy/folding, R code that readers can run, `data/post_code.toml` checkout panels, BibTeX citation box, licenses, DOIs (`fetch-dois.ts`, `register-dois.ts`) & copies in the Internet Archive (`archive-pages.ts`), **OokCite** (`ookcite-collection`, `ookcite-work`, `ookcite-bib`, `ookcite-reading-list`, `#refs` enrichment), **Meerkat** (`meerkat-rollup`, `meerkat-project`, `meerkat-contributions`), **Maintained Packages Catalog** (`packages-catalog`), **Snapper** semantic line breaks (`prepare-snapper.ts`, WASM, simple rules without it, shortcodes), **Antics** analytics, visitor badges & dashboard widgets, **Babbler** comments, exports, counts & hosted search, **OwlRSS** & footer service badges, per-page **PDF** downloads, reading offline, series navigation, EPUB books, covers that are drawn for them (`draw-covers.ts`) and the page to read, hear and annotate them in the browser, footnote popovers, previews of links to your own pages and to other sites (`fetch-link-previews.ts`), dark-aware plots & diagrams, built-in & DocSearch search, `data/tag_titles.toml`, multi-author pages, sharing buttons, `robots.txt` & `llms.txt`, copies of the pages in Markdown (`write-markdown.ts`), RSS sorting, JSON-LD `@graph`, QA scripts (`check-site.ts`, `check_post_code.py`), IndieWeb/Webmentions, and all 29 social icons.
- **[Customization Guide](docs/customization.md)** — CSS `@layer` cascade customization (zero `!important` required), complete CSS custom property token reference, light/dark/high-contrast palettes, typography & bundled fonts, Sass variables (`[params.style]`), logo/homepage/favicon options, scoped `customCSS`/`customJS`, and Hugo layout/partial override hooks (`extra-head.html`, integration & catalog partials).
- **[Upgrading](docs/upgrading.md)** — What a site may have to change for a new major version.
- **[Contributing Guide](CONTRIBUTING.md)** — Local development environment, testing with `exampleSite`, CSS `@layer` and WCAG 2.2 AA standards, adding new social icons, and PR checklist.

---

## Credits & Third-Party Assets

This theme builds upon the design lineage of [hello-friend](https://github.com/panr/hugo-theme-hello-friend), [hermit](https://github.com/Track3/hermit), and [hello-friend-ng](https://github.com/rhazdon/hugo-theme-hello-friend-ng/).

Third-party libraries, icons, and bundled typography:

- [modern-normalize](https://github.com/sindresorhus/modern-normalize)
- [capnp-ts](https://github.com/HaoZeke/capnp-ts) (packed search index)
- [Feather Icons](https://github.com/feathericons/feather) & [Simple Icons](https://simpleicons.org/)
- Self-hosted WOFF2 fonts: [Bookerly](https://en.wikipedia.org/wiki/Bookerly), [Geomanist](https://www.atipofoundry.com/fonts/geomanist), [Inter UI](https://rsms.me/inter/), [Cascadia Code](https://github.com/microsoft/cascadia-code), and [Hack](https://sourcefoundry.org/hack/)
- For readers of the books: [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) and [OpenDyslexic](https://opendyslexic.org/) (both SIL Open Font License 1.1)

## License

Copyright © 2020–present Rohit Goswami  
Copyright © 2019–2020 Djordje Atlialp  
Original work Copyright © 2018 Track3 and © 2019 panr

Released under the [MIT License](LICENSE.md).
