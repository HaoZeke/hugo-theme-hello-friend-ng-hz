# Features Guide

Every built-in feature of Hello Friend NG-HZ with copy-pasteable TOML, Markdown, and HTML examples verified directly against the theme templates and stylesheets.

## Contents

- [Alerts & Callouts](#alerts--callouts)
- [Sticky Table of Contents](#sticky-table-of-contents)
- [MathJax 3 (Auto-Gated LaTeX)](#mathjax-3-auto-gated-latex)
- [Syntax Highlighting, Copy Button & Code Folding](#syntax-highlighting-copy-button--code-folding)
- [Reproducible Code Checkout Panels (`data/post_code.toml`)](#reproducible-code-checkout-panels-datapost_codetoml)
- [BibTeX Citation Box (`Cite this page`)](#bibtex-citation-box-cite-this-page)
- [OokCite Reading Lists & Bibliography Enrichment](#ookcite-reading-lists--bibliography-enrichment)
- [Meerkat Open-Source Adoption Rollups](#meerkat-open-source-adoption-rollups)
- [Multi-Part Series Navigation](#multi-part-series-navigation)
- [Footnotes & Littlefoot Popovers](#footnotes--littlefoot-popovers)
- [Dark-Aware Scientific Plots, Diagrams & Drawings](#dark-aware-scientific-plots-diagrams--drawings)
- [Semantic Line Breaks (Snapper)](#semantic-line-breaks-snapper)
- [Per-Page Light & Dark PDF Export](#per-page-light--dark-pdf-export)
- [Footer Service Badges (`site-services`)](#footer-service-badges-site-services)
- [Full-Text Search (Built-in & Lazy DocSearch)](#full-text-search-built-in--lazy-docsearch)
- [Tags (`data/tag_titles.toml`) & Multi-Author Support](#tags-datatag_titlestoml--multi-author-support)
- [Shortcodes & Markdown Render Hooks](#shortcodes--markdown-render-hooks)
- [Comment Systems](#comment-systems)
- [Privacy-Friendly Analytics](#privacy-friendly-analytics)
- [IndieWeb, Feeds, Structured Data & Badges](#indieweb-feeds-structured-data--badges)
- [Social Icons (All 29 Supported Icons)](#social-icons-all-29-supported-icons)

---

## Alerts & Callouts

Five WCAG 2.2 AA (`>= 4.5:1`) alert styles are defined in `assets/scss/_alerts.scss` using CSS `light-dark()` and `oklch` `color-mix()` borders so they adapt automatically across light and dark modes.

Ensure `[markup.goldmark.renderer] unsafe = true` is set in `hugo.toml` when embedding raw HTML blocks in Markdown:

```html
<div class="alert info-alert">
  <strong>Info:</strong> Helpful background context or a cross-reference.
</div>

<div class="alert success-alert">
  <strong>Tip:</strong> Verified configuration or recommended workflow.
</div>

<div class="alert warning-alert">
  <strong>Warning:</strong> Breaking change or version caveat to watch for.
</div>

<div class="alert error-alert">
  <strong>Danger:</strong> Destructive step or known failure mode.
</div>

<div class="alert note-alert">
  <strong>Note:</strong> Neutral aside or editorial clarification.
</div>
```

Available alert classes: `.info-alert`, `.success-alert`, `.warning-alert`, `.error-alert`, and `.note-alert` (paired with `.alert`). Inline `<code>` and `<a>` inside alerts inherit high-contrast styling automatically. A lightweight `.notice--info` helper class is also available for subtle left-bordered notes.

---

## Sticky Table of Contents

Enable a table of contents per post in frontmatter:

```yaml
---
title: "My Long-Form Article"
toc: true
---
```

Configure heading depth in `hugo.toml`:

```toml
[markup.tableOfContents]
  startLevel = 2
  endLevel = 3
  ordered = false
```

- On mobile and tablet viewports (`< 75rem`), the TOC renders as a clean collapsible `<details id="toc" class="article-contents">` disclosure above the article body.
- On wide viewports (`>= 75rem`), `.article-body:has(.article-contents)` automatically places the TOC into a sticky right-margin CSS Grid sidebar (`inset-block-start: 1rem`) without crowding the `44rem` reading measure.
- Pages without nested headings (`<li>`) omit the TOC wrapper automatically.

---

## MathJax 3 (Auto-Gated LaTeX)

MathJax 3 is **auto-gated** in `layouts/_default/baseof.html`:

- Before checking for math delimiters, Hugo strips `<pre>`, `<code>`, `<script>`, and `<style>` blocks from `.Content`.
- MathJax loads **only** if the remaining prose contains `\(`, `\[`, `$$...$$`, or `\begin{align|alignat|equation|eqnarray|flalign|gather|multline}*`.
- Dollar signs and LaTeX examples inside code blocks never falsely load MathJax, and non-math pages incur zero MathJax requests.

Override auto-detection explicitly in any page's frontmatter when needed:

```yaml
---
title: "Equation-Free Note"
math: false   # force disable
---
```

Or force-enable with `math: true`.

MathJax configuration lives in `static/js/mathjax-config.js` (loading the `[tex]/ams` and `[tex]/unicode` packages with `tags: "ams"` for numbered equations, externalized from inline `<script>` for strict CSP compatibility). Wide display equations scroll horizontally inside `.post-content` without breaking mobile page layout.

For clean LaTeX authoring in Markdown (preventing Goldmark from escaping underscores or backslashes inside equations), enable Hugo's Goldmark passthrough extension in `hugo.toml`:

```toml
[markup.goldmark.extensions.passthrough]
  enable = true
  [markup.goldmark.extensions.passthrough.delimiters]
    block = [['\[', '\]'], ['$$', '$$']]
    inline = [['\(', '\)']]
```

---

## Syntax Highlighting, Copy Button & Code Folding

### Hugo Chroma (Default)

Use Hugo's built-in Chroma highlighter with external theme classes (`noClasses = false`) so code blocks use the theme's WCAG contrast-checked `.chroma` palette (`assets/scss/_syntax.scss` + line-highlight accent in `_syntax_additions.scss`):

```toml
[markup.highlight]
  codeFences = true
  guessSyntax = true
  lineNos = true
  lineNumbersInTable = false
  noClasses = false
  tabWidth = 2
```

### Copy-to-Clipboard Button

`assets/js/copyClipboard.js` loads automatically (deferred and SRI-fingerprinted) on posts and any page containing `<pre>` or `post_code` data:

- Adds a keyboard-accessible **Copy** button to every `.highlight` code block.
- Automatically strips Chroma line numbers (`.ln` / `.lnt`) from copied text.
- Announces status changes to screen readers via a polite `role="status"` live region and selects the code text as a fallback if clipboard access is blocked.
- Also powers one-click copying for `.post-code` git checkout commands and `.cite-this-page` BibTeX entries.

### Optional Code Folding

Enable native accessible collapsing on tall `.highlight` code blocks (`> 23rem`) in `hugo.toml`:

```toml
[params]
  codefold = true
```

`assets/js/codefold.js` has **zero third-party CDN dependencies** and loads **only** on pages containing `class="highlight"`. Folded blocks remain keyboard-scrollable (`role="region"`, `tabindex="0"`, `aria-controls`, `aria-expanded`), collapse scrolling respects `prefers-reduced-motion: reduce`, and `@media print` automatically expands all folded code blocks.

### Optional PrismJS

If you prefer client-side PrismJS over Hugo Chroma:

```toml
[params]
  prism = true
```

---

## Reproducible Code Checkout Panels (`data/post_code.toml`)

Technical articles often discuss a specific branch or prototype that moves or disappears months later. Create `data/post_code.toml` in your site root to pin the exact commit for any article:

```toml
["f2py-polymorphic-proc-ptrs"]
  repository = "HaoZeke/numpy"
  kind = "tag"
  ref = "post/f2py-polymorphic-proc-ptrs-202612"
  commit = "94d7321d7dcb94ceba682cae88ae708ffb5e8e8e"
  path = "numpy/f2py/tests/src/derived_types"
  label = "Fortran examples"
  submodules = true
```

### Schema Reference

The TOML table key must match Hugo's `.File.ContentBaseName` (the Markdown filename without `.md`, or the directory name for a page bundle).

| Field | Required | Description |
| :--- | :---: | :--- |
| `repository` | Yes | `"owner/repo"` slug |
| `commit` | Yes | Full git commit SHA used for browse links and detached checkout |
| `kind` | Yes | `"tag"`, `"branch"`, or `"commit"` |
| `ref` | No | Tag or branch name (omit when `kind = "commit"`) |
| `host` | No | Git forge hostname (default `"github.com"`; set `"gitlab.com"` for GitLab `/-/tree/` and `/-/commit/` URLs) |
| `path` | No | Subdirectory path inside the repository to link directly |
| `label` | No | Primary link label (default `"Source code"`) |
| `note` | No | Optional explanatory paragraph displayed inside the panel |
| `submodules` | No | Set `true` to append `git submodule update --init --recursive` to the checkout commands |

### What It Renders

- On the post itself (`#article-code`): a compact aside linking to the pinned commit/path plus a collapsible **"Check out the code"** `<details>` panel with shallow-clone (`git clone --filter=blob:none`) detached checkout commands and a **Copy commands** button.
- In post archives (`archive-year.html`) and series lists (`series-list.html`): a direct **Code** jump link to `<post>#article-code`.

You can validate entries and rendered commands in CI using a script such as [`check_post_code.py`](https://github.com/HaoZeke/haozeke.github.io/blob/src/scripts/check_post_code.py).

---

## BibTeX Citation Box (`Cite this page`)

Post pages (`layouts/posts/single.html`) automatically include a collapsible **Cite this page** `<details class="cite-this-page">` block generated by `layouts/partials/cite-this-page.html`:

- Plain-text citation (`Author (Year). Title. Permalink`)
- Ready-to-paste BibTeX `@online` entry with deterministic citation key (`<firstAuthorFamily><First3NonStopTitleWords><Year>`)
- One-click **Copy BibTeX** button wired to `copyClipboard.js`

Authors are pulled from frontmatter `author` (single string or list) and fall back to `params.author.byline` -> `params.author.name` -> `site.Title`.

To hide the card site-wide or on an individual post:

```toml
[params]
  citeThisPage = false
# or inside [params.ookcite]:
#   citeThisPage = false
```

```yaml
---
title: "Personal Note"
citeThisPage: false
---
```

---

## OokCite Reading Lists & Bibliography Enrichment

Integrate [OokCite](https://ookcite.turtletech.us/) shared reading lists and inline BibTeX copy tools without modifying layouts:

```toml
[params.ookcite]
  enabled = true                                  # toggle integration (also emits footer badge)
  host = "https://ookcite.turtletech.us"          # public web host
  apiHost = "https://ookcite-api.turtletech.us"   # API host for export.bib & embed script
  autoDetect = true                               # auto-detect <host>/shared/<token> links in .Content
  fetchRemoteBib = true                           # fetch export.bib at build time to enrich Pandoc #refs DOIs
  # embedIntegrity = "sha384-..."                 # SRI hash override (pinned by default for the default apiHost; set "" to disable SRI or update if upstream collection.js rotates)
  badge = true                                    # show OokCite in the footer service badges bar
```

### Ways to Attach a Collection

1. **Frontmatter token (with Pandoc `#refs` enrichment):**

   ```yaml
   ---
   title: "Literature Review"
   ookcite: "your_share_token"   # alias: ookciteToken
   ---
   ```

   At build time (`layouts/partials/ookcite-bibliography.html`), when `fetchRemoteBib = true`, Hugo fetches `<apiHost>/api/v1/shared/<token>/export.bib`, matches DOIs inside Pandoc `<div id="refs"> <div class="csl-entry">` blocks, attaches accessible inline **Copy BibTeX** / **View BibTeX** controls (`ookcite-copy.html`), and places the **Browse in OokCite / Cite & save / Download .bib** toolbar (`ookcite-tools.html`) directly above `#refs`.

2. **Auto-detected link:** With `autoDetect = true`, linking to `https://ookcite.turtletech.us/shared/<token>` anywhere in a post automatically attaches the toolbar and deep-links the footer OokCite badge to that collection.

3. **Explicit shortcode (`dialog` or `inline` mode):**

   ```markdown
   {{< ookcite-collection token="your_share_token" title="Further Reading" >}}
   {{< ookcite-collection token="your_share_token" title="Inline List" mode="inline" >}}
   ```

`assets/js/ookcite-embed.js` loads **only** on pages with a resolved token or `ookcite-collection` shortcode. The remote `<ookcite-collection>` web component is lazy-loaded only when a reader clicks **Browse in OokCite** (or scrolls near an `inline` list) and stays synced with live light/dark theme toggles.

---

## Meerkat Open-Source Adoption Rollups

Render zero-telemetry build-time open-source package adoption dashboards generated by [Meerkat](https://meerkat.turtletech.us/) (`schema_version` 1 or 2 JSON):

```toml
[params.meerkat]
  enabled = true
  dataFile = "adoption_rollup"   # reads data/adoption_rollup.json
  statsPage = "/stats/"          # links the footer Meerkat badge to your local dashboard
  # chart = "/img/adoption.svg"  # optional dark-aware SVG chart above the project cards
  # url = "https://meerkat.turtletech.us/" # fallback URL when statsPage is unset
  badge = true                   # show Meerkat in the footer service badges bar
```

Embed the dashboard on any page with the `meerkat-rollup` shortcode (or call `{{ partial "meerkat-rollup.html" (dict "data" "adoption_rollup") }}` from a custom layout):

```markdown
{{< meerkat-rollup >}}
{{< meerkat-rollup data="adoption_rollup" chart="/img/adoption.svg" sort="stars" showLinks="true" >}}
```

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `data` | `params.meerkat.dataFile` or `"adoption_rollup"` | Filename under `data/` (without `.json`) |
| `chart` | `params.meerkat.chart` | Optional SVG/image path rendered inside `<figure class="plot">` |
| `sort` | `"downloads"` | Sort order for project cards: `downloads`, `stars`, `citations`, or `name` |
| `showLinks` | `"true"` | Show Docs, Repository, JSON, and Antics links under each project card |
| `headingLevel` | `2` | Heading level (`2`–`6`) for project card titles; set `3` when embedding under an `<h2>` |

Everything renders to static HTML at Hugo build time with tabular numerals and zero runtime network calls.

---

## Multi-Part Series Navigation

Add the `series` taxonomy in `hugo.toml`:

```toml
[taxonomies]
  tag = "tags"
  category = "categories"
  author = "author"
  series = "series"
```

Assign posts to a series in frontmatter:

```yaml
---
title: "Part 2: Writing Custom Render Hooks"
date: 2026-04-12
series: ["Modern Hugo Architecture"]
---
```

What the theme renders automatically:

- **Top bar** (`series-position.html`): series link, `Part X of Y` counter, and **Previous part** / **Next part** links ordered chronologically.
- **Bottom index** (`series.html` / `series-list.html`): complete ordered list of every part in the series with dates, reading times, `aria-current="page"` on the current post, and `Code` badges for entries present in `data/post_code.toml`.
- **Series archive pages**: `/series/` lists all series with entry counts and "Start with" links; `/series/<slug>/` renders the full ordered reading list.

---

## Footnotes & Littlefoot Popovers

Standard Markdown footnotes work out of the box with Goldmark (`[markup.goldmark.extensions] footnote = true`) and clean fallback `.footnotes` styling.

Enable interactive hover/click footnote popovers via [Littlefoot](https://littlefoot.js.org/) in `hugo.toml`:

```toml
[params]
  littlefoot = true
```

- Littlefoot 4.1.2 CSS and JS are loaded **only** on pages whose rendered HTML contains `footnote-ref`.
- Popovers are configured with `activateOnHover: true`, `dismissOnUnhover: true`, and `hoverDelay: 250`, and inherit theme custom properties (`--bg-secondary`, `--fg`, `--link`, `--border-control`, `--shadow-md`) in both light and dark modes.

---

## Dark-Aware Scientific Plots, Diagrams & Drawings

`assets/scss/_figures.scss` provides three opt-in `<figure>` classes so technical graphics look crisp in both light and dark themes without exporting duplicate raster assets:

| Class | Best for | Dark-theme behavior |
| :--- | :--- | :--- |
| `diagram` | Embedded SVGs that include `@media (prefers-color-scheme: dark)` rules | Sets `color-scheme: light` / `color-scheme: dark` on `figure.diagram img` so the SVG inherits the site's active theme toggle (see [MDN: inherited color scheme in embedded elements](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-color-scheme#inherited_color_scheme_in_embedded_elements)) |
| `plot` | Scientific charts on white paper with colored data series (Matplotlib, ggplot2, gnuplot, etc.) | Automatically injects the `#plot-ink` SVG filter (`assets/figures/plot-ink.svg`) on pages containing `class="plot"` — inverts neutral paper, axes, and gridlines while preserving chromatic data colors |
| `drawing` | Monochrome sketches, handwriting, or black-and-white line art | Applies `filter: invert(92%) hue-rotate(180deg)` in dark mode |

Example using Hugo's built-in `figure` shortcode:

```markdown
{{< figure
  src="/images/benchmark-plot.png"
  link="/images/benchmark-plot.png"
  alt="Throughput scaling across 1 to 64 cores"
  caption="Strong scaling benchmark. Click to open full-resolution original."
  class="plot"
>}}

{{< figure
  src="/images/architecture.svg"
  alt="Pipeline architecture diagram"
  caption="Theme-aware SVG diagram."
  class="diagram"
>}}
```

- Linked `figure.plot` and `figure.drawing` elements show `cursor: zoom-in` so readers can inspect the unmodified original.
- Under `@media (forced-colors: active)` and `@media print`, `.plot` and `.drawing` filters automatically reset to `none`.
- **Leave these classes off** photographs, UI screenshots, and plots where greyscale luminance carries numerical meaning.

---

## Semantic Line Breaks (Snapper)

Enabling `[params.snapper]` adds a **"One sentence per line"** toggle button in the footer of reading pages (persisted per reader in `localStorage` under `"sembr"`). Code blocks, math, footnotes, tables, figures, UI chrome, and any element with class `.no-sembr` are skipped automatically.

```toml
[params.snapper]
  enabled = true                            # explicitly toggle on/off
  url = "https://snapper.turtletech.us"     # footer attribution & badge link
  wasm = "/snapper-wasm/snapper_fmt.js"     # optional on-demand browser formatter
  default = "off"                           # "on" or "off" initial state
  badge = true                              # show Snapper in the footer service badges bar
```

Disable Snapper on an individual page (for example, a structured catalog or data page) in frontmatter:

```yaml
---
title: "Package Catalog"
snapper: false   # alias: sembr: false
---
```

`assets/js/sembr.js` works progressively across three modes:

1. **Build-time offsets (fastest, zero WASM download):** Pre-compute sentence break offsets into `data-snapper-cuts` attributes on built HTML paragraphs using the theme's bundled script (requires `parse5` in your site's `devDependencies` and the Snapper WASM artifacts):

   ```bash
   node themes/hello-friend-ng-hz/scripts/prepare-snapper.mjs public
   # or specify a custom WASM directory:
   node themes/hello-friend-ng-hz/scripts/prepare-snapper.mjs public --wasm static/snapper-wasm
   ```

2. **Pre-snapped source paragraphs:** Paragraphs already written one sentence per line in Markdown or Org work without any WASM module.
3. **On-demand WebAssembly fallback:** The theme ships no binary. Run the included build helper before Hugo (requires `curl`, `sha256sum`, `tar`, `cargo` with `wasm32-unknown-unknown`, and `wasm-pack`):

   ```bash
   themes/hello-friend-ng-hz/scripts/fetch-snapper-wasm.sh static/snapper-wasm
   ```

---

## Per-Page Light & Dark PDF Export

Enable automatic Light/Dark PDF download controls next to article titles (`layouts/partials/pdf-export.html`):

```toml
[params]
  postPdf = true
```

Place generated PDFs at `static/pdf/<content-base-name>-light.pdf` and/or `static/pdf/<content-base-name>-dark.pdf`. The control renders **only** on pages where at least one matching PDF exists, and hides cleanly in `@media print`.

- **Optional shortlinks or external mirrors:** Add `data/pdf_links.json` mapping each `<slug>` to `{ "light": "https://...", "dark": "https://..." }` (only `https://` or root-relative `/` paths are accepted).
- **Per-page opt-out:** Set `pdf: false` in frontmatter.
- **Custom placement:** Set Scratch keys (`pdfExportStyle`, `pdfExportSlug`, `pdfExportLabel`) and call `{{ partial "pdf-export.html" . }}` in a custom layout.

---

## Footer Service Badges (`site-services`)

Whenever one or more ecosystem integrations (`ookcite`, `meerkat`, `snapper`, `antics`) are enabled, `layouts/partials/site-services.html` automatically renders an accessible mascot badge bar in the footer using the bundled SVGs in `assets/img/services/` (subpath-safe and Hugo Modules compatible).

- On pages with an OokCite collection token, the OokCite badge deep-links straight to `/shared/<token>`.
- When `[params.meerkat] statsPage` is set, the Meerkat badge links to your local rollup page (language-aware).
- Hide individual badges with `badge = false` under any integration table, or toggle the whole bar globally:

```toml
[params.footer]
  serviceBadges = false
```

You can also append custom items to the bar:

```toml
[[params.services]]
  name = "Status"
  label = "Service status"
  url = "https://status.example.com/"
  # icon = "img/services/custom.svg"  # optional SVG with id="mascot" in assets/ or static/
  # viewBox = "0 0 36 36"
```

---

## Full-Text Search (Built-in & Lazy DocSearch)

### Built-In Zero-Dependency Search (`/search/`)

The theme includes a fast, zero-dependency client-side full-text search powered by `layouts/_default/index.json` and `assets/js/archive-search.js`.

1. Enable `"JSON"` output on `home` and configure `[params.search]` in `hugo.toml`:

```toml
[outputs]
  home = ["HTML", "RSS", "JSON"]

[params.search]
  enable = true
  searchableSections = ["posts"] # or ["posts", "snippets"]
```

2. Create `content/search/_index.md`:

```markdown
---
title: "Search"
---
```

Features:

- Weighted scoring across titles, exact title phrases, tags/categories, and body text
- Interactive section and taxonomy (`Tags`, `Categories`) filter checkboxes
- Highlighted `<mark>` match snippets and tag/category pills
- Shareable `?q=...` query parameter support
- Clean `<noscript>` fallback linking directly to tags, categories, and series

### Optional Lazy-Loaded Algolia DocSearch

To add a command-palette modal triggered by `Ctrl+K` / `Cmd+K` without paying upfront CDN costs on every page load:

```toml
[params.search]
  enable = true
  backend = "docsearch"
  searchableSections = ["posts"]

[params.algolia]
  appID = "YOUR_APP_ID"
  apiKey = "YOUR_SEARCH_ONLY_API_KEY"
  indexName = "your_index_name"
```

`assets/js/quick-search.js` renders a plain footer link (`Search Ctrl+K`) and downloads `@docsearch/js@3` + `@docsearch/css@3` **only** when a reader clicks Search or presses `Ctrl+K` / `Cmd+K`. If the CDN fails or JavaScript is disabled, the link navigates cleanly to `/search/`.

---

## Tags (`data/tag_titles.toml`) & Multi-Author Support

### Pretty Tag Display Names (`data/tag_titles.toml`)

Keep URL slugs ASCII and lowercase while displaying proper technical capitalization everywhere (on `/tags/`, tag archives, `<title>`, article term lists, and search results). Create `data/tag_titles.toml`:

```toml
cpp = "C++"
f2py = "f2py"
hpc = "HPC"
latex = "LaTeX"
nixos = "NixOS"
```

Both the slug (`cpp`) and display title (`C++`) match in the live tag filter on `/tags/`, while the URL stays `/tags/cpp/`.

### Featured Tags & Live Filtering

Pin frequently visited tags as quick-pick pills at the top of `/tags/`:

```toml
[params]
  featuredTags = ["fortran", "python", "nix", "hpc"]
```

`/tags/` also provides alphabetical A–Z jump links and instant client-side filtering (`assets/js/tag-filter.js`).

### Multi-Author Support & Author Bios

Set a site-wide default author in `hugo.toml`:

```toml
[params.author]
  name = "Jane Doe"
  byline = "Jane Doe"
  page = "/about/" # links the byline name to this URL when it matches byline
```

Assign single or multiple authors per post in frontmatter:

```yaml
---
title: "Collaborative Benchmark"
author: ["Jane Doe", "Ada Lovelace"]
---
```

To add a bio card to an author's taxonomy page (`/author/<slug>/`), create `data/authors/<Author Name>.yml` (or `.toml`):

```yaml
name: Ada Lovelace
photo: /images/authors/ada.jpg
bio: |
  Mathematician and writer working on analytical engines and numerical algorithms.
social:
  twitter: adalovelace
```

---

## Shortcodes & Markdown Render Hooks

### `image` Shortcode

Provided by `layouts/shortcodes/image.html` with `loading="lazy"` and `decoding="async"`:

| Parameter | Required | Default | Options / Notes |
| :--- | :---: | :--- | :--- |
| `src` | Yes | — | Image path or URL |
| `alt` | No | — | Plain-text alternative description |
| `position` | No | `left` | `left`, `center`, `right` |
| `style` | No | — | Inline CSS string |

```markdown
{{< image src="/images/example.png" alt="Architecture overview" position="center" style="border-radius: 8px;" >}}
```

### Hugo Built-In `figure` Shortcode

Standard [Hugo `figure` shortcode](https://gohugo.io/shortcodes/figure/) works directly with the theme's figure alignment classes (`left`, `center`, `right`) and dark-aware classes (`plot`, `diagram`, `drawing`):

```markdown
{{< figure
  src="/images/result.png"
  alt="Convergence plot"
  caption="Residual norm vs. iteration count."
  class="center plot"
  link="/images/result.png"
>}}
```

### Markdown Render Hooks

- **Headings** (`layouts/_default/_markup/render-heading.html`): adds an accessible `#` permalink anchor to every `h2` and `h3` (`aria-label="Permalink: ..."`), revealed on hover, keyboard focus, and touch screens.
- **Tables** (`layouts/_default/_markup/render-table.html`): wraps Markdown tables in a keyboard-focusable `<div class="table-scroll" role="group" tabindex="0">` with `scope="col"` headers, alignment classes, and `font-variant-numeric: tabular-nums`.
- **Images** (`layouts/_default/_markup/render-image.html`): resolves relative paths against page bundle resources and global `assets/`, automatically emits intrinsic `width` and `height` for raster images (`jpeg`, `png`, `gif`, `webp`, `bmp`, `tiff`) to prevent layout shift, adds `loading="lazy"` and `decoding="async"` by default, and preserves `title`, query/fragment parts, and safe Markdown image attributes.

### Cover Images

Add a cover image to a post via frontmatter (loaded from `/img/<cover>` with `loading="lazy" decoding="async"`):

```yaml
---
title: "Post with Cover"
cover: "my-cover.jpg"
---
```

---

## Comment Systems

Comments are opt-in per page via frontmatter:

```yaml
---
title: "Discuss This Post"
comments: true
---
```

Configure **one** provider in `hugo.toml`. (`layouts/partials/comments.html` evaluates providers in an `if / else if` chain in the order: Disqus -> Utterances -> IntenseDebate -> GraphComments -> CommentBox -> Remarkbox -> Remark42 -> Babbler / TtechComments.)

### Utterances (GitHub Issues)

```toml
[params.utterances]
  repo = "your-user/your-repo"
  issue = "pathname"
  theme = "photon-dark"
  label = "comments"
```

### Remark42 (Self-Hosted)

Automatically syncs with the active light/dark `data-theme`:

```toml
[params.remark42]
  host = "https://comments.example.com"
  siteID = "your-site-id"
```

### Babbler (`[params.babbler]` / `[params.ttechComments]`)

Automatically syncs live theme changes via origin-checked `postMessage` (`type: "ttech-theme"`):

```toml
[params.babbler] # alias: [params.ttechComments]
  enabled = true
  host = "https://comments.turtletech.us" # deploy on a dedicated origin to preserve iframe sandbox isolation
  siteID = "your-site-id"
  theme = "auto"                          # "auto", "light", or "dark"
  locale = "en"                           # defaults to site language
  # widgetIntegrity = "sha384-..."        # optional SRI hash for widget.js
  # version = "20260526-embed-cache"      # optional cache-bust tag
```

### GraphComments

```toml
[params.graphcomments]
  accountID = "your-graphcomment-id"
```

### CommentBox

`baseof.html` automatically loads `commentBox.min.js` when configured:

```toml
[params.commentbox]
  accountID = "your-project-id"
```

### IntenseDebate

```toml
[params.intensedebate]
  accountID = "your-intensedebate-account-id"
```

### Remarkbox

```toml
[params.remarkbox]
  accountID = "your-rb-owner-key"
```

### Disqus

```toml
[services.disqus]
  shortname = "your-disqus-shortname"
```

---

## Privacy-Friendly Analytics

All trackers are opt-in in `hugo.toml` and emit zero scripts unless configured (`layouts/partials/javascript.html`):

### Antics

Cookieless analytics rendered by `layouts/partials/antics.html` with configurable error capture and outbound-link events:

```toml
[params.antics]
  enabled = true
  host = "https://antics-api.turtletech.us"        # API origin (https:// or site-relative /)
  script = "/antics.js?v=2026-04-19-attention"     # optional script path override
  errors = true                                    # adds data-errors="true" for JS error capture
  outboundLinks = true                             # emit "Outbound Link" events on external clicks
  # integrity = "sha384-..."                       # optional SRI hash for the analytics script
  url = "https://antics.turtletech.us/"            # footer attribution & badge link
  badge = true                                     # show Antics in the footer service badges bar
```

### Umami

Includes automatic outbound link tracking:

```toml
[params.umami]
  host = "analytics.example.com"
  websiteId = "00000000-0000-0000-0000-000000000000"
```

### Plausible

Loads `script.hash.outbound-links.js`:

```toml
[params.plausible]
  host = "plausible.io"
  dataDomain = "example.com"
```

### GoatCounter

```toml
[params]
  goatCounter = "your-code" # loads https://your-code.goatcounter.com/count
```

### Clicky

```toml
[params]
  clicky = 123456789
```

### Microsoft Clarity

```toml
[params]
  microsoftClarity = "your-clarity-project-id"
```

> Enabling Umami, Plausible, Antics, Meerkat, Snapper, OokCite, or Babbler adds a subtle footer credit; set `disableTurtleTechAttribution = true` under `[params]` if you self-host elsewhere and want to omit the provider credit and built-in service badges (custom `[[params.services]]` entries remain visible unless `[params.footer] serviceBadges = false`).

---

## IndieWeb, Feeds, Structured Data & Badges

### Microformats2

Posts (`layouts/posts/single.html` and `article-byline.html`) emit semantic microformats2 markup out of the box: `h-entry`, `p-name`, `u-url`, `e-content`, `p-author h-card`, `dt-published`, and `dt-updated`.

### Webmentions

Configure discovery endpoints in `hugo.toml`:

```toml
[params.webmention]
  webmention = "https://webmention.io/example.com/webmention"
  pingback = "https://webmention.io/example.com/xmlrpc"
```

What this enables:

- `<link rel="webmention">` and `<link rel="pingback">` tags in `<head>`
- A Webmention submission form at the bottom of posts
- Static rendering of fetched webmentions stored at `data/webmentions/<slug>.json`, where `<slug>` is the post's `.RelPermalink` with trailing `/` removed and `/` replaced by `--` (for example, `/posts/hello-world/` -> `data/webmentions/--posts--hello-world.json`)
- Grouped avatar grid for reactions (`like-of`, `repost-of`) and client-side paginated conversation (`in-reply-to`, `mention-of`, 5 replies per page via `assets/js/webmention-pagination.js`)

The repository also includes [`getwms/`](../getwms/README.md), a small Rust utility for fetching webmention.io JSON files at build time.

### JSON Feed 1.1 & RSS

Enable JSON Feed 1.1 (`layouts/home.jsonfeed.json`) alongside RSS in `hugo.toml`:

```toml
[outputFormats]
  [outputFormats.JSONFeed]
    mediaType = "application/json"
    baseName = "feed"
    isPlainText = true

[outputs]
  home = ["HTML", "RSS", "JSON", "JSONFeed"]
```

`head.html` automatically links both `application/rss+xml` and `application/feed+json`, and the footer provides a direct RSS feed icon pointing to `posts/index.xml`.

### JSON-LD & Reference Managers

- Homepage emits `schema.org/WebSite` JSON-LD.
- Single pages in `posts` and `snippets` emit `schema.org/BlogPosting` JSON-LD (with authors, `datePublished`, `dateModified`, description, and preview image) plus `<meta name="prism.genre" content="blogentry">` for Zotero and citation managers.
- Standard OpenGraph (`_internal/opengraph.html`, skipped only when `params.isTheme = true`), Twitter Cards, and Schema microdata are included automatically.

### Git Commit Links

Link each article to its latest source commit when `enableGitInfo = true`:

```toml
enableGitInfo = true

[params]
  gitUrl = "https://github.com/your-user/your-site/commit/"
```

### Human Author Badge & Footer Extras

```toml
[params]
  showHumanAuthorBadge = true # renders bundled notbyai.fyi SVG badge on posts
  praiseNetlify = false       # set true to add "Hosted with Netlify." in footer

[params.liberapay]
  accountID = "your-liberapay-username" # adds Liberapay donate button in footer
```

---

## Social Icons (All 29 Supported Icons)

Configure social links on the homepage with `[[params.social]]` entries in `hugo.toml`:

```toml
[[params.social]]
  name = "github"
  url = "https://github.com/your-handle"
  rel = "me noopener" # optional; default is "me noopener"
```

All 29 exact icon names supported by `layouts/partials/svg.html`:

| Name | Service | Name | Service |
| :--- | :--- | :--- | :--- |
| `bluesky` | Bluesky | `kaggle` | Kaggle |
| `calendly` | Calendly | `keybase` | Keybase |
| `codechef` | CodeChef | `linkedin` | LinkedIn |
| `codepen` | CodePen | `mastodon` | Mastodon |
| `docker` | Docker | `orcid` | ORCID |
| `email` | Email (`mailto:...`) | `podcasts-apple` | Apple Podcasts |
| `facebook` | Facebook | `podcasts-google` | Google Podcasts |
| `gitbook` | GitBook | `publons` | Publons / Web of Science |
| `github` | GitHub | `slack` | Slack |
| `gitlab` | GitLab | `stackoverflow` | Stack Overflow |
| `goodreads` | Goodreads | `strava` | Strava |
| `googlescholar` | Google Scholar | `telegram` | Telegram |
| `gpg` | GPG / OpenPGP key | `twitch` | Twitch |
| `instagram` | Instagram | `twitter` | Twitter |
| | | `youtube` | YouTube |

Need an icon that is not listed? See [Adding a New Social Icon](../CONTRIBUTING.md#adding-a-new-social-icon).
