# Features Guide

Every built-in feature of Hello Friend NG-HZ with copy-pasteable TOML, Markdown, and HTML examples verified directly against the theme templates and stylesheets.

## Contents

- [Alerts & Callouts](#alerts--callouts)
- [Sticky Table of Contents](#sticky-table-of-contents)
- [MathJax 4 (Auto-Gated LaTeX)](#mathjax-4-auto-gated-latex)
- [Syntax Highlighting, Copy Button & Code Folding](#syntax-highlighting-copy-button--code-folding)
- [Reproducible Code Checkout Panels (`data/post_code.toml`)](#reproducible-code-checkout-panels-datapost_codetoml)
- [BibTeX Citation Box (`Cite this page`)](#bibtex-citation-box-cite-this-page)
- [Licenses, DOIs & Archived Copies](#licenses-dois--archived-copies)
- [OokCite Reading Lists, Citations & Bibliography Enrichment](#ookcite-reading-lists-citations--bibliography-enrichment)
- [Meerkat Dashboards (Rollups, Projects & Contributions)](#meerkat-dashboards-rollups-projects--contributions)
- [Maintained Packages Catalog](#maintained-packages-catalog)
- [Multi-Part Series Navigation](#multi-part-series-navigation)
- [Footnotes & Native Popovers](#footnotes--native-popovers)
- [Link Previews](#link-previews)
- [Dark-Aware Scientific Plots, Diagrams & Drawings](#dark-aware-scientific-plots-diagrams--drawings)
- [Semantic Line Breaks (Snapper)](#semantic-line-breaks-snapper)
- [Per-Page Light & Dark PDF Export](#per-page-light--dark-pdf-export)
- [Reading Offline](#reading-offline)
- [Footer Service Badges & OwlRSS](#footer-service-badges--owlrss)
- [Full-Text Search (Built-in, Babbler Hosted & Lazy DocSearch)](#full-text-search-built-in-babbler-hosted--lazy-docsearch)
- [Tags (`data/tag_titles.toml`) & Multi-Author Support](#tags-datatag_titlestoml--multi-author-support)
- [Shortcodes & Markdown Render Hooks](#shortcodes--markdown-render-hooks)
- [Comment Systems](#comment-systems)
- [Privacy-Friendly Analytics](#privacy-friendly-analytics)
- [Sharing Buttons](#sharing-buttons)
- [IndieWeb, Feeds, Discovery & Structured Data](#indieweb-feeds-discovery--structured-data)
- [Site & Source QA Scripts](#site--source-qa-scripts)
- [Social Icons (All 29 Supported Icons)](#social-icons-all-29-supported-icons)

---

## Alerts & Callouts

Six alert styles are defined in `assets/scss/_alerts.scss` using CSS `light-dark()` and `oklch` `color-mix()` borders so they adapt automatically across light and dark modes. Their text has a contrast of at least 7:1 in both, as WCAG 2.2 asks for at its level AAA.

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

Available alert classes: `.info-alert`, `.success-alert`, `.important-alert`, `.warning-alert`, `.error-alert`, and `.note-alert` (paired with `.alert`). Inline `<code>` and `<a>` inside alerts inherit high-contrast styling automatically. A lightweight `.notice--info` helper class is also available for subtle left-bordered notes.

GitHub / Obsidian Markdown alert blockquotes (`> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`) also render automatically via `layouts/_default/_markup/render-blockquote.html` with localized headings from `i18n/*.toml` and zero raw HTML. A note from Org has its title in an element with the class `.alert-heading`, which looks the same.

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

- On mobile and tablet viewports (`< 75rem`), the TOC renders as a clean collapsible `<details id="toc" class="article-contents">` disclosure above the article body with a heading count badge (`.article-contents__count`) and `44px` touch target.
- On wide viewports (`>= 75rem`), `.article-body:has(.article-contents)` automatically places the TOC into a sticky right-margin CSS Grid sidebar (`inset-block-start: 1rem`) without crowding the `44rem` reading measure, with deferred `assets/js/toc-scrollspy.ts` marking the link to the current section (`aria-current="location"`).
- Pages without nested headings (`<li>`) omit the TOC wrapper automatically.
- Single articles also display a zero-JS pure-CSS scroll-linked reading progress bar (`layouts/partials/reading-progress.html`, driven by `animation-timeline: scroll(root)` and disabled automatically under `prefers-reduced-motion`). Opt out site-wide with `[params] readingProgress = false` or per page with `readingProgress: false`.

---

## MathJax 4 (Auto-Gated LaTeX)

MathJax 4 is **auto-gated** in `layouts/_default/baseof.html`:

- Before checking for math delimiters, Hugo strips `<pre>`, `<code>`, `<script>`, and `<style>` blocks from `.Content`.
- MathJax loads **only** if the remaining prose contains `\(`, `\[`, `$$...$$`, or `\begin{align|alignat|equation|eqnarray|flalign|gather|multline}*`.
- Dollar signs and LaTeX examples inside code blocks never falsely load MathJax, and non-math pages incur zero MathJax requests.
- The menu and the theme button work before MathJax has loaded.
- No line ends between a formula and what belongs to it: a mark such as a comma, a bracket, the end of a word as in `\(n\)th`, or the number of a footnote.
- MathJax can also [draw the formulas when you build your site](#formulas-from-the-build). Then a page needs none of its scripts.

Override auto-detection explicitly in any page's frontmatter when needed:

```yaml
---
title: "Equation-Free Note"
math: false   # force disable
---
```

Or force-enable with `math: true`.

MathJax configuration lives in `assets/js/mathjax-config.ts` (bundled with `js.Build` and SHA-512 SRI, loading the `[tex]/ams` and `[tex]/unicode` packages with `tags: "ams"` for numbered equations, externalized from inline `<script>` for strict CSP compatibility). Wide display equations, and formulas in the text that are wider than their line, scroll horizontally inside `.post-content` without breaking mobile page layout.

Screen readers find a hidden MathML copy in every formula and read it in their own way. A right click on a formula, or the space bar, opens a menu with more for readers: the TeX source, a larger view, SVG in place of fonts, and speech or braille from MathJax itself ("Options", "Semantic Enrichment", and then "Speech" or "Braille"). MathJax remembers what they choose.

A strict `Content-Security-Policy` can stay as it is for all of this, because the theme starts the worker for speech from a file of your site instead of a `blob:` address. The policy only has to allow `https://unpkg.com` in `script-src`, `connect-src` and `font-src`, and `'unsafe-inline'` in `style-src`. For readers who choose SVG, `font-src` also needs `data:`, or the parts of their formulas stand too close together.

### Your Own Copy of MathJax

With the files of MathJax in `assets/mathjax/`, your pages take them from there and never ask unpkg.com. The policy then needs `'self'` in place of its address.

`npm install mathjax@4.1.3` gets the version that the theme is tested with. Hugo can read the files from `node_modules`, so they do not have to be in your repository. In `hugo.toml`, name the parts that a page or the menu of a formula can ask for:

```toml
[module]
  mounts = [
    { source = "assets", target = "assets" }, # Hugo's own rule for this folder, which ends with the first other one.
    { source = "node_modules/mathjax/tex-chtml.js", target = "assets/mathjax/tex-chtml.js" },
    { source = "node_modules/mathjax/a11y", target = "assets/mathjax/a11y" },
    { source = "node_modules/mathjax/input/tex/extensions", target = "assets/mathjax/input/tex/extensions" },
    { source = "node_modules/mathjax/output", target = "assets/mathjax/output" },
    { source = "node_modules/mathjax/sre", target = "assets/mathjax/sre" },
    { source = "node_modules/mathjax/ui", target = "assets/mathjax/ui" },
    { source = "node_modules/@mathjax/mathjax-newcm-font/chtml", target = "assets/mathjax/mathjax-newcm-font/chtml" },
    { source = "node_modules/@mathjax/mathjax-newcm-font/svg", target = "assets/mathjax/mathjax-newcm-font/svg" },
    { source = "node_modules/@mathjax/mathjax-newcm-font/svg.js", target = "assets/mathjax/mathjax-newcm-font/svg.js" },
  ]
```

These are about 20 MB, and a page with formulas loads less than half a megabyte of them. The theme publishes them below `/mathjax/` in a folder whose name changes with the files, so browsers can keep them for good. Hosts that read a `static/_headers` file, such as Cloudflare Pages and Netlify, tell them so with these lines:

```text
/mathjax/*
  Cache-Control: public, max-age=31536000, immutable
```

### Formulas from the Build

In a browser, MathJax cannot draw anything before its scripts are there, and until then readers see the TeX. `scripts/draw-formulas.ts` lets it draw the formulas in the pages of the built site instead:

```bash
node themes/hello-friend-ng-hz/scripts/draw-formulas.ts public
```

They look the same, since each page gets what MathJax writes in a browser. But they are there from the start, also without JavaScript, and need no more than a small style sheet and the fonts. Each page names the fonts of its formulas in its head, so that a browser loads them together with the styles.

- **Packages:** The command needs Node.js 22.18 or newer, `parse5`, and `mathjax`. The theme is tested with version 4.1.3 of MathJax. Both packages can be in the `node_modules` of your site. The fonts come from where they came before: [your own copy](#your-own-copy-of-mathjax) or unpkg.com.
- **Order:** Run it after the commands that read the text of the pages, such as those for Pagefind, for [e-books](#opt-in-epub-3-series-books-paramsepub), or for [copies in Markdown](#a-copy-of-each-page-in-markdown-markdowncopy), and before [`check-site.ts`](#scriptscheck-sitets-built-site--feed-validator). It can come before or after [`prepare-snapper.ts`](#preparing-the-pages-after-the-build).
- **Settings:** Those in `assets/js/mathjax-config.ts` count here as well, except for `startup` and the menu. What depends on the width of the window, such as `displayOverflow: "linebreak"`, does not work.
- **Mistakes:** The command names every formula that MathJax cannot read, and ends with an error.
- **What readers lose:** The menu of a formula, and with it SVG, speech, and braille. Screen readers still find the MathML, every display formula still carries a **Copy TeX** button that copies its raw TeX source, and the copy of a page in Markdown has the TeX.
- **What keeps MathJax:** The [reader of books](#reading-the-books-in-the-browser-layout-reader), which draws a chapter when somebody opens it. If the command cannot change a page, for example because of a mistake in its HTML, it says so, and the page draws its formulas in the browser as before.

### Opt-In Build-Time KaTeX (`transform.ToMath`)

For zero-CDN, zero-client-JS MathML rendered at Hugo build time, enable Goldmark passthrough and set `[params.math] engine = "katex"` (requires Hugo `>= 0.141`):

```toml
[params.math]
  engine = "katex" # "mathjax" (default) | "katex"
```

`layouts/_default/_markup/render-passthrough.html` compiles inline and display TeX delimiters via Hugo's native `transform.ToMath` directly to MathML with zero runtime requests.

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

For light-mode-adaptive syntax highlighting (WCAG AA tokens on `#f6f7f9` in light mode and `#1c1c1c` in dark mode via `light-dark()`), opt in with:

```toml
[params.syntax]
  theme = "auto"
```

### Code Blocks, Filename Headers & Synced Code Tabs

`layouts/_default/_markup/render-codeblock.html` enhances Markdown fenced code blocks while preserving `.highlight-wrapper > .highlight` for copy and folding scripts:

- **Header bar:** A bar above the code holds the fence's language and the Copy button. Pass `{title="path/to/file.rs"}` (aliases: `filename`, `file`, `caption`) to start it with a filename. Plain text (`text`, `plaintext`, `plain`, `txt`, or no language) gets no label, so without a title it has no bar. Copy then sits beside the code, or in a bar above it when the longest line needs the full width.
- **One-line blocks:** A single line gets no bar and no line number. It wraps with a hanging indent instead of scrolling sideways, never inside a flag such as `--theme`, and its label and Copy button share the first row. Set `{linenos=true}` on the fence to number it anyway.
- **Diff tinting & focus dimming:** `diff` fences tint added/removed lines. `{diff=true}` does the same for a fence in another language, which then has the colours of a diff instead of its own. `{focus=true}` paired with Chroma's `hl_lines` dims non-highlighted lines.
- **Listings far from the view:** The page states how many lines and columns each listing has (`--code-lines`, `--code-columns`), so a browser can leave out the words of a listing until it comes near the view, and a page with many of them answers sooner. Nothing moves then, and the search of the browser, links, selections, and the Copy button still reach every word. A single line, a table with line numbers, and all code of a site whose policy forbids `style` attributes are laid out at once. So is everything in Safari before version 26, where the search would not find words that are left out.
- **Synced tabbed examples (`{{< code-tabs >}}` / `{{< tab >}}`):** Render accessible ARIA tablists (`assets/js/code-tabs.ts`, loaded only on pages with code tabs) whose selected tab key persists across tab groups with the same `group` via `localStorage`. Without JavaScript, and on paper, all tabs are shown one below the other, each under its label:

```markdown
{{< code-tabs group="pkg" label="Install command" >}}
{{< tab label="Pixi" key="pixi" >}}
```bash
pixi add numpy
```
{{< /tab >}}
{{< tab label="uv" key="uv" >}}
```bash
uv pip install numpy
```
{{< /tab >}}
{{< /code-tabs >}}
```

### Copy-to-Clipboard Button

`assets/js/copyClipboard.ts` loads automatically (deferred and SRI-fingerprinted) on posts and any page containing `<pre>` or `post_code` data:

- Adds a keyboard-accessible **Copy** button to every `.highlight` code block: in the header bar when there is one, otherwise beside or above the code. It never covers the code.
- Adds a **Download** button beside **Copy** that saves the raw source of a code block using its header filename (or `<slug>-snippet.<ext>` inferred from the language).
- Adds a **Wrap** / **Unwrap** (`aria-pressed`) toggle beside **Copy** whenever a multi-line `.code-block` overflows horizontally, announcing wrap state changes via the live region.
- With `assets/js/code-lines.ts`, turns Chroma line numbers into interactive line-range permalinks (`#<block-id>-L12` on click, `#<block-id>-L12-L18` on `Shift+click`), updating the URL hash, copying the permalink, highlighting the target lines on load and hash changes, and auto-opening folded code blocks that contain a targeted line.
- Automatically strips Chroma line numbers from copied and downloaded text. They are also left out when a reader selects code by hand.
- Announces status changes to screen readers via a polite `role="status"` live region and selects the code text as a fallback if clipboard access is blocked.
- Also powers one-click copying for `.post-code` git checkout commands, `.cite-this-page` plain and BibTeX citations, and article `.heading-anchor` section permalinks (updating the URL fragment and announcing the copy without altering screen-reader link names).
- Under `@media print`, external prose links print their URLs inline while same-site links and citation download links stay clean.

### Article Reading Comfort & Standalone Read Aloud (`[params.articleReading]`)

Individual posts and single pages can offer an opt-in reading-comfort bar and standalone Web Speech Read Aloud without opening a series book:

```toml
[params.articleReading]
  enabled = true
```

- **Zero-FOUC typography & surfaces:** Readers choose text size (80 % to 160 %), font (`Default`, `Serif`, `Sans`, `Atkinson Hyperlegible Next`, `OpenDyslexic`), line spacing, measure, and surface (`Usual`, `Warm paper`, `Sepia`, `High contrast`, targeting WCAG AAA 7:1 contrast). Preferences persist in `localStorage` (`hf-article-reading`) and restore in `theme-init.ts` before first paint with cross-tab sync and a one-click reset.
- **Standalone Read Aloud:** Reuses the reader's sentence splitter, MathJax formula speech formatter, voice/speed selector, CSS Custom Highlight API word/sentence tracking, screen wake lock, and Media Session API controls, skipping folded `<details>` bodies and footnotes unless started from a selection.
- **Per-page control:** Set `articleReading: false` in front matter to disable the toolbar on a single page, or `articleReading: true` to enable it on one page when disabled site-wide.
- **Unified Export menu:** When a page has two or more download formats (Markdown, Org, PDF, or BibTeX), `layouts/partials/pdf-export.html` groups them into one compact **Export** disclosure menu (`<details>`) in the article header.

### Optional Code Folding

Fold `.highlight` code blocks of more than 17 lines in `hugo.toml`:

```toml
[params]
  codefold = true
```

`assets/js/codefold.ts` has **zero third-party CDN dependencies** and loads **only** on pages containing `class="highlight"`. A folded block shows its first 13 lines, and the last of them fade out. The **Expand code** / **Collapse code** button (`aria-controls`, `aria-expanded`) is a bar at the foot of the block. The block also opens by itself when the browser's search finds one of the hidden lines, or a link leads to one (`hidden="until-found"`). The Copy button and the reader views of browsers always have the whole code. Collapse scrolling respects `prefers-reduced-motion: reduce`, and `@media print` automatically expands all folded code blocks.

### Code That Readers Can Run (R)

Readers can run the R code of an article, change it, and see its output and its plots below it. They need nothing but their browser: [webR](https://docs.r-wasm.org/webr/latest/) is R for it, and all of its files come from your site.

1. Write the packages that your articles use into `webr.lock.json`, next to the configuration of your site:

   ```json
   {"wanted": ["dplyr", "ggplot2"]}
   ```

2. Fetch R, these packages, and those that they need themselves:

   ```bash
   node themes/hello-friend-ng-hz/scripts/fetch-webr.ts --update
   ```

   The lock file then has the version and the checksum of each. Commit it, but leave `static/webr/` out of Git. Before it starts Hugo, your build runs the same command without `--update`, and gets the same files again.

3. Turn it on in the front matter of an article, or for all of them under `[params]`:

   ```yaml
   runCode: true
   ```

- **Run** starts a listing. The listings of a page share their data, so those above it run first, unless they have run already and nobody has changed them since. **Stop** ends the code, and the next run starts R again.
- **Edit** opens a listing for changes. `Ctrl+Enter` (`Cmd+Enter`) runs it from there, and **Reset** brings the old code back.
- `{run=false}` behind the language of a fence leaves the buttons out, for code such as `install.packages("dplyr")`. `{run=true}` adds them to one listing of a page without `runCode`.
- The page finds the names of packages in the code: `library(dplyr)`, `dplyr::filter` or `"dplyr"`. Name the ones that only another package asks for: `runCode: ["precrec"]`.
- Nothing is loaded before the first run. R has 13 MB, and to these come the packages that the code of the page uses. If yours does without a package that another one brings along, write it into a second list of the lock file, `"without"`.
- The repository of webR can build a version again, and then the checksum does not fit any more. With `--mirror https://example.org/webr`, a build takes the packages from your site as it is online, and only the new ones from there.
- `webr/SOURCES.txt` names the version, the license and the source of each package, because many of the licenses ask for that.

With a content security policy, your pages need `'wasm-unsafe-eval'` in `script-src` and `'self'` in `connect-src`. R also makes small pieces of JavaScript while it runs. Give the files below `webr/r/` a policy of their own that allows this with `'unsafe-eval'`, so that your pages can do without it. If it is missing, R does not answer, and the page says so after two minutes. The [`_headers` file of the example site](../exampleSite/static/_headers) has these rules for Cloudflare Pages. It also lets browsers keep R and the packages for good, because their names change with each version.

### Code That Readers Can Run (Python)

Readers can also run `python` / `py` fenced code blocks directly in the browser using a self-hosted [Pyodide](https://pyodide.org/) WebAssembly runtime in a same-origin ES module Web Worker, with zero third-party CDNs, zero `blob:` workers, crisp Matplotlib SVG/PNG figure capture, sanitized rich HTML table output (`_repr_html_()` / `_repr_svg_()` / `display()`), and one-click reproducible script and notebook exports.

1. List the Python wheels that your articles need in `pyodide.lock.json`, next to your site configuration:

   ```json
   {"wanted": ["numpy", "scipy", "matplotlib"]}
   ```

2. Fetch Pyodide core and the verified wheels (and their dependencies) into `static/pyodide/`:

   ```bash
   node themes/hello-friend-ng-hz/scripts/fetch-pyodide.ts --update
   ```

   Commit `pyodide.lock.json` and leave `static/pyodide/` out of Git. Your CI build runs the same script without `--update` before `hugo`, reproducing the exact SRI- and SHA-256-verified assets and generating `static/pyodide/pyodide-worker.js`, `index.json` (including locked Python and wheel versions), and `SOURCES.txt`. Use `--mirror https://example.org/pyodide` to pull unchanged wheels from your live deployment.

3. Enable Python execution in front matter or under `[params]`:

   ```yaml
   runCodePython: true
   ```

   Or pass a list of pre-requested packages (`runCodePython: ["scipy"]`) for imports that are only loaded dynamically. When `static/pyodide/index.json` exists, `runCode: true` also enables Python blocks automatically alongside R blocks; each language maintains its own independent session and cell queue. Use `{run=false}` on any fence to omit the controls, or `{run=true}` to opt in a single fence on a page without `runCodePython`.

- **Figures and tables**: In default `auto` mode (`runCodePlotFormat: "auto"`), vector Matplotlib plots render as sanitized inline SVG figures (automatically inverted with `#plot-ink` in dark theme and namespaced against ID collisions), while raster `imshow` figures and dense plots (`> 2500` vertices) render as 144 DPI PNG canvases. Set `runCodePlotFormat: "svg"` or `"png"` per page or site-wide to force one format. Trailing expressions or `display(obj, title=...)` calls implementing `_repr_svg_()` or `_repr_html_()` (such as pandas/polars DataFrames) render inside strictly sanitized, WCAG-compliant responsive containers.
- **Reproducible exports**: Every page with runnable code renders a static zero-CLS export bar offering **Download .py (PEP 723)** (a `uv run`-ready inline script metadata block pinned to the site's locked wheels and Python version), **Download .R**, and **Download .ipynb** (valid Jupyter nbformat 4.5 notebooks with section headings and live edits reflected).

With a strict Content Security Policy, keep `'wasm-unsafe-eval'` in `script-src`, `'self'` in `worker-src` and `connect-src`, and apply the immutable cache headers for `/pyodide/py/*` and `/pyodide/packages/*` shown in [`exampleSite/static/_headers`](../exampleSite/static/_headers).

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

Validate entries, local checkouts, remote refs, and rendered HTML in CI with the bundled [`scripts/check_post_code.py`](../scripts/check_post_code.py) script (see [Site & Source QA Scripts](#site--source-qa-scripts)).

---

## BibTeX Citation Box (`Cite this page`)

Post pages (`layouts/posts/single.html`) automatically include a collapsible **Cite this page** `<details class="cite-this-page">` block generated by `layouts/partials/cite-this-page.html`:

- Plain-text citation (`Author (Year). Title. Permalink`), with the [DOI](#the-doi-of-an-article-doi) in place of the permalink when the article has one, paired with a one-click **Copy plain citation** button
- Ready-to-paste BibTeX `@online` entry with deterministic citation key (`<firstAuthorFamily><First3NonStopTitleWords><Year>`)
- One-click **Copy BibTeX** button wired to `copyClipboard.ts`
- Offline **Save RIS file** (`.ris`), **Save BibTeX (.bib)**, and **Save CSL-JSON (.json)** links for Zotero, EndNote, RefWorks, Pandoc, and Typst. Each link carries the serialized citation in a `data:` URI, so it works without JavaScript and without a connection on a page that the [browser has kept](#reading-offline)

Authors are pulled from frontmatter `author` (single string or list) and fall back to `params.author.byline` -> `params.author.name` -> `site.Title`.

A series that is [read as a book](#reading-the-books-in-the-browser-layout-reader) has the same citation for each of its chapters.

When two articles have the same author, first three significant title words and year, their
BibTeX entries can get the same key. `check-site.ts` reports both paths. Keep the first key
and put the other article's key in `data/citation_keys.toml`. Use its path without a trailing slash.

```toml
"/posts/light-in-water-part-two" = "taylorLightWaterPart2020b"
```

The key starts with a letter or digit and can also contain periods, underscores and hyphens.
It names the reference files, the BibTeX entry and the CSL-JSON record. The chapter uses the
article's key wherever it appears on the shelf.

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

## Licenses, DOIs & Archived Copies

What others need to cite an article, to use it, and to find it when its site is gone.

### The License of an Article (`license`)

Say once what others may do with your texts:

```toml
[params]
  license = "CC BY 4.0"
```

The theme knows the licenses of [Creative Commons](https://creativecommons.org/share-your-work/cclicenses/), such as `CC BY-NC-SA 4.0` and `CC0`, and links to their text. Any other license is a name, or a name with an address:

```toml
[params.license]
  name = "Our terms"
  url = "/terms/"
```

The footer of a page has its license, unless your site has a `copyright`, which takes its place. In the [EPUB books](#opt-in-epub-3-series-books-paramsepub) it is below the title of each chapter. The head of each page and its JSON-LD name it for programs, and so do the RSS feed, `llms.txt`, the [copies in Markdown](#a-copy-of-each-page-in-markdown-markdowncopy), and the metadata of the books.

An article with other terms has a `license` in its front matter. `license: false` takes the license of the site away from it.

A category can have a license for its articles. It stands in the front matter of the page of the category, such as `content/categories/research/_index.md`:

```yaml
---
title: Research
license: CC BY 4.0
---
```

Each article of the category has this license then, except for those with a `license` of their own. If two categories of an article have different licenses, the article needs one of its own, and Hugo warns you about it.

Wherever a license differs from that of the site, the article shows it below the text as well, and the feeds name it.

### The DOI of an Article (`doi`)

A DOI is an address for citations. It still leads to an article after your site has moved. Give it in the front matter:

```yaml
doi: "10.5281/zenodo.1234567"
```

The article shows it below the text, and [**Cite this page**](#bibtex-citation-box-cite-this-page) names it in place of the address and in the BibTeX entry. Reference managers read it in `<meta name="citation_doi">`, and other programs in `<link rel="cite-as">`, the JSON-LD, and the RSS feed.

[Rogue Scholar](https://rogue-scholar.org/) is a free archive for blogs about science. It registers a DOI for each article and keeps the full text. For this it needs a feed with the full text, texts under CC BY, and [a short form](https://rogue-scholar.org/faq) that you fill in once. If your articles start with a quotation holding your own opening line, set [`quotedLead`](#json-feed-11--configurable-rss-paramsrss) before you fill in the form. Rogue Scholar leaves quotations out of the abstract.

A part of your site can be a blog there as well, such as a category or a section: name the address of its page in the form. Only this part needs [CC BY](#the-license-of-an-article-license) and [a feed with the full text of all articles](#json-feed-11--configurable-rss-paramsrss) then.

After that, this command gets the DOIs, and no article needs one in its front matter:

```bash
node themes/hello-friend-ng-hz/scripts/fetch-dois.ts --site-url https://example.com
```

Run it before Hugo. It writes `data/dois.json`, where each DOI stands beside the path of its article:

```json
{
  "/posts/ice": "10.59350/abcde-12345"
}
```

A blog that is not registered gets no file. If the service does not answer, the command fails, and the file stays as it is.

Other archives take single articles, also under the other licenses of Creative Commons: [Zenodo](https://zenodo.org/) those about research, and [Knowledge Commons Works](https://works.hcommons.org/) also others. This command puts articles of your built site there, each with its light [PDF](#per-page-light--dark-pdf-export) and its [copy in Markdown](#a-copy-of-each-page-in-markdown-markdowncopy):

```bash
export INVENIO_TOKEN=...  # a token from the settings of your account there
node themes/hello-friend-ng-hz/scripts/register-dois.ts --service https://zenodo.org \
  --type publication-other posts/ice posts/snow
```

The archive gets what the pages say about the articles: title, description, authors with their [ORCID iD and organizations](#author-identity-json-ld-graph--reference-managers), date, tags, language, license, and address. A description that the page cuts off after 300 characters goes there without its last, unfinished sentence. Each archive has its own names for the types of texts, in a list such as `https://zenodo.org/api/vocabularies/resourcetypes?size=200`.

The articles are drafts at first, which only you can see. Look at them, because nobody can take back what is published. The same command with `--publish` publishes them as they are then, also with what you have changed in them. An article that is published already stays as it is, so a second run does no harm.

After that, the command from above finds their DOIs by your ORCID iD. They lead to the copies in the archive, and those name the address of your article:

```bash
node themes/hello-friend-ng-hz/scripts/fetch-dois.ts --site-url https://example.com \
  --service https://zenodo.org --orcid 0000-0002-1825-0097
```

### Copies in the Internet Archive

This command asks the [Internet Archive](https://web.archive.org/) for a copy of each page that has none there, and then of those that have changed since their last one:

```bash
node themes/hello-friend-ng-hz/scripts/archive-pages.ts --public-dir public \
  --site-url https://example.com --sections posts
```

Run it after you have published your site. The archive wants to know who asks, so the command needs the two keys of [your account](https://archive.org/account/s3.php) in the environment, as `ARCHIVE_ORG_ACCESS_KEY` and `ARCHIVE_ORG_SECRET_KEY`. One run asks for at most 20 pages (`--max-pages`) and ends after ten minutes (`--max-duration-ms`). The next one goes on with the others.

---

## OokCite Reading Lists, Citations & Bibliography Enrichment

Integrate [OokCite](https://ookcite.turtletech.us/) shared reading lists, single-work citation cards, standalone BibTeX blocks, zero-JS reading shelves, and Pandoc `#refs` enrichment:

```toml
[params.ookcite]
  enabled = true                                  # toggle integration (also emits footer badge)
  host = "https://ookcite.turtletech.us"          # public web host
  apiHost = "https://ookcite-api.turtletech.us"   # API host (alias: api_host)
  autoDetect = true                               # auto-detect <host>/shared/<token> links in .Content
  fetchRemoteBib = true                           # fetch export.bib at build time to enrich Pandoc #refs DOIs
  remote = false                                  # opt in to build-time API fetches for ookcite-work & ookcite-reading-list
  # embedIntegrity = "sha384-..."                 # SRI hash override for collection.js (pinned by default for default apiHost; "" disables SRI)
  badge = true                                    # show OokCite in the footer service badges bar
  citeThisPage = true                             # show the BibTeX "Cite this page" disclosure on posts
```

- `embedIntegrity` (alias `embed_integrity`) ships pinned to a `sha384` hash for the default `apiHost`. When using a custom `apiHost`, SRI is cleared with a build warning unless you provide `embedIntegrity`; setting `embedIntegrity = ""` disables SRI explicitly, and a malformed hash fails the build.
- `remote` / `fetchRemoteBib` (alias `fetch_remote_bib`): `ookcite-work` and `ookcite-reading-list` stay offline-safe by default (`remote` falls back to `fetchRemoteBib`, defaulting to `false`), while Pandoc `#refs` enrichment in `ookcite-bibliography.html` reads `fetchRemoteBib` (default `true`).

### Pandoc `#refs` Enrichment & Auto-Detection

1. **Frontmatter token:** Set `ookcite: "your_share_token"` (alias `ookciteToken`) in frontmatter. At build time (`layouts/partials/ookcite-bibliography.html`), when `fetchRemoteBib = true`, Hugo fetches `<apiHost>/api/v1/shared/<token>/export.bib`, matches DOIs inside Pandoc `<div id="refs"><div class="csl-entry">` blocks, attaches accessible **Copy BibTeX** / **View BibTeX** controls (`ookcite-copy.html`) without the abstract and the fields that OokCite keeps for itself, and places the **Browse in OokCite / Cite & save / Download .bib** toolbar (`ookcite-tools.html`) above `#refs`. Every Pandoc `#refs` bibliography entry cited via `#ref-...` links also receives accessible `role="doc-backlink"` return arrows (`layouts/partials/citation-backlinks.html`) jumping back to each citing occurrence in the text.
2. **Auto-detected link:** With `autoDetect = true`, linking to `<host>/shared/<token>` anywhere in a post automatically attaches the toolbar and deep-links the footer OokCite badge to that collection.

### `ookcite-collection` Shortcode & `ookcite-tools.html` Partial

Embed a shared collection as a modal dialog, inline web component, or sandboxed iframe:

```markdown
{{< ookcite-collection token="your_share_token" title="Further Reading" >}}
{{< ookcite-collection token="your_share_token" mode="inline" groupBy="year" searchable="true" showAbstract="true" limit="10" >}}
{{< ookcite-collection token="your_share_token" mode="iframe" compact="true" hideHeader="true" >}}
```

Positional arguments: `0=token`, `1=title`, `2=mode`. Snake-case aliases (such as `group_by`, `show_bibtex`, `hide_header`, `site_base`, `api_base`) are also accepted.

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `token` | *(required)* | OokCite share token (`[A-Za-z0-9_-]{6,64}`) |
| `title` | Page title / `"Reading list"` | Accessible heading / iframe title |
| `mode` | `"dialog"` | `"dialog"` (modal button), `"inline"` (lazy web component), or `"iframe"` (sandboxed `/embed` iframe) |
| `groupBy` | — | `"year"` or `"none"` |
| `searchable` | — | Boolean: enable search input inside the web component |
| `showBibtex` | — | Boolean: show inline BibTeX entries |
| `showAbstract` | — | Boolean: show paper abstracts |
| `showPdf` | — | Boolean: show PDF links |
| `showExport` | — | Boolean: show export controls |
| `compact` | — | Boolean: compact layout (passed to web component and iframe `?compact=`) |
| `hideHeader` | — | Boolean: hide collection header (passed to web component and iframe `?hide_header=`) |
| `limit` | — | Positive integer cap on displayed works |
| `siteBase` | — | Optional `https://` web host override for the web component |
| `apiBase` | — | Optional `https://` API host override for the web component |

`assets/js/ookcite-embed.ts` loads **only** on pages with an OokCite token, shortcode, or `.ook-copy`/`.ook-tools` markup. In `dialog` and `inline` modes, the web component loads on demand and syncs with live light/dark toggles. A copied entry is announced to screen readers, and the buttons that open an abstract or a BibTeX entry say whether it is open. In `iframe` mode, `theme`, `compact`, `hide_header`, `group_by`, and `limit` are passed via query parameters with `postMessage` theme sync (`ookcite:theme`) and auto-height resizing (`ookcite:resize`).

### `ookcite-work` (Single-Paper Citation Card)

Render a single paper card (`layouts/partials/ookcite-work.html` / `{{< ookcite-work >}}`) either offline from explicit fields or by fetching formatted metadata from `/api/v1/works/cite` at build time when `remote = true`:

```markdown
{{< ookcite-work
  doi="10.1038/s41586-020-2649-2"
  title="Array programming with NumPy"
  authors="Charles R. Harris et al."
  venue="Nature"
  year="2020"
  note="Foundational reference for the array API."
>}}
@article{harris2020array,
  title   = {Array programming with NumPy},
  author  = {Harris, Charles R. and others},
  journal = {Nature},
  year    = {2020},
  doi     = {10.1038/s41586-020-2649-2}
}
{{< /ookcite-work >}}

{{< ookcite-work doi="10.1038/s41586-020-2649-2" style="ieee" remote="true" >}}
```

Positional arguments: `0=doi` (or `id`), `1=style`.

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `id` / `doi` | — | Work identifier or DOI (strips `https://doi.org/` or `doi:` prefix) |
| `style` | `"apa"` | Citation style for remote fetches: `"apa"`, `"ieee"`, `"chicago-author-date"`, `"nature"`, or `"american-chemical-society"` |
| `remote` | `[params.ookcite].remote` (`false`) | Override build-time `/api/v1/works/cite` fetch |
| `title`, `authors`, `year`, `venue`, `url`, `note` | — | Offline metadata fields (also act as overrides when `remote = true`) |
| `bibtex` | — | BibTeX string (alias `bib`, or shortcode body starting with `@`); adds **Copy BibTeX** / **View BibTeX** controls |
| `headingLevel` | `3` | Heading level (`2`–`6`, alias `heading_level`) |

### `ookcite-bib` (Standalone BibTeX Disclosure & `.bib` Download)

Render a standalone BibTeX `<details>` disclosure with a **Copy BibTeX** button and an optional build-time static `.bib` download generated via `resources.FromString` (`layouts/partials/ookcite-bib.html` / `{{< ookcite-bib >}}`):

```markdown
{{< ookcite-bib slug="harris2020array" label="Harris et al. (2020)" open="false" >}}
@article{harris2020array,
  title   = {Array programming with NumPy},
  author  = {Harris, Charles R. and others},
  journal = {Nature},
  year    = {2020}
}
{{< /ookcite-bib >}}
```

Positional arguments: `0=id`, `1=label`.

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `id` / `slug` | BibTeX key / `"citation"` | Base filename slug for the generated `.bib` download (`ookcite/<slug>-<hash>.bib`) |
| `label` / `doi` | BibTeX key / `"BibTeX entry"` | Accessible label for the disclosure region and copy button |
| `bib` | Shortcode body | BibTeX entry text (alias `bibtex`) |
| `download` | `true` | Emit a static downloadable `.bib` asset link |
| `open` | `false` | Open the BibTeX `<details>` block by default |

### `ookcite-reading-list` (Zero-JS Reading Shelf)

Render a static, zero-JS reading shelf (`layouts/partials/ookcite-reading-list.html` / `{{< ookcite-reading-list >}}`) from a local `site.Data` JSON/YAML/TOML file (dot-paths supported) or a remote OokCite API endpoint, with optional interactive upgrade:

```markdown
{{< ookcite-reading-list data="reading.comp_chem" title="Essential Reading" limit="12" >}}
{{< ookcite-reading-list token="your_share_token" remote="true" endpoint="reading-list" interactive="true" mode="dialog" >}}
```

Positional arguments: `0=data`, `1=title`, `2=token`.

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `data` | — | Key or dot-path under `site.Data` (fallback when `remote` is false or fails) |
| `token` | — | OokCite share token (enables remote API fetch, export links, and interactive upgrade) |
| `endpoint` | `"shared"` | Remote API endpoint: `"shared"` (`/api/v1/shared/<token>`) or `"reading-list"` (`/api/v1/reading-lists/shared/<token>`) |
| `remote` | `[params.ookcite].remote` (`false`) | Fetch the shelf JSON from the API at build time |
| `title` / `description` | Payload metadata / `"Reading list"` | Heading and intro copy overrides |
| `limit` | — | Positive integer cap on rendered items |
| `showExports` | `true` | Show `.bib`, `.ris`, and `.csl.json` export links (when `token` is set) plus a generated combined `.bib` download (when entries include inline BibTeX) |
| `interactive` | `false` | Append `ookcite-tools.html` below the static list when `token` is set |
| `mode` | `"dialog"` | Mode forwarded to `ookcite-tools.html` when `interactive = true` (`"dialog"`, `"inline"`, or `"iframe"`) |
| `headingLevel` | `2` | Shelf heading level (`2`–`5`, alias `heading_level`; items use `headingLevel + 1`) |

When a shelf contains more than one work, `assets/js/ookcite-shelf.ts` progressively enhances it (loaded once per page via SRI-fingerprinted script, hidden without JavaScript) with live multi-word filtering across title, authors, venue, year, DOI, and notes, dynamic sorting (`Default order`, `Newest first`, `Oldest first`, `Title (A–Z)`), `Escape` reset, and an empty-state **Clear filter** recovery bar.

---

## Meerkat Dashboards (Rollups, Projects & Contributions)

Render zero-telemetry build-time open-source dashboards generated by [Meerkat](https://meerkat.turtletech.us/) (`schema_version` 1 or 2 / v0.4 JSON). Everything renders to static HTML with tabular numerals and zero runtime network requests.

```toml
[params.meerkat]
  enabled = true
  dataFile = "adoption_rollup"   # default data key for meerkat-rollup (data/adoption_rollup.json)
  statsPage = "/stats/"          # links the footer Meerkat badge to your local dashboard
  # chart = "/img/adoption.svg"  # optional default dark-aware chart for meerkat-rollup
  # url = "https://meerkat.turtletech.us/" # fallback URL when statsPage is unset
  badge = true                   # show Meerkat in the footer service badges bar
```

### `meerkat-rollup` (Portfolio Rollup)

Embed a multi-project adoption dashboard with `{{< meerkat-rollup >}}` or `{{ partial "meerkat-rollup.html" (dict ...) }}`:

```markdown
{{< meerkat-rollup >}}
{{< meerkat-rollup data="adoption_rollup" charts="/img/adoption.svg,/img/citations.svg" chartClass="diagram" category="scientific" sort="openssf" showContributions="true" >}}
```

Positional arguments: `0=data`, `1=chart`, `2=sort`.

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `data` | `params.meerkat.dataFile` or `"adoption_rollup"` | Key under `site.Data` (without `.json`) |
| `chart` | `params.meerkat.chart` | Single static chart path rendered above the project cards (the build reads the size of a local file, SVG included, so nothing moves when the chart loads) |
| `charts` | — | Additional chart path(s) (slice in partials or comma-separated string in shortcodes; deduplicated with `chart`) |
| `chartClass` | `"plot"` | `<figure>` theme class for charts: `"plot"`, `"diagram"`, or `"none"` |
| `category` | — | Filter projects by `category` or `category_name` (when set, embedded contributions are omitted) |
| `sort` | `"downloads"` | Initial project card sort order: `"downloads"`, `"stars"`, `"citations"`, `"views"`, `"dependents"`, `"openssf"`, `"code"`, `"fair"`, or `"name"` |
| `showLinks` | `true` | Show Docs, Repository, JSON, Cap’n Proto, and Antics links under each project card |
| `showContributions` | `true` | Automatically render embedded `rollup.contributions` via `meerkat-contributions.html` when `category` is unset |
| `headingLevel` | `2` | Heading level (`2`–`5`) for project card titles |

Supported v2 KPIs include Downloads, Stars, Citations, Unique DOIs, Lines of code, Source files, Dependent packages, Dependent repositories, Maintained projects, Docs views (30d), Visitor-days (30d), and Projects (`ok/total`), plus per-project stewardship (`role`, `area`, `since`, `note`), category & primary language badges, Bus factor, OpenSSF (`X.X/10`), and FAIR (`passed/total`) checks.

When more than one project is present, `assets/js/meerkat-rollup.ts` progressively enhances the rollup (loaded once per page via SRI-fingerprinted script, hidden without JavaScript) with live multi-word filtering, category filter pills with counts, dynamic metric sorting (`Downloads`, `Stars`, `Citations`, `30d views`, `Lines of code`, `Dependents`, `OpenSSF score`, `FAIR checks`, `Name (A–Z)`), an empty-state **Clear filters** recovery bar, `Escape` reset, and shareable `?q=&cat=&sort=` URL synchronization when a single rollup is on the page.

### `meerkat-project` (Single-Project `StatsSnapshot`)

Render a detailed single-project card from a Meerkat `StatsSnapshot` (`schema_version` 1 or 2) using `{{< meerkat-project >}}` or `{{ partial "meerkat-project.html" (dict ...) }}`:

```markdown
{{< meerkat-project data="stats.my_package" charts="/img/pkg-downloads.svg" citationCff="/CITATION.cff" headingLevel="3" >}}
```

Positional arguments: `0=data`, `1=charts`.

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `data` | *(required)* | Key or dot-path under `site.Data` (e.g., `"meerkat"` or `"stats.meerkat"`) |
| `charts` | — | Optional slice or comma-separated static chart paths |
| `chartClass` | `"plot"` | `<figure>` theme class: `"plot"`, `"diagram"`, or `"none"` |
| `showFair` | `true` | Render the collapsible FAIR software `<details>` checklist |
| `showCodebase` | `true` | Render the top-6 language breakdown table with native `<progress>` share bars |
| `showSustainability` | `true` | Render git health & sustainability stats (Commits 90d/365d/total, Authors, New contributors 90d, Bus factor, OpenSSF score, Libyears, Outdated deps, CI) |
| `showStandards` | `true` | Render standards export links (`CITATION.cff`, `codemeta.json`, `RO-Crate`, `SBOM`) |
| `citationCff`, `codemeta`, `rocrate`, `sbom` | Snapshot `standards`/`exports` | Optional `https://` or root-relative URL overrides for standards metadata exports |
| `headingLevel` | `2` | Card heading level (`2`–`5`; subsections use `headingLevel + 1`) |

Also renders release tag & SPDX license link, headline KPIs (Downloads, Stars, Forks, Citations, Lines of code, FAIR checks), package **Registries** table (`crates.io`, `PyPI`, `conda-forge`, `npm`, `CRAN`), and **Scholarly impact** (citations, works, Zenodo downloads/views, and linked DOIs).

### `meerkat-contributions` (Upstream OSS Contributions)

Render a standalone upstream contributions ledger (`data/contributions.json` or any dot-path under `site.Data`) with `{{< meerkat-contributions >}}` or `{{ partial "meerkat-contributions.html" (dict ...) }}`:

```markdown
{{< meerkat-contributions data="contributions" sort="prs" headingLevel="2" >}}
```

Positional arguments: `0=data`, `1=sort`.

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `data` | `"contributions"` | Key or dot-path under `site.Data` (partials also accept a preloaded `payload` map) |
| `sort` | `"prs"` | Card sort order: `"prs"`, `"reviews"`, `"commits"`, `"stars"`, `"downloads"`, or `"name"` |
| `headingLevel` | `2` | Section heading level (`2`–`5`; repository cards use `headingLevel + 1`) |

Displays contributor identity (`name`, `@handle`, linked `ORCID`), aggregate KPIs (Merged PRs, Reviewed PRs, Commits, Upstream stars, Upstream downloads, Maintainer roles, Projects), and per-repository cards with role/language badges, highlights, linked merged/reviewed PR counts, contributor rank, stars, and published packages.

When more than one repository is listed, the same progressive `assets/js/meerkat-rollup.ts` toolbar (loaded once per page, hidden without JavaScript) adds live multi-word search, role filter pills with counts, dynamic sorting (`Merged PRs`, `Reviewed PRs`, `Commits`, `Upstream stars`, `Upstream downloads`, `Name (A–Z)`), and empty-state filter recovery. Embedded contributions inside `meerkat-rollup` stay interactive without colliding with the primary rollup’s `?q=&cat=&sort=` URL state.

---

## Maintained Packages Catalog

Render a searchable, multi-ecosystem maintained-packages ledger with `{{< packages-catalog >}}` or `{{ partial "packages-catalog.html" (dict "Page" . ...) }}` backed by a `site.Data` YAML/JSON/TOML file (see `exampleSite/data/packages.yaml` for the schema):

```markdown
{{< packages-catalog >}}
{{< packages-catalog data="packages" kicker="Published packages" idPrefix="oss" headingLevel="2" showPdf="true" pdfSlug="packages" writeAccessPdfSlug="write-access" >}}
```

Positional argument: `0=data`.

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `Page` | *(partial only)* | Hugo `Page` context (required when calling the partial directly with `showPdf` or `$data.pdfs`) |
| `data` | `"packages"` | Key under `site.Data` |
| `kicker` | `$data.kicker` -> `$data.title` -> `"Maintained packages"` | Masthead kicker text |
| `idPrefix` | `"pkg"` | Unique anchor/ID prefix so multiple catalogs can coexist on one page |
| `headingLevel` | `2` | Ecosystem heading level (`2`–`4`; package rows use `+1`, retired rows use `+2`) |
| `ariaLabel` | `"Package catalog"` | Root `<section>` `aria-label` |
| `showPdf` | On when `$data.pdfs` is set | Set `"true"` to render PDF controls using `pdfSlug` / `writeAccessPdfSlug` when `$data.pdfs` is empty |
| `pdfSlug` / `pdfLabel` | — / `"Packages PDF"` | Fallback primary PDF slug and button label |
| `writeAccessPdfSlug` / `writeAccessPdfLabel` | — / `"Write-access PDF"` | Fallback write-access PDF slug and button label |
| `sourceUrl` / `sourceLabel` | `$data.source_url` / `$data.source_label` | Provenance link in the catalog footer |
| `checkCommand` | `$data.check_command` | Verification command displayed in the catalog footer |
| `showFooter` | Shown when `sourceUrl`/`sourceLabel`/`checkCommand` exists | Set `"false"` to hide the provenance footer |

Built-in capabilities:

- **CSP-clean interactive script (`assets/js/packages-catalog.ts`)** loads **only** on pages containing the catalog (zero inline scripts or styles).
- **Live filtering:** Filters active and retired packages by multi-word queries across name, summary, ecosystem, role, and maintainer notes with a polite `aria-live` status readout (including matched ecosystem counts), shareable `?q=` URL synchronization (when a single catalog is present), `ArrowDown` jump to the first visible package link, `Escape` to clear, an explicit empty state with a **Clear filter** recovery button, hidden non-matching ecosystems and jump links, automatic open/restore of retired `<details>` panels during search or hash/jump navigation, and filter state restoration across back/forward cache navigation.
- **Native `<progress>` distribution meters:** Renders per-ecosystem package count bars and jump links above the ledger.
- **Lazy multi-forge write-access ledger:** When `upstream.data_url` points to a same-origin JSON manifest, expanding the **Write access** `<details>` panel fetches it once on demand and renders forge filter tabs, live organization filtering with zero-match clear recovery, **Most repos** / **A–Z** organization sorting, and public repository tables. The line below the heading gives the figures of `upstream` (`total`, `forge_count`, `org_count`) and, with `upstream.updated`, the date they were taken on, which can be older than that of the catalog (`updated`).
- **Retired registries:** Collapsible **Retired** section grouped into per-registry `<details>` disclosures with `last_touched` metadata.
- **Single-page ergonomics:** Pages using `{{< packages-catalog >}}` automatically suppress the Snapper toggle (`snapper-active.html`) and avoid duplicating header PDF buttons (`layouts/_default/single.html`). Their `<main>` has the class `post--packages`, for styles that only such a page needs, or that it should not get.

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

- **Top bar** (`series-position.html`): series link, `Part X of Y` counter, and **Previous part** (`rel="prev"`) / **Next part** (`rel="next"`) links ordered chronologically with plainified titles. In a narrow column these two links have a line of their own.
- **Bottom index** (`series.html` / `series-list.html`): complete ordered list of every part in the series with dates, reading times, `aria-current="page"` on the current post, and `Code` badges for entries present in `data/post_code.toml`.
- **Series & collection archive pages** (`collections.html` + `assets/js/collections-filter.ts`): `/series/`, `/categories/`, and `/author/` list all populated terms with entry counts, total reading time (for series), and "Start with" / "Latest" links; taxonomies with 2+ entries progressively enable a CSP-clean interactive filter & sort toolbar (**Latest updated**, **Most entries**, **Longest read**, **A–Z**) with shareable `?q=&sort=` URL sync, `ArrowDown` / `Escape` keyboard shortcuts, and empty-state recovery; `/series/<slug>/` renders the part count, total read time, and full ordered reading list.

### Opt-In EPUB 3 Series Books (`[params.epub]`)

Generate valid, zero-dependency EPUB 3 anthologies for every series (with embedded raster fallbacks, MathML/SVG declarations, NCX + EPUB 3 nav landmarks, factual EPUB Accessibility 1.1 OPF discovery metadata, DPUB-ARIA roles on footnotes and bibliographies, and e-ink CSS) and expose **EPUB** download pills on default-language `/series/`, `/series/<slug>/` (alongside RSS/JSON), and in-article series reading lists:

```toml
[params.epub]
  enabled = true
  dir = "/epub" # site-relative output directory (default: "/epub")
```

Run `scripts/build_epub.py` after `hugo` (and before `scripts/check-site.ts` so every download link is verified):

```bash
python3 themes/hello-friend-ng-hz/scripts/build_epub.py \
  --site public --all-series --out-dir public/epub
# For subpath deployments (e.g. baseURL = "https://example.com/blog/"):
python3 themes/hello-friend-ng-hz/scripts/build_epub.py \
  --site public --base-path /blog --all-series --out-dir public/epub
```

A book has to work offline: images from the site itself are packed into it, while images on other sites and embedded videos, audio, or slides become links. A link to something the book leaves out, such as the comments below a post, leads to the web page.

A series whose page has a text, in `content/series/hugo-101/_index.md`, gives its book the [description](#author-identity-json-ld-graph--reference-managers) of that page. Any other book has the description of its first post.

The book of `/series/hugo-101/` is called `series-hugo-101.epub`. A folder name with anything but unaccented letters, digits, and `._+-` also gets a short hash (`/series/c#/` becomes `series-c-951a4d36.epub`), so that no two series share a book.

### Covers for the Books (`[params.epub.covers]`)

A command draws a cover for every book, from its title, its authors, and its posts. Many of the drawings have a part for each post. The cover is on the page of the series, on [the shelf](#reading-the-books-in-the-browser-layout-reader), and in the EPUB. The same posts bring the same bytes on every computer, so there is no picture to keep in the repository.

```toml
[params.epub]
  enabled = true
  covers = true # waves made of the sentences of each book
```

A table gives a book another drawing, other colors, or a picture of your own. It knows the book by the name of its file, without `series-` and `.epub`:

```toml
[params.epub.covers]
  hugo-101 = { drawing = "arches", colors = "petrol" }
  "c++-by-example" = { drawing = "squares", seed = 29 }
  my-travels = { image = "/images/harbor.jpg", caption = "The harbor in May." }
```

| Setting | What it does |
| :--- | :--- |
| `drawing` | One of the drawings below. Without it, the cover has `sentences` |
| `colors` | `night`, `petrol`, `wine`, `forest`, `plum`, `graphite`, and `brick` are dark. `ochre`, `sand`, `bone`, `sage`, `sky`, and `rose` are light. Without it, the name of the book chooses |
| `seed` | Another number makes other `patterns` and `squares` |
| `caption` | The text beside the cover on the page of the series. Each drawing has one, in the `cover*` keys of `i18n/en.toml`. `""` leaves it out |
| `image` | A picture of your site instead of a drawing. E-readers need a PNG or a JPEG. A cover is one and a half times as high as wide, and a picture with other sides is cut to that |

| Drawing | What it shows |
| :--- | :--- |
| `sentences` | Waves. The longer a sentence of the posts, the higher they rise |
| `bridge` | A bridge whose pylons have a cable on either side for every post |
| `layers` | The layers of a keyboard, one for every post |
| `letter-pairs` | The home row of Colemak. The wider an arc, the more often one letter follows the other in the posts |
| `moons` | The moons of a month. A post came out under each of the colored ones |
| `punched-card` | A punched card with the title, and one card for every post |
| `strokes` | The three strokes that begin a comment for Doxygen. The longer a post, the more lines they have |
| `sun` | A sun with a ray for every post, as long as it takes to read |
| `copies` | The cover itself, again and again |
| `patterns` | What becomes of two substances that react and spread (Gray and Scott) |
| `squares` | A line through some points, and the squares that it makes as small as possible |
| `arches` | Arches, one behind the other |
| `beliefs` | What is known about the share of water on a globe, before the first toss and after each of nine |
| `compass` | The winds of an old sea chart, and the lines between them |
| `envelope` | A sealed letter whose flap is made of straight lines |
| `hypercube` | A network in which every machine has six neighbors, and a way through it |
| `leaves` | An open book, seen from above |
| `snowflakes` | Snowflakes of Koch, one in the other |
| `tilde` | A tilde, the short name of the home folder |
| `tunnel` | A tunnel to another machine |
| `valleys` | The energy surface of Müller and Brown, and the path between two of its valleys |

Run the command before `build_epub.py`:

```bash
hugo
node themes/hello-friend-ng-hz/scripts/draw-covers.ts public
python3 themes/hello-friend-ng-hz/scripts/build_epub.py \
  --site public --all-series --out-dir public/epub
```

- **Packages:** It needs Node.js 22.18 or newer, `parse5`, and `@resvg/resvg-wasm`, which can be in the `node_modules` of your site. The theme is tested with version 2.6.2 of `@resvg/resvg-wasm`. Another version may draw other pictures, so keep it in your lock file.
- **Order:** Run it after `hugo`, and before the commands that [change the text of the pages](#preparing-the-pages-after-the-build). `build_epub.py` makes no book whose cover is missing. `hugo server` shows your own pictures, but no drawings.
- **Files:** A drawing is an SVG next to the EPUB, about 7 KB over the wire, and a PNG of 1600 x 2400 pixels, which goes into the book because few e-readers show an SVG.
- **Letters:** The titles have [Literata](https://github.com/googlefonts/literata), with its Latin, Greek, and Cyrillic letters. `--font fonts/NotoSerifJP.ttf` adds those of another font. The letters are shapes in the drawing, so nobody has to load a font for them.
- **Your own drawing:** Each one is a module in `scripts/lib/covers/drawings/`. It gets the book, the colors, and numbers of chance that stay the same, and returns the shapes.

### Reading the Books in the Browser (`layout: "reader"`)

The books can also be read on the site itself, as on an e-reader. This needs `[params.epub]`, the files that `build_epub.py` makes, and one page, `content/read.md`:

```yaml
---
title: "Read"
layout: "reader"
outputs: ["HTML", "OPDS"]
description: "Read each series as a book in the browser, or download it as an EPUB."
---

Every series on this site is also a book.
```

Adding `"OPDS"` to `outputs` on the reader page (or via `[[cascade]]` targeting `"/read"`) publishes an [OPDS 2.0](https://drafts.opds.io/opds-2.0) catalog at `/read/opds.json` with publication metadata, cover links, descriptions, languages, Readium accessibility metadata, and open-access EPUB 3 acquisition links, advertises `<link rel="catalog" type="application/opds+json" href="...">` in `<head>`, and links the catalog from `/read/` and `/feeds/` for Thorium Reader, Readium, KOReader, and mobile e-readers. Serve `/read/opds.json` with `Content-Type: application/opds+json; charset=utf-8` in `static/_headers`.

The shelf shows the [cover](#covers-for-the-books-paramsepubcovers) of each book, status filter pills (**All**, **In progress**, **Unread**, **Finished**, **Annotated**), sort controls (**Recent**, **Title (A–Z)**, **Length**), per-book badges for highlights, notes, bookmarks, flashcards, and offline availability, and (when `[params.offline]` is enabled) a one-click **Keep offline** / **Remove offline** button that caches the whole EPUB, its cover, chapter images, and MathJax scripts via the service worker. The series index links to the shelf. A series has a **Read** link beside **EPUB**. On each post, **Open in book reader** beside the part number and below the article leads straight to its chapter. A post in two books has a link for each. These links need both the reader page and a book for the series.

- **Pages or one long text:** A wide window shows two pages side by side. The arrow keys, Page Up, Page Down, the space bar, the wheel, a swipe, a tap beside the text, and the buttons below it turn the page. A slider leads to any place in the book. A heading, a caption, and the title of a fold or a note stay on one page with the first lines below them, unless the page is too low for that. A figure, a short quote or note, and code of less than ten lines stay in one piece, unless they are higher than a page.
- **Reading options:** The size of the text (80 % to 220 %), the font, the space between lines, between paragraphs (tight, normal, or loose), and between letters, the column layout in paged mode (auto, one, or two columns), the length of lines and their alignment, hyphens, a focus reading ruler (`g`, nudged with `[` and `]`), the colors of the pages, and the dark theme. The widest space between letters is 0.18 em, as in [a study](https://doi.org/10.1073/pnas.1205566109) in which children with dyslexia read faster and with fewer mistakes when the letters stood apart.
- **Distraction-free immersion and fullscreen:** Pressing `z` (or choosing **Distraction-free** in the bar or **More** menu) slides the top and bottom chrome out of view without reflowing the page. Moving the pointer near the top or bottom edge, focusing a control, or opening a panel peeks the chrome back in; `Escape` closes any open panel first and then exits immersion. On browsers that support the Fullscreen API, **More** also offers a **Fullscreen** toggle.
- **Fonts:** Besides the fonts of your site and the one of the reader's system, there are two for all words of a book. [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) is made for readers with low vision: letters that look alike in other fonts do not in this one. [OpenDyslexic](https://opendyslexic.org/) is made for readers with dyslexia. Many of them find such a font more comfortable, but an [analysis of 15 studies](https://doi.org/10.1007/s11881-026-00389-8) has found no reliable gain in speed or accuracy.
- **Colors:** The pages can be sepia or have a high contrast, each in the light and in the dark theme. The whole window has these colors while a book is open. Every text of a book has a contrast of at least 7 to 1 with what lies behind it, also in the usual colors. Colored code has at least 4.5 to 1.
- **Contents, asset tabs, jump-back, and search:** Both panels cover the whole book. They stand beside the text, and on a phone they lie over it. When a book contains figures, tables, code listings, or display equations, the Contents panel adds WAI-ARIA tabs for each non-empty category so readers can jump straight to any figure, table, listing, or equation across chapters. Any non-linear jump (via contents, asset tabs, search, slider, chapter links, or `n`/`p`) shows a dismissible **Back to ...** chip that returns to the exact prior chapter and page without cluttering browser history. The search marks what it has found in the text. Enter leads from one match to the next, and the panel says which one that is, as in "Match 3 of 12". The `/read/` shelf also has a search field that searches the text of all books (streaming only the text files before images, one book at a time until the first match renders, and caching chapter text in memory), lists matches by book with surrounding words, and opens any match straight at its passage.
- **Highlights, bookmarks, and notes:** Buttons beside selected words highlight them in one of four colors, open a note about them, copy a direct link to those words (`#quote=...`), or copy the quotation with its author, title, date, and link. Selecting a single word also adds a **Look up** link to its Wiktionary entry in the language of the book, without making any network request until followed. Each color can be renamed, and its text has a contrast of at least 7.5 to 1 in both themes. A page can have a bookmark, which can have a note as well. A panel lists all of these in the order of the book, filters by color, bookmarks, or live multi-word search across quotes, notes, chapter titles, and color names, leads back to each one, copies or downloads (`<book>-notes.md`) the shown list as Markdown with color names and a link to every chapter, exports the shown marks for **Obsidian** (YAML frontmatter, highlight color tags, and callouts), **Readwise** (RFC 4180 CSV), or **W3C Web Annotations** (`http://www.w3.org/ns/anno.jsonld` JSON-LD `AnnotationPage` with `TextQuoteSelector` and `TextPositionSelector`), and builds a link carrying all highlights and notes after `#` (`#notes=...`, never sent to any server) so another reader sees them apart from their own and can add them.
- **Inline cross-reference popovers:** Links inside a chapter pointing to bibliography entries (`#ref-*`, `.csl-entry`), figures (`#fig-*`, `<figure>`), tables (`#tbl-*`, `<table>`), or display equations (`#eq-*`, `.math-block`) open in a native HTML Popover on hover or click (both same-chapter and cross-chapter), keeping the inline link text intact for search, highlights, and read-aloud. Each popover includes a **Jump to target** button that navigates to the target and activates the jump-back chip.
- **Sync devices** (optional). With `params.readerSync` set to a same-origin path (such as `"/api/reading"`) or an explicit `https://` endpoint and a compatible conditional-put backend (such as the bundled [Pages Function and D1](../services/reader-sync/README.md) or an S3/object-store gateway returning RFC 9110 strong ETags), readers can join two devices by code, link or QR image. The browser encrypts the records before it sends them. The controls only appear on sites that offer the service. Sites that need epoch-versioned envelopes, per-device revocation with key rotation, six-digit SAS device verification, or 24-word recovery phrases can also configure `[params.readerSync]` as a table with an optional same-origin ES module implementing the open `ReaderSyncAdapter` interface (`assets/js/lib/reader/sync-adapter.ts`):

  ```toml
  [params.readerSync]
    endpoint = "/api/reading"
    adapter = "/js/reader-sync-v2.js"
  ```

  When `adapter` is omitted, the built-in v1 WebCrypto adapter (`hf-reader:1`) is used and all v2 controls stay hidden.
- **Notes on another device:** The same panel saves the highlights, bookmarks, notes, deletion tombstones (`hf:deleted`), and flashcards as a file, with their colors, custom color names, FSRS-6 schedules, and the place where the reader is. Opened in the same book on another device, the file adds what is not there yet, keeps the newer text and more-progressed schedule of each card, honours newer removals so deleted highlights do not resurrect, and offers a button to jump to the saved place. The file has the form of the [EPUB Annotations](https://www.w3.org/TR/epub-anno-10/), a draft of the W3C for programs that show e-books, with flashcards stored under `hf:cards`.
- **Flashcards and spaced repetition:** Selected words (`f` or **Card** in the selection bar) or any highlight or bookmark in the Notes panel (**Card**) open a flashcard editor prefilled from the quotation and its note, with **Swap front and back** to turn a quotation into a question-and-answer prompt. Cards are scheduled with FSRS-6 across **Again**, **Hard**, **Good**, and **Easy** ratings (`1` to `4` after **Show answer** with `Space` or `Enter`), and can be reviewed per book (`v`, the Notes panel, or the **More** menu) or across all books from the `/read/` shelf. Any book or the whole shelf exports to Anki plain-text TSV (`#separator:tab`, `#html:false`, `#columns:Front`, `Back`, `Tags`) ready for direct import in Anki 2.1.54+.
- **Reading aloud:** A voice of the browser reads the book from the page in view, or from the selected words, to the end. The sentence and the word that it says have a color, and the pages turn along. The buttons below the text let it pause, lead to the sentence before or after, set a sleep timer (15, 30, 45, or 60 minutes, or **End of chapter**, pausing cleanly at a sentence or chapter boundary), and choose its speed and another voice. When supported by the browser, the Media Session API exposes the current chapter, book, author, and cover artwork with OS and lock-screen play/pause/previous/next/stop controls. On a narrow phone, the speed, voice, and sleep timer sit in a second row below the playback buttons so you can read the name. In a short window the controls share one line. It leaves out code, and also the footnotes and the list of references, unless the reader begins there. A short formula is said in words, and a long one is "formula".
- **The place in each book:** A book opens where the reader has left it, and the shelf says how much of it is read. The line below the text also estimates how many minutes are left in the chapter (and in the book when more chapters follow), starting at 238 words a minute ([Brysbaert 2019](https://doi.org/10.1016/j.jml.2019.104047)) and adapting to the reader's own pace while ignoring pages that are only flipped past, jumps via contents or search, and hidden-tab time. This place, the highlights, and the bookmarks are known by their words, so they are found again after the post has changed. A highlight whose words are gone stays in the list with its note.
- **Without a connection:** A book that somebody has opened opens again without one when your site has [`[params.offline]`](#reading-offline).
- **Citations:** The menu shows the [citation](#bibtex-citation-box-cite-this-page) of the chapter that is open, unless `citeThisPage` turns citations off for the site or for the page of the reader.
- **With the keyboard or a screen reader:** The pages follow what has the focus, what a screen reader reads, and what the search of the browser finds. The focus also goes along when the reader turns a page, so the Tab key and a screen reader go on from what is in view. A screen reader hears the page and the title of a new chapter after every step. When a footnote, a panel, a menu, or a dialog closes, the focus comes back to its place in the text, or goes to what the panel has led to. On the last page of a chapter, the button for the next page has the title of the next chapter in its name.
- **Keys:** `c` opens the contents, `/` the search, `m` the notes, and `o` the options. `h` highlights the selected words in the active color, `1` to `4` highlight in each of the four colors (or switch the active color), `b` sets a bookmark or takes it away, `a` writes a note about the selected words, or else about the page, `f` makes a flashcard, and `v` opens flashcard review. `r` lets a voice read aloud, pause, and go on. `g` toggles the focus reading ruler (`[` and `]` nudge it up or down), and `z` toggles distraction-free immersion. `n` and `p` lead to the next chapter and to the one before. `+` and `-` change the size of the text. The switch that turns off the single-key shortcuts of the site also turns off these.
- **As in a post:** Footnotes, copy buttons, the image viewer, and MathJax work in a book too. **Print this chapter** prints the open chapter with its highlights, and **Print whole book** assembles a clean title page, clickable table of contents, and every chapter with saved highlights and rendered MathJax formulas for printing or Save as PDF, then cleans up after printing.

An address can lead into a book:

| Address | What it opens |
| :--- | :--- |
| `/read/` | The shelf |
| `/read/?book=hugo-101` | The book of `/series/hugo-101/`, where the reader has left it |
| `/read/?book=hugo-101&chapter=my-post` | The post whose address ends in `/my-post/` |
| `/read/?book=hugo-101&chapter=my-post#setup` | The heading with the ID `setup` in this post |

What to know about it:

- Its scripts (`assets/js/reader.ts`) and styles (`assets/scss/reader.scss`) load only on this page.
- `Atkinson Hyperlegible Next` (48 KB, and 53 KB for italics) and `OpenDyslexic` (103 to 118 KB for each of four files) come only when a reader chooses them. Both are under the SIL Open Font License 1.1, and Hugo puts their files with the licenses into `/fonts/hyperlegible/` and `/fonts/opendyslexic/` of a site that has the page of the reader. The first one has Latin letters only, so other letters are in the font of your site.
- Sepia and high contrast win over the colors that your site sets, but only in an open book. For the usual colors, the contrast is that of the theme. If your site sets its own, look at theirs. A printed chapter has the colors for paper, and a system that forces its colors on all pages does so in a book too.
- The browser keeps a local copy of the reading position, highlights, notes, bookmarks and flashcards in `hf-book:<name>`, `hf-marks:<name>` and `hf-cards:<name>`. Unless the site offers sync and the reader chooses to pair, moving them requires a file. Color names, display preferences and voice settings stay on the device.
- Safari deletes [what a site has kept](https://webkit.org/tracking-prevention/) once somebody has used it for seven days without a visit to that site, unless the site is on the Home Screen. The panel with the notes says so in Safari, until the reader has files with all of them. The page also asks the browser to keep its data for good, but not in Firefox, which would ask the reader.
- The file with the notes ends in `.annotations`. It is a ZIP archive with `annotations.json`. Each mark has a name in it, so a second file adds nothing twice, and of two versions of a note or highlight color the newer one stays. Removals are recorded as timestamped tombstones (`hf:deleted`) so a mark removed more recently on one device is not resurrected by an older file, while a newer edit still wins. When a file is for another book, the page asks before it adds the notes. It also opens the files that Thorium Reader writes, keeps their highlight colors across round trips (displaying orange as yellow and purple as pink), and ignores their tags.
- The colors of highlights, of what the search has found, and of what a voice says need the CSS Custom Highlight API (Chrome 105, Firefox 140, Safari 17.2). In an older browser, highlights and matches are only in their lists.
- The voices belong to the browser and the computer, so they are not the same for every reader. Some of them, such as those that Chrome names after Google, send the text to a server. Not every voice tells which word it says. On Linux, browsers take their voices from Speech Dispatcher (`speech-dispatcher`), and Chrome does so only when it is started with `--enable-speech-dispatcher`.
- Only the text of a book is downloaded. Its images come from the site when the reader gets near them. `build_epub.py` writes down where they are, so build the books again after an update of the theme.
- The books have to be on the same server as the page. The reader uses no frames or inline scripts, and loads nothing from a `blob:` address, so a strict `Content-Security-Policy` can stay as it is.
- It needs JavaScript and the Popover API (Chrome 114, Firefox 125, Safari 17). In an older browser, the page offers the EPUB and the posts instead.
- The reader labels and messages (such as "Page 3 of 10", search counts, highlight announcements, and flashcard prompts) come from the `reader*` keys in `i18n/*.toml`, delivered to the scripts in a non-executable `<script type="application/json" id="site-i18n">` block by `layouts/partials/script-i18n.html`. Only the spoken descriptions that MathJax generates for formulas remain English. The optional pairing controls carry their own translated messages on the shelf.

---

## Footnotes & Native Popovers

Standard Markdown footnotes work out of the box with Goldmark (`[markup.goldmark.extensions] footnote = true`) and clean fallback `.footnotes` styling.

Interactive hover/click footnote popovers are powered by the zero-CDN **native HTML Popover API** (`assets/js/footnotes.ts`) by default whenever `littlefoot = true` or `[params.footnotes] mode = "popover"`:

```toml
[params.footnotes]
  mode = "popover" # "popover" (default, zero-CDN) | "littlefoot" (legacy CDN) | "none"
```

- `assets/js/footnotes.ts` loads **only** on pages whose rendered HTML contains `footnote-ref`, keeps `<sup id="fnref:...">` intact for Snapper parity, supports keyboard Escape / light-dismiss / hover reveal, and positions via CSS custom properties (`--fn-left`, `--fn-top`) for strict CSP compliance.
- No line begins with the number of a footnote, or with a mark that follows it. `layouts/partials/footnote-numbers.html` puts both into one element when the site is built.
- The number of a footnote in a heading is no part of the contents, of a book's contents, or of the search index. Hugo has it in the ID that it makes for the heading, so give the heading an ID of its own: `## Ice[^1] {#ice}`.
- The number of a footnote is a link to the list until its script makes it a button. Both have the same box, so the text around it stays in its place. A screen reader calls both a link, and says of the button whether the footnote is open. When that closes, the number has the focus again. The style sheet knows the mode from `data-footnote-mode` on `<html>`.
- Setting `mode = "littlefoot"` opts back into Littlefoot 4.1.2 from jsDelivr with SHA-384 SRI. Setting `mode = "none"` (or omitting `littlefoot`) uses plain accessible anchor jumps.

---

## Link Previews

While the mouse rests on a link, or the keyboard is on it, a box beside the link shows what is there:

```toml
[params.linkPreviews]
  enable = true
```

| The link leads to | The box shows |
| :--- | :--- |
| An article or another page | Its title, date and reading time, and its [description](#author-identity-json-ld-graph--reference-managers) |
| A series, a tag or another list | Its title and its first five entries |
| A part of a page, such as `/posts/ice/#results` | That section, figure, table, listing, or entry of the bibliography. A part with formulas that MathJax draws in the browser shows the start of the page instead. [Formulas from the build](#formulas-from-the-build) are no obstacle |
| A part of the same page | The same, as long as it is not in view |
| Another site | The title and the description of the page, or the authors, the journal and the abstract of a paper, [once you have asked for them](#previews-of-other-sites) |

- `assets/js/link-previews.ts` loads only on single pages with links in their text. It reads a page of your site once the mouse has rested on its link for a moment, and asks no other site for anything. On touch and pen screens, tapping a previewable link opens its popover first with a direct open action, and tapping the link again follows it. No page is loaded for readers who have told their browser to save data.
- The mouse can go onto the box, to scroll it or to follow a link in it. `Esc` closes it.
- Readers turn the previews off with the button in the box, and off or on with the key `l` or the switch in the list of [keyboard shortcuts](#command-palette-smart-404-archive-filter--keyboard-shortcuts). The browser remembers the choice (in `localStorage`, under `"hf-link-previews"`). All three need that list, which a site has unless it sets `keyboardShortcuts = false`.
- `linkPreviews: false` in the front matter turns them off for the links of one page, and `linkPreviews: true` on for one page of a site without them. Links inside an element with `data-no-preview` never have one.

### Previews of Other Sites

What other sites say about their pages comes from `data/link_previews.json`. A command writes this file. It finds the links in a built site and asks each linked page once, so your readers never ask another site only by looking at a link:

```bash
hugo
node themes/hello-friend-ng-hz/scripts/fetch-link-previews.ts --site-url https://example.com
hugo
```

It needs Node.js 22.18 or newer and `parse5`, which can be in the `node_modules` of your site.

- Commit the file, or keep it between builds. The next run then asks only for new links, and again for pages that gave no answer: after a day, and then after 2, 4, 8, 16 and always 30 days.
- A run asks for up to 100 links, and leaves a second between two requests to the same host. `--max-links 0` asks for all of them. `--skip example.org,example.net` leaves hosts out, such as those that refuse everything but a browser.
- A host that answers with the status 429, for too many requests, gets no more of them in the same run. A longer `--host-delay-ms` helps when you have many links to it.
- Links to DOIs and to arXiv get the data of the paper from [the registry of its DOI](https://citation.doi.org/docs.html).
- The text of any other page is its description for search engines or for link cards, whichever is longer. A page without one has its first paragraph.
- Each entry has a `title`, and can have `details`, a `text` and the language of both in `lang`. You can change an entry or write one yourself, and the command leaves it as it is.
- At the end, the command lists the links that lead to pages which are not there any more.
- Each page gets a file of its own with the entries for its links, which the browser loads when the mouse rests on the first of them. The names of these files change with their content, so your server can let browsers keep everything in `/link-previews/` for good.

---

## Dark-Aware Scientific Plots, Diagrams & Drawings

`assets/scss/_figures.scss` provides three opt-in `<figure>` classes so technical graphics look crisp in both light and dark themes without exporting duplicate raster assets:

| Class | Best for | Dark-theme behavior |
| :--- | :--- | :--- |
| `diagram` | Embedded SVGs that include `@media (prefers-color-scheme: dark)` rules | Sets `color-scheme: light` / `color-scheme: dark` on `figure.diagram img` so the SVG inherits the site's active theme toggle (see [MDN: inherited color scheme in embedded elements](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-color-scheme#inherited_color_scheme_in_embedded_elements)) |
| `plot` | Scientific charts on white paper with colored data series (Matplotlib, ggplot2, gnuplot, etc.) | Automatically injects the `#plot-ink` SVG filter (`assets/figures/plot-ink.svg`) on pages containing `class="plot"` — inverts neutral paper, axes, and gridlines while preserving chromatic data colors |
| `drawing` | Monochrome sketches, handwriting, or black-and-white line art | Applies `filter: invert(92%) hue-rotate(180deg)` in dark mode |

For a plot with two drawings, add `data-plot-pair` and the classes `plot no-invert` to the figure.
Wrap its `picture` in a link with `data-light` and `data-dark` pointing to the full drawings on your site.
In the caption, a download link inside `.figure-links` can use the same attributes for a pair of PNGs.
When you change the page color in the reader, the drawing, the enlarged view and the download change together.
**Keep offline** saves both sets of files. Printing uses the light drawing.

The EPUB includes the dark drawing when the exporter can pack it.
For WebP drawings, put a PNG of the same name beside each one.
Reading apps that ignore the color preference in a `picture` show its light fallback.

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
- **Actual size.** When a picture is larger than the screen, choose **Actual size** to read the labels or inspect a detail. Drag the plot on a touch screen or use the arrow keys while the picture has focus. Press the same button to fit the picture again. Opening another picture also restores the fit.
- **Native `<dialog>` Lightbox (`assets/js/lightbox.ts`):** Single pages containing images or figures automatically enable a keyboard-accessible lightbox (`Esc` to close, `←`/`→` and `Home`/`End` to move between the images, live `<picture>`/`srcset` resolution) with an **Original colors** toggle (`c` when single-key shortcuts are enabled) for `.plot` and `.drawing` figures. Each picture is itself the button that opens it, so it keeps the place and the size that your styles give it. `data-lightbox-src` on an image names another file to show there. Opt out site-wide with `[params] lightbox = false`, per page with `lightbox: false`, or for one image with `data-no-lightbox` or the class `no-lightbox` on it or around it.
- Under `@media (forced-colors: active)` and `@media print`, `.plot` and `.drawing` filters automatically reset to `none`.
- **Leave these classes off** photographs, UI screenshots, and plots where greyscale luminance carries numerical meaning.

---

## Editorial Freshness, Margin Sidenotes, Related Posts & Backlinks

### Editorial Freshness & Supersession Notices (`layouts/partials/post-freshness.html`)

Flag superseded guides or archival posts automatically (all notices carry `data-pagefind-ignore`):

```toml
[params.freshness]
  enabled = true
  maxAgeYears = 5 # optional age threshold using max(date, lastmod)
```

Per-page frontmatter options:

```yaml
superseded_by: "/posts/newer-guide/" # or { url = "...", title = "..." }
outdated_note: "API signatures changed in v2; see the migration guide."
evergreen: true # opt out of age-based archival notices (alias: freshness: false)
```

Relative `superseded_by` targets are verified via `site.GetPage` and `os.FileExists` (rendering plain text with a build warning if unresolved rather than a broken link).

### Tufte-Style Margin Sidenotes (`{{< sidenote >}}`)

```markdown
{{< sidenote label="Margin note" side="left" >}}
Supplementary note rendered as a margin aside on wide viewports (`>= 75rem`) and an accessible `<details>` disclosure on narrow screens.
{{< /sidenote >}}
```

`assets/js/sidenotes.ts` loads only on pages containing sidenotes and responds live to viewport breakpoint changes.

### Related Posts, Backlinks, Cross-Post Citation Graph & Per-Post Bibliography Drawer

Opt in via `hugo.toml` (disable per page with `relatedPosts: false`, `backlinks: false`, or `bibliography: false`):

```toml
[params]
  relatedPosts = true # uses Hugo's [related] indices
  backlinks = true    # build-time cached scan of internal links, Cited-by edges, and Cited-together co-citations
  bibliography = true # collapsible per-post bibliography drawer (BibTeX, BibLaTeX, CSL-JSON, RIS, APA, IEEE)
```

When `backlinks = true`, `layouts/partials/backlinks-index.html` scans raw content in a single cached pass to compute **Referenced by** internal backlinks, **Cited by** edges (posts citing a page's DOI or `citation_keys` entry), and **Cited together** co-citation neighbors (posts sharing cited DOIs or `#ref-...` keys, ranked by shared reference count), linking directly to `/read/` book chapters when a post belongs to a series book.

When `bibliography = true`, articles containing Pandoc `#refs` entries, `ookcite-work` cards, or standalone DOI links render a collapsible **References in this post** drawer (`layouts/partials/bibliography-drawer.html`) that degrades cleanly without JavaScript and upgrades via `assets/js/bibliography.ts` with instant BibTeX, BibLaTeX, CSL-JSON, RIS, APA, and IEEE preview, copy, download, optional local `data/bibliography.json` CSL-JSON merging (`[params.bibliography] dataFile`), and on-demand OokCite BibTeX enrichment when an `ookcite` collection token is attached.

---

## Semantic Line Breaks (Snapper)

Enabling `[params.snapper]` adds a **"One sentence per line"** button to the footer of reading pages. The browser remembers the choice of each reader (in `localStorage`, under `"sembr"`). Code blocks, mathematics, tables, figures, controls, the entries of a bibliography, and everything with the class `no-sembr` stay as they are. The number of a footnote stays with its sentence, and a copied paragraph has no additional line breaks.

It needs nothing else: `enabled = true` is enough for a set of simple rules, which know common abbreviations. A site can also have its sentences found by [Snapper](https://snapper.turtletech.us/) itself, [after the build](#preparing-the-pages-after-the-build) or in the browser:

```toml
[params.snapper]
  enabled = true                            # explicitly toggle on/off
  default = "off"                           # "off" (default) or "on" for readers who have not chosen
  engine = "auto"                           # "auto" (default), "precomputed", "wasm", or "js", see below
  lang = "en"                               # language tag (the simple rules know de, fr, is, pl, and English)
  clauseBreaks = false                      # break at ; and : in addition to sentence endings (alias: clause_breaks)
  lowercaseStarts = false                   # allow breaks before lowercase starts (alias: lowercase_starts)
  maxWidth = 0                              # also start a line where one gets longer, only with Snapper (alias: max_width)
  extraAbbreviations = ["cf", "sec"]        # extra non-breaking abbreviations (list or comma-separated; aliases: extra_abbreviations, extraAbbr)
  # wasm = "/snapper-wasm/snapper_fmt.js"   # where the site has Snapper for the browser
  badge = true                              # show Snapper in the footer service badges bar
  url = "https://snapper.turtletech.us/"    # footer attribution & badge link
```

Disable Snapper on an individual page in frontmatter (pages using `{{< packages-catalog >}}` and search pages are excluded automatically):

```yaml
---
title: "Structured Reference"
snapper: false   # alias: sembr: false
---
```

### Snapper Shortcodes

- **`{{< sembr-toggle >}}`** — Inserts an inline toggle button synced with the footer control and `localStorage` (accepts named `label`, `title`, or positional `0=label`, `1=title`).
- **`{{< no-sembr >}}...{{< /no-sembr >}}`** — Exempts a Markdown block (`<div class="no-sembr">`) or inline phrase (`inline="true"` or positional `"inline"` -> `<span class="no-sembr">`) from sentence breaking:

```markdown
{{< sembr-toggle label="Try one sentence per line" >}}

{{< no-sembr >}}
Keep this epigraph or stanza wrapped exactly as written.
{{< /no-sembr >}}

Keep {{< no-sembr inline="true" >}}Fig. 1.2 stays intact{{< /no-sembr >}} inside prose.
```

### Where the Sentences Come From

A mark in front of a sentence starts its line. Marks can come with the page. For a paragraph without them, `engine` says who puts them in:

| `engine` | Paragraphs without marks |
| :--- | :--- |
| `"auto"` (default), `"wasm"` | Snapper, which the browser downloads from the address in `wasm`. The simple rules, if there is no such address or Snapper fails. |
| `"js"` | The simple rules. |
| `"precomputed"` | Nobody. They keep the lines of their source, if the author has written each sentence on a line of its own. |

### Preparing the Pages After the Build

When the browser puts the marks in, the text moves as they come. Let `scripts/prepare-snapper.ts` put them into the pages of the built site instead. Then every sentence has its line from the start, and no reader downloads Snapper:

```bash
node themes/hello-friend-ng-hz/scripts/prepare-snapper.ts public \
  --wasm static/snapper-wasm \
  --extra-abbr cf,sec
```

Run it **after** the commands that read the text of the pages, such as those for Pagefind or for e-books. It needs Node.js 22.18 or newer and `parse5` from the theme's `devDependencies`. It does not read your configuration, so give it the same options:

| Option | Default | Description |
| :--- | :--- | :--- |
| `[publicDir]` | `public` | The built site, whose pages are changed in place |
| `--wasm <dir>` | `<publicDir>/snapper-wasm` | Folder with `snapper_fmt.js` and `snapper_fmt_bg.wasm` |
| `--lang <code>` | English | Language of the text |
| `--[no-]clause-breaks` | off | Also start a line after `;` and `:` |
| `--[no-]lowercase-starts` | off | Let a sentence start with a small letter |
| `--max-width <n>` | `0` (no limit) | Also start a line where one would get longer than this |
| `--extra-abbr <list>` | — | Words that can have a period inside a sentence, separated by commas (repeatable) |
| `-h`, `--help` | — | Print the usage |

The command stops when the site has a version of Snapper that does not know one of these options.

The theme does not contain Snapper. This script gets the two files before Hugo runs:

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

## Reading Offline

A browser can keep the articles and the [books of your series](#reading-the-books-in-the-browser-layout-reader) that it has opened, so that they open again without a connection:

```toml
[params.offline]
  enable = true
  maxPages = 60 # how many articles and books a browser keeps, counted from the last one that was opened
```

Add a page that lists them, one for each language of your site. `content/offline.md` needs nothing but front matter:

```yaml
---
title: "Read offline"
layout: "offline"
---
```

The footer links to this page. Without a connection, it also takes the place of each page that the browser does not have, with a button to try again. Text below the front matter replaces the sentence above the list.

- **What a browser keeps:** The article, and the styles, scripts, fonts and pictures of your site that it has loaded. A picture further down is among them once the reader has scrolled to it. The search of your site and everything from other sites still need a connection.
- **Books:** A browser keeps the text of the whole book, which is a small part of its EPUB, and the pictures that the reader has seen. So the book opens at the page where the reader was, with its contents, its search, and what is marked in it. Its download and the citations of its chapters still need a connection.
- **With a connection:** Pages come from your site as before, so nobody reads an old version. The copy opens only when no answer begins within four seconds, or when the server reports a fault. Files with a checksum in their name never change, so the browser takes its own copy of them.
- **Your readers' privacy:** The list stays in the browser, and a button below it removes everything in it. Safari does that itself once a reader has used it for seven days without a visit to your site, and the page says so there.
- **Per-page opt-out:** Set `offline: false` in frontmatter. On the page of the reader, this is for all books. A page without text, or with another `layout` of its own, is not kept.
- **Turning it off:** Set `enable = false`, and leave the section in your settings. A browser keeps the service worker of a site even when its file is gone. So your site then gets another one, which removes the articles and books, and then itself.
- **On your server:** The service worker is `sw.js` in the folder of your `baseURL`. This address must not redirect, and no other service worker can be there. A `Content-Security-Policy` has to allow it in `worker-src`, or in `script-src` when it has no `worker-src`. No cache may keep it, or your readers get the next one late, and turning it off takes as long. So this file needs a rule of its own when your scripts have a longer `max-age`. On Cloudflare Pages, the rule goes into `static/_headers`, below the one for the scripts:

  ```
  /sw.js
    ! Cache-Control
    Cache-Control: public, max-age=0, must-revalidate
  ```

  [`check-site.ts`](#scriptscheck-sitets-built-site--feed-validator) reads `_headers`, and reports a policy or a rule that is in the way.
- **On your computer:** `hugo server` leaves the service worker out. To try it, open the built site through another server on `localhost`.

### Configurable Web App Manifest (`WebManifest`)

Add `"WebManifest"` to `[outputs].home` to generate `/site.webmanifest` from `hugo.toml` and emit `<link rel="manifest">` automatically in `layouts/partials/favicons.html` (replacing any hand-maintained `static/site.webmanifest`):

```toml
[outputs]
  home = ["HTML", "RSS", "JSON", "WebManifest"]

[params.manifest]
  name = "My Site"
  shortName = "MySite"
  display = "standalone"
  themeColor = "#252627"
  backgroundColor = "#292a2d"

  [[params.manifest.icons]]
    src = "/icon-192.png"
    sizes = "192x192"
    purpose = "any"

  [[params.manifest.icons]]
    src = "/icon-maskable-512.png"
    sizes = "512x512"
    purpose = "maskable"

  [[params.manifest.shortcuts]]
    name = "Books"
    url = "/read/"
```

When `icons` is omitted, the template auto-detects standard icon filenames in `static/` (`android-chrome-*.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-*.png`, `favicon.svg`). `scripts/check-site.ts` validates the generated manifest (`id`, `name`, `short_name`, `start_url`, `scope`, `display`, icon presence and declared dimensions, and shortcut targets).

### Strict-CSP Prefetching with Speculation Rules (`SpeculationRules`)

Add `"SpeculationRules"` to `[outputs].home` to emit `/speculation-rules.json` with conservative or moderate same-origin document `prefetch` rules that exclude search, reader, API, EPUB, PDF, feed, webR, and download URLs:

```toml
[outputs]
  home = ["HTML", "RSS", "JSON", "SpeculationRules"]

[params.speculationRules]
  eagerness = "moderate" # conservative | moderate | eager | immediate
  exclude = ["/private/*"]
  # excludeSelector = ".no-prefetch"
```

Deliver the rules through the `Speculation-Rules` HTTP response header so strict `Content-Security-Policy` headers (`script-src 'self'`) stay free of inline scripts:

```
/*
  Speculation-Rules: "/speculation-rules.json"

/speculation-rules.json
  Content-Type: application/speculationrules+json; charset=utf-8
  ! Speculation-Rules

/read
  ! Speculation-Rules

/read/*
  ! Speculation-Rules
```

`scripts/check-site.ts` validates `/speculation-rules.json` and verifies any `Speculation-Rules` header and its `Content-Type` in `_headers`.

---

## Footer Service Badges & OwlRSS

Whenever one or more built-in ecosystem integrations (`ookcite`, `meerkat`, `snapper`, `antics`, `babbler`, `owlrss`) are enabled, `layouts/partials/site-services.html` renders an accessible mascot badge bar in the footer using the bundled SVGs in `assets/img/services/` (subpath-safe and Hugo Modules compatible).

- On pages with an OokCite collection token, the OokCite badge deep-links straight to `/shared/<token>`.
- When `[params.meerkat] statsPage` is set, the Meerkat badge links to your local rollup page (language-aware).
- Hide individual badges with `badge = false` under any integration table, or toggle the whole bar globally with `[params.footer] serviceBadges = false`.

### OwlRSS (`[params.owlrss]`)

Opt into the **OwlRSS** feed-reader footer badge (`assets/img/services/owlrss.svg`, `"Feeds with OwlRSS"`) in either of two ways:

```toml
# Option 1: dedicated [params.owlrss] table
[params.owlrss]
  enabled = true
  url = "https://owlrss.example.com/" # the page that the links open
  badge = true                        # default: true
```

```toml
# Option 2: opt in via [params.services] items (renders even when disableTurtleTechAttribution = true,
# unless [params.owlrss] enabled = false or [params.footer] serviceBadges = false)
[params.services]
  items = ["owlrss"]
```

OwlRSS has no public page yet, so the theme does not know an address for it. Without `url` there is no badge, and the feeds page has no button "Open with OwlRSS".

You can also append custom service links via `[[params.services]]` (or map entries inside `[params.services] items`):

```toml
[[params.services]]
  name = "Status"
  label = "Service status"
  url = "https://status.example.com/"
  # icon = "img/services/custom.svg"  # optional SVG with id="mascot" in assets/ or static/
  # viewBox = "0 0 36 36"
```

---

## Full-Text Search (Built-in, Babbler Hosted & Lazy DocSearch)

### Built-In Zero-Dependency Search (`/search/`)

The theme includes a fast, zero-dependency client-side full-text search powered by `layouts/_default/index.json` and `assets/js/archive-search.ts`.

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
- Interactive section and taxonomy (`Tags`, `Categories`) filter checkboxes, plus **Sort by** (`Relevance`, `Newest first`, `Oldest first`)
- Highlighted `<mark>` match snippets, tag/category pills, and Pagefind in-page heading sub-results
- Progressive `"Show more results"` pagination for large result sets (`Showing X of Y results`)
- Quick-topic suggestion pills populated from `params.featuredTags` plus a one-click **Reset search and filters** recovery button on zero-result or empty-section states
- Keyboard navigation (`ArrowDown`/`ArrowUp` across result and sub-result links, `Escape` to clear)
- Live shareable `?q=...&section=...&sort=...` URL state synchronization (`history.replaceState`)
- Automatic Schema.org `WebSite.potentialAction` (`SearchAction`) in home JSON-LD
- Clean `<noscript>` fallback linking directly to tags, categories, and series

### Babbler Hosted Search (with Automatic Local Fallback)

Route `/search/` queries to a Babbler site search endpoint (`GET <host>/api/sites/<siteID>/search`) with automatic fallback to local `index.json` if the hosted search endpoint times out (6 s), returns an error, or reports an unavailable/unconfigured engine (30 s retry cooldown):

```toml
[params.search]
  enable = true
  backend = "babbler"
  searchableSections = ["posts", "snippets"]

  [params.search.babbler]
    host = "https://comments.turtletech.us" # inherits [params.comments.babbler].host when omitted
    siteID = "your-site-id"                 # required under [params.search.babbler]
    includeComments = true                  # adds a "Comments" filter checkbox on /search/
```

To publish a clean JSON document index for Babbler to ingest (`layouts/index.babblersearch.json`), add the optional `BabblerSearch` output format alongside `"JSON"` (keeping `"JSON"` ensures local fallback works seamlessly):

```toml
[outputs]
  home = ["HTML", "RSS", "JSON", "JSONFeed", "BabblerSearch"]
```

`layouts/index.babblersearch.json` emits a JSON array of `{ id, url, title, section, content, tags }` for `searchableSections` (or all configured content sections). `assets/js/lib/babbler.ts` validates returned links against the site origin and strips remote markup via `DOMParser` before rendering snippets.

### Optional Lazy-Loaded Algolia DocSearch (Self-Hosted)

To add a command-palette modal triggered by the header/footer Search buttons or `Ctrl+K` / `Cmd+K` / `/` without paying upfront CDN costs on every page load:

```toml
[params.search]
  enable = true
  backend = "docsearch"
  fallback = "pagefind" # optional: power /search/ with a static Pagefind index offline
  searchableSections = ["posts"]

[params.algolia]
  appID = "YOUR_APP_ID"
  apiKey = "YOUR_SEARCH_ONLY_API_KEY"
  indexName = "your_index_name"
  # Optional HTTPS CDN overrides (defaults to bundled first-party assets via Hugo Pipes):
  # docsearchCss = "https://..."
  # docsearchCssIntegrity = "sha384-..."
  # docsearchJs = "https://..."
  # docsearchJsIntegrity = "sha384-..."
```

The theme bundles `@docsearch/js@3.9.0` and `@docsearch/css@3.9.0` under `assets/third-party/docsearch/` and fingerprints them via Hugo Pipes with **SHA-384 Subresource Integrity (`integrity`)**. `assets/js/quick-search.ts` loads those first-party assets **only** when a reader clicks Search or presses `Ctrl+K` / `Cmd+K` / `/`, and lets the browser connect to `https://<appID>-dsn.algolia.net` while they load. A page that nobody searches from makes no connection to Algolia. When offline (`navigator.onLine === false`), if an asset fails to load, or if JavaScript is disabled, search routes cleanly to `/search/`.

DocSearch does not tell screen readers that its window has opened, or how much it has found. `assets/js/lib/docsearch-window.ts` adds both.

### Optional Pagefind Static Search (Primary or Hybrid Fallback)

For pre-indexed chunked static search as either the primary backend (`backend = "pagefind"`) or an offline archive fallback alongside DocSearch or Babbler (`fallback = "pagefind"`):

```toml
[params.search]
  enable = true
  backend = "pagefind" # or pair backend = "docsearch" with fallback = "pagefind"
  # pagefindBundle = "/pagefind/pagefind.js" # optional subpath override
```

When either `backend = "pagefind"` or `fallback = "pagefind"` is enabled, articles automatically emit `data-pagefind-body`, `data-pagefind-filter="section:<section>"`, `data-pagefind-meta`, and `data-pagefind-ignore` on non-body chrome (byline, TOC, PDF/code/series/citation, freshness, IndieWeb, syndication, backlinks, and related-posts panels). Build the pinned Pagefind index with `bash themes/hello-friend-ng-hz/scripts/build-pagefind.sh public --force-language en` after `hugo`. It leaves out the line numbers and language names of code and the links back from footnotes, for which Pagefind on its own needs `--exclude-selectors`. Results include up to 3 same-origin in-page heading sub-results per page and lazy batch pagination via `"Show more results"`. If the Pagefind bundle is absent or has not answered after 10 seconds, `/search/` falls back transparently to local `index.json`.

### Optional OpenSearch 1.1 Discovery (`/opensearch.xml`)

Add the `OpenSearch` output format to emit `/opensearch.xml` (`layouts/index.opensearch.xml`) and advertise `<link rel="search" type="application/opensearchdescription+xml">` in `<head>` so browsers can register the site's `/search/?q={searchTerms}` endpoint directly in the address bar:

```toml
[outputs]
  home = ["HTML", "RSS", "JSON", "JSONFeed", "OpenSearch"]
```

### Command Palette, Smart 404, Archive Filter & Keyboard Shortcuts

- **Native `<dialog>` Command Palette (`assets/js/command-palette.ts`):** Active whenever `[params.search] enable = true`, including alongside Algolia DocSearch. Opens via `Ctrl+Shift+P` / `Cmd+Shift+P`, `>` (when single-key shortcuts are enabled), or the footer **Commands** button (and also via the header/footer Search triggers, `Ctrl+K` / `Cmd+K`, and `/` when DocSearch is not mounted) to search posts with highlighted `<mark>` matches, jump straight to on-page article headings (prefix `#` for dedicated section-outline filtering, or match headings inline during normal queries), navigate rapidly (`ArrowUp`/`ArrowDown`, `PageUp`/`PageDown`, `Home`/`End`), hand queries off to `/search/?q=<query>` via the dynamic footer link or trailing **Search full archive** action, navigate sections, or trigger contextual page commands (theme toggle, Snapper toggle, link previews on or off, jump to table of contents, jump to source code, jump to discussion, next/previous series part, cite this page, copy page URL, print / save as PDF, keyboard shortcuts). When DocSearch is mounted, DocSearch keeps `Ctrl+K` / `Cmd+K` and `/` while the command palette answers `Ctrl+Shift+P` / `Cmd+Shift+P`, `>`, and the footer **Commands** trigger. Modifier clicks on the header Search link continue opening `/search/` natively, and clicking Search on `/search/` focuses the page query input directly.
- **Smart 404 Suggestions (`assets/js/smart-404.ts`):** On `404.html`, compares the words of the address with the addresses, titles, tags and categories of all pages in the site's own search index, and shows up to five pages that fit, next to a search form. With a [packed index](customization.md#packed-search-index) this reads only the list of pages, not their text.
- **Client-Side Archive Filter (`assets/js/archive-filter.ts`):** The archive of a section, tag, category or author shows how many entries each year has. When it has more than one entry and is not split into pages, it also gets a text filter, from which `ArrowDown` leads to the first result, and **With code** / **In a series** chips if there are such entries; they need the whole list. To keep an archive on one page, give it a large page size: `paginate: 1000` in the front matter of its index page, or, for a section without one, a cascade in the site configuration. `paginate` under `[params.section]` sets the page size of all these archives.

  ```toml
  [[cascade]]
    [cascade.params]
      paginate = 1000
    [cascade.target]
      path = "/posts"
  ```

- **Keyboard Shortcuts Dialog (`assets/js/keyboard-shortcuts.ts`):** Press `?` (or use the footer **Keyboard shortcuts** button) to inspect available keys (`Ctrl+K`/`/`, `t` theme, `s` Snapper, `l` link previews, `Ctrl+Enter` in code that readers can run, `?` help, `Esc` close). On the page of the [reader](#reading-the-books-in-the-browser-layout-reader), it lists the keys of a book as well. Includes a persisted WCAG 2.1.4 checkbox (`localStorage["hf-shortcuts"]`) to disable all single-character shortcuts while keeping `Ctrl+K` / `Cmd+K` and button triggers active. Opt out site-wide with `[params] keyboardShortcuts = false`.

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

If a series and a tag both have the name C++, the tab and link preview for the tag
say `Tags / C++`. The heading, the filter and the search results still say `C++`.
The preview takes its description from the tag page. Without one, it lists up to
three titles in the order they appear on the page.

### Featured Tags & Live Filtering

Pin frequently visited tags as quick-pick pills at the top of `/tags/`:

```toml
[params]
  featuredTags = ["fortran", "python", "nix", "hpc"]
```

`/tags/` also provides alphabetical A–Z jump links, popularity sorting (`A–Z` vs `Most entries`, synced to `?sort=count`), and instant client-side filtering (`assets/js/tag-filter.ts`) with `?q=` URL synchronization, `Escape` to clear, `ArrowDown` keyboard jump to the first visible tag, and a zero-match **Clear filter** state.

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
| `style` | No | — | Inline CSS string (with a `height` or `max-height` the picture keeps its shape, and with a `max-width` it stays inside the text column) |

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

- **Headings** (`layouts/_default/_markup/render-heading.html`): adds an accessible `#` permalink anchor beside every `h2` and `h3` (`aria-label="Permalink: ..."`), revealed on hover, keyboard focus, and touch screens. The two stand in a `<div class="heading-line heading-line--h2">`, which has the margins of the heading. A screen reader reads the heading without the name of the link, and the `#` is drawn by the styles, so it is no part of a copied text.
- **Tables** (`layouts/_default/_markup/render-table.html`): wraps Markdown tables in a `<div class="table-scroll">` with `scope="col"` headers, alignment classes, and `font-variant-numeric: tabular-nums`. While a table is wider than this box, the Tab key stops at the box and the arrow keys scroll it. A screen reader calls it by the caption of the table, or by its number on the page.
- **Images** (`layouts/_default/_markup/render-image.html` + `layouts/partials/responsive-image.html` + `layouts/shortcodes/figure.html`): resolves relative and mounted paths against page bundle resources and global `assets/`, generates responsive WebP `<picture><source type="image/webp" srcset="480w, 800w, 1200w, orig">` variants without upscaling (opt out via `[params.responsiveImages] enabled = false`), emits intrinsic `width` and `height` to prevent layout shift, also for a picture in `static/` and for one with a `width` in pixels and no `height` (an SVG without a size of its own and a picture with `width="100%"` fill the text column, and in a table they keep the size that they state; a picture of up to 48 pixels in width keeps its size in a table, where larger ones give way to the text), adds `loading="lazy"` and `decoding="async"` by default (and `loading="eager" decoding="sync" fetchpriority="high"` on cover hero images), and preserves `title`, query/fragment parts, and safe Markdown image attributes.
- **Alert blockquotes** (`layouts/_default/_markup/render-blockquote.html`): turns GitHub/Obsidian `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, and `[!CAUTION]` blockquotes into WCAG AA `<aside class="alert ...">` callouts with localized headings.

### Cover Images

Add a cover image to a post via frontmatter. The name is that of a file next to the post, or else of a file in `/img/`. A path that starts with `/` and a full address work too. The image is at the top of the page, so it loads with `loading="eager" decoding="sync" fetchpriority="high"`. `coverAlt` describes it:

```yaml
---
title: "Post with Cover"
cover: "my-cover.jpg"
coverAlt: "A red panda asleep on a keyboard"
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

For CommentBox and Remark42, `integrity` sets the checksum of the script. Leave it out for GraphComments, IntenseDebate and Remarkbox: their servers do not let other sites read their scripts, so a browser cannot check them, and it refuses to run them when there is a checksum.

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

### Babbler (`[params.comments.babbler]` / `[params.babbler]` / `[params.ttechComments]`)

Resolved by `layouts/partials/babbler-config.html` in precedence order `[params.comments.babbler]` -> `[params.ttechComments]` -> `[params.babbler]`. Automatically syncs live light/dark toggles and iframe height via origin-checked `postMessage` (`ttech-comments-theme`, `ttech-comments-theme-request`, `ttech-comments-resize`):

```toml
[params.comments.babbler] # aliases: [params.ttechComments], [params.babbler]
  enabled = true
  host = "https://comments.turtletech.us" # https:// origin; deploy on a dedicated origin to preserve iframe sandbox isolation
  siteID = "your-site-id"                 # required (alias: site_id)
  theme = "auto"                          # "auto" (default), "light", or "dark"
  locale = "en"                           # defaults to site.Language.Lang or "en"
  mode = "widget"                         # "widget" (default, widget.js + <noscript> link) or "iframe" (lazy embed.html)
  loading = "eager"                       # "eager" (default) or "lazy": widget.js waits until a reader has almost reached the comments
  rss = false                             # emit site + per-page comment RSS <link rel="alternate"> tags and export link
  exports = false                         # render HTML / PDF / JSON discussion export links under comments
  counts = false                          # hydrate {{ partial "babbler-count.html" . }} placeholders via babbler-count.ts
  selectionQuotes = false                 # add Comment button to article selection toolbar and margin markers for W3C TextQuoteSelector comments
  version = "4"                           # cache-bust ?v= query param (default: "4")
  # font = "Geomanist, sans-serif"        # optional typography override
  # size = "15px"                         # optional base font-size override
  # canvas = "rgb(41, 42, 45)"            # optional rgb(...) or rgba(...) background canvas override
  # pageURL = "https://example.com/post/" # optional http(s):// canonical page URL override (alias: page_url)
  # widgetIntegrity = "sha384-..."        # optional SRI hash for widget.js (alias: widget_integrity)
  badge = true                            # show Babbler in the footer service badges bar
  url = "https://babbler.turtletech.us/"  # optional https:// footer badge link
```

- **Comments that come late (`loading = "lazy"`):** The script of the widget waits in a `<template>` until the comments are no further than two screens below the view. A long article loads about 110 KB less then and answers sooner. Keep `"eager"` if readers can write notes on passages of an article, because the widget has to be there from the start for that.
- **RSS discovery (`rss = true`):** Emits `<link rel="alternate" type="application/rss+xml">` in `<head>` for the site-wide comment feed (`/api/sites/<siteID>/rss`) and, on single pages, an additional per-page comment feed (`?url=<Permalink>`), plus an `RSS` link in `.babbler-exports`.
- **Exports (`exports = true`):** Adds a `<nav class="babbler-exports">` bar linking to `/api/comments/export.{html,pdf,json}` for the current page.
- **Live comment counts (`counts = true`):** Loads deferred SRI-fingerprinted `assets/js/babbler-count.ts` to populate `<span class="babbler-count" data-babbler-count>` elements emitted by `{{ partial "babbler-count.html" . }}` in custom list cards or post headers (elements stay `hidden` when the count is `0` or unreachable).
- **Selection-anchored comment quotes (`selectionQuotes = true`):** Loads deferred SRI-fingerprinted `assets/js/babbler-anchors.ts` on single pages to add a **Comment** action to the article text-selection toolbar (sending a W3C `TextQuoteSelector` via origin-checked `postMessage` and hydrating `loading = "lazy"` comments on demand), display accessible margin comment markers beside quoted passages, and jump smoothly between comments and article passages.
- For hosted site search backed by Babbler, see [Babbler Hosted Search](#babbler-hosted-search-with-automatic-local-fallback).

### GraphComments

```toml
[params.graphcomments]
  accountID = "your-graphcomment-id"
```

### CommentBox

`layouts/partials/commentbox.html` loads `commentBox.min.js` on pages with comments:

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

Cookieless analytics rendered by `layouts/partials/antics.html`, with optional error capture, outbound-link tracking, global opt-out, live visitor badges, and signed dashboard widgets:

```toml
[params.antics]
  enabled = true
  host = "https://antics-api.turtletech.us"        # API origin (https:// or site-relative /)
  script = "/antics.js?v=2026-04-19-attention"     # default script path (overridden when hash is set)
  errors = false                                   # emit data-errors="true" (alias: trackErrors; overrides errors if both set)
  outboundLinks = false                            # default false; loads assets/js/antics-outbound.ts (respects GPC & __anticsOptOut)
  readerChapters = false                           # count a chapter by the path of its post
  optOutGlobal = false                             # default false; true sets __anticsOptOut and leaves the tracker out, so nothing is requested from host
  # token = "your_site_token"                      # optional [A-Za-z0-9_-]{1,128} -> data-token
  # api = "https://antics-api.example.com/ingest"  # optional https:// ingest endpoint override -> data-api
  # hash = "0123456789abcdef"                      # optional hex hash (8-64 chars) -> loads /antics/h/<hash>
  # integrity = "sha384-..."                       # optional SRI hash (fails build if malformed)
  # siteId = "my-site"                             # default siteId for antics-badge
  # signedToken = "<token>.<mac>"                  # default signed token for antics-widget (alias: widgetToken)
  # shareUrl = "https://antics-api.turtletech.us/d/<token>.<mac>"        # default public dashboard link
  # shareWidgetUrl = "https://antics-api.turtletech.us/d/<token>.<mac>/widget" # default widget iframe URL
  badge = true                                     # show Antics in the footer service badges bar
  url = "https://antics.turtletech.us/"            # footer attribution & badge link
  visitorSwitch = true                             # small footer button with which a visitor turns the count off
```

The footer has a small button that says **analytics: on**. A press turns the count off for that visitor on the whole site, and a second press turns it on again. The tracker writes the text of the button, so it stays hidden while the tracker is missing or older than Antics v0.4.12. After a visitor has turned the count off, the browser keeps the word `off` under `antics` in its local storage. A browser that sends Global Privacy Control or `DNT: 1` is never counted, and the button says so.

With `readerChapters = true`, the browser reports a chapter when the book opens it. For the article at `/posts/a/`, the event names in the Antics export have these meanings.

| Event | Meaning |
| --- | --- |
| `Book /posts/a/` | The chapter opened from the shelf, a direct link or another chapter. |
| `Switch /posts/a/` | The visitor came from that article. Its page view already counts the visit. |
| `Return /posts/a/` | The visit to the article continued from its chapter, including a return to the cached article after opening the reader. |

For views across formats, take the page views of the post, add **Book** and subtract **Return**. Leave out the shelf and **Switch**. The counts describe views. They cannot identify distinct readers. The browser needs a same-site referrer to recognise a direct change of format. A missing referrer can make the count too high.

The event property `post` is a path from the published series. A page turn within a chapter, a change of font and an annotation send no chapter event. The label contains no search, fragment or position in the text.

#### `antics-badge` (Trailing 24-Hour SVG Visitor Badge)

Embed a zero-JS live 24h visitor badge (`<host>/api/badge/<siteId>.svg`) with `{{< antics-badge >}}` or `{{ partial "antics-badge.html" (dict ...) }}`:

```markdown
{{< antics-badge >}}
{{< antics-badge siteId="my-site" shareUrl="https://antics-api.turtletech.us/d/token.mac" alt="Visitors (24h)" >}}
```

Positional arguments: `0=siteId`, `1=shareUrl`, `2=alt`. Parameters: `siteId` (aliases `siteid`, `site`; defaults to `[params.antics].siteId`), `host`, `shareUrl` (defaults to `[params.antics].shareUrl`; wraps the `<img>` in an `<a>` when set), and `alt` (default `"Live visitors (24h)"`).

#### `antics-widget` (Shared Dashboard Widget Iframe)

Embed a zero-JS, lazy-loaded sandboxed iframe (`sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer"`) with `{{< antics-widget >}}` or `{{ partial "antics-widget.html" (dict ...) }}`:

```markdown
{{< antics-widget mode="chart" period="30d" theme="dark" >}}
{{< antics-widget signedToken="token.mac" mode="counter" period="7d" tag="posts" showLink="true" >}}
```

Positional arguments: `0=shareWidgetUrl` (if starting with `https://`) or `signedToken`, `1=mode`, `2=title`.

| Parameter | Default | Description |
| :--- | :--- | :--- |
| `signedToken` | `[params.antics].signedToken` / `widgetToken` | `<token>.<mac>` identifier (aliases `signedtoken`, `token`) pointing to `<host>/d/<signedToken>/widget` |
| `shareWidgetUrl` | `[params.antics].shareWidgetUrl` | Full `https://` widget iframe URL override (alias `src`) |
| `host` | `[params.antics].host` | API origin (`https://`) used when building from `signedToken` |
| `mode` | `"chart"` | `"chart"` (`height="220"`), `"counter"` (`height="140"`), or `"today"` (`height="120"`) |
| `period` | — | Optional query period: `"today"`, `"7d"`, `"30d"`, or `"12mo"` |
| `theme` | — | Optional explicit widget theme: `"light"` or `"dark"` |
| `tag` | — | Optional filter tag appended as `?tag=...` |
| `title` | `"Antics visitors widget"` | Accessible iframe `title` |
| `dashboardUrl` | `[params.antics].shareUrl` or derived `<host>/d/<signedToken>` | Target for the caption dashboard link (alias `shareUrl`) |
| `linkLabel` | `"Open full analytics dashboard"` | Caption link text |
| `showLink` | `true` | Set `"false"` to hide the dashboard caption link |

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

> Enabling Umami, Plausible, Antics, Meerkat, Snapper, OokCite, Babbler, or OwlRSS adds a subtle footer credit; set `disableTurtleTechAttribution = true` under `[params]` if you self-host elsewhere and want to omit the provider credit and built-in service badges (custom `[[params.services]]` entries and explicit `[params.services] items = ["owlrss"]` remain visible unless `[params.footer] serviceBadges = false`).

---

## Sharing Buttons

Enable accessible, zero-tracker share links at the bottom of single pages (`layouts/partials/sharing-icons.html`):

```toml
[params.sharing]
  enabled = true
  networks = ["bluesky", "mastodon", "linkedin", "reddit", "email", "copy"] # default list
  via = "yourhandle" # optional handle (leading "@" stripped; used in Bluesky/WhatsApp text and X ?via=)
  label = "Share"    # group aria-label and visible heading (default: "Share")
```

- **Supported `networks` values:** `bluesky`, `mastodon`, `linkedin`, `reddit`, `hackernews` (alias `hn`), `twitter` (alias `x`), `facebook`, `whatsapp`, `email`, `markdown` (a link to the [copy in Markdown](#a-copy-of-each-page-in-markdown-markdowncopy), on pages that have one), and `copy` (handled by `assets/js/main.ts` with polite `aria-live` status feedback).
- **Mastodon:** The link opens [Mastodon's share page](https://share.joinmastodon.org/), where readers choose their server. The title and the address stand behind `#`, so only the browser gets to see them.
- **Legacy toggle:** Setting `sharingIcons = true` under `[params]` enables the default network list when `[params.sharing]` is unset.
- **Per-page overrides:** Disable with `sharing: false` (or `sharingIcons: false`), or override any key via a frontmatter map:

```yaml
---
title: "Release Announcement"
sharing:
  enabled: true
  networks: ["bluesky", "hackernews", "copy"]
  label: "Share this release"
---
```

---

## IndieWeb, Feeds, Discovery & Structured Data

### Microformats2, Micro-Post Kinds & Syndication Links

Posts (`layouts/posts/single.html` and `article-byline.html`) emit semantic microformats2 markup out of the box: `h-entry`, `p-name`, `u-url`, `e-content`, `p-author h-card`, `dt-published`, and `dt-updated`.

- **Micro-post context (`layouts/partials/indieweb-context.html`):** Add `in-reply-to`, `bookmark-of`, `like-of`, or `repost-of` in frontmatter (a URL string, `{ url, title }` map, or list) to render validated `u-in-reply-to` / `u-bookmark-of` / `u-like-of` / `u-repost-of` links.
- **Syndication links (`layouts/partials/syndication.html`):** Add `syndication` URLs in frontmatter to render `rel="syndication"` / `u-syndication` pills with automatic service labels (Hacker News, Lobsters, Bluesky, Mastodon, GitHub, Reddit, X).

### The Card of the Home Page (`[params.hCard]`)

Services that make an account out of a site, or show who has sent a webmention, look for an [h-card](https://microformats.org/wiki/h-card) on its home page. The theme writes one that readers do not see. It has the title of the site, the first picture in `images`, and the `description`. For other words or another picture, say so in `hugo.toml`:

```toml
[params.hCard]
  name = "Jane Doe: Notes on Ice"
  photo = "/images/jane.jpg"
  note = "New articles about ice, from Reykjavik."
```

### Webmentions

Configure discovery endpoints and static display in `hugo.toml`:

```toml
[params.webmention]
  enabled = true
  # domain = "example.com" # optional; defaults to site.BaseURL hostname
  webmention = "https://webmention.io/example.com/webmention"
  pingback = "https://webmention.io/example.com/xmlrpc"
  form = true              # render the Webmention submission form (default: true)
  perPage = 5              # replies/mentions per page before pagination (default: 5)
  # sections = ["posts", "snippets"] # defaults to configured content sections
```

What this enables:

- Validated `https://` `<link rel="webmention">` and `<link rel="pingback">` discovery tags in `<head>` (setting only `domain` or `enabled = true` auto-derives the `webmention.io` endpoints)
- A Webmention submission form on single pages in configured content sections (disable per page with `webmentions: false` in frontmatter, or globally with `form = false`)
- Hugo Modules and subpath-safe static rendering via `site.Data.webmentions` (`data/webmentions/<slug>.json`, where `<slug>` is the site-relative path with trailing `/` removed and `/` replaced by `--`, or `index` for the homepage; single-file `data/webmentions.json` is also supported)
- Automatic filtering of `wm-private` entries, strict `http(s)://` URL validation, reaction counts and avatar grid for `like-of`, `repost-of`, `bookmark-of`, and `rsvp` with accessible fallback initials, and deterministically sorted conversation (`in-reply-to`, `mention-of`) with client-side pagination (`assets/js/webmention-pagination.ts`, loaded only on pages exceeding `perPage`)
- Replies in full, and mentions with the title of their page and the first 280 characters of their text, because a mention can come with a whole article

Fetch and incrementally merge webmentions from `webmention.io` at build time with the bundled zero-dependency script (`scripts/fetch-webmentions.ts`), which needs Node.js 22.18 or newer:

```bash
WEBMENTIONS_DOMAIN=example.com WEBMENTIONS_TOKEN="$WEBMENTIONS_TOKEN" \
  node themes/hello-friend-ng-hz/scripts/fetch-webmentions.ts --out data/webmentions
```

The script asks for the last 30 days, or for the time that `--since-days` or `--since <iso>` gives, and adds what it gets to the files in `data/webmentions`. A build that starts from a fresh checkout has only the files that are in git. Commit them, or pass `--all` in each build. Otherwise a webmention leaves its page after 30 days. Pass `--base-path /blog` for subpath deployments, and `--strict` to fail if credentials are unset. Run `node scripts/fetch-webmentions.ts --help` for all options.

Send outgoing webmentions from built HTML articles with the zero-dependency, SSRF-hardened sender (`scripts/send-webmentions.ts`), which needs Node.js 22.18 or newer. It connects only to the public addresses it has just validated, and limits requests per host and per run. Every delivery goes into its log at once, and so does every failure and every target without an endpoint. Keep this file (`.sent_webmentions.log`, or the one you name with `--log`) between runs. Then no webmention is sent twice, and targets without an endpoint are left alone for 30 days. A webmention that failed is tried again after a day, and then after 2, 4, 8, 16 and always 30 days. The line with [the ways to follow the site](#other-ways-to-follow-a-site-paramsfollow) gets no webmentions, since it leads to accounts of your own. The output names each one that failed, and says why:

```bash
node themes/hello-friend-ng-hz/scripts/send-webmentions.ts \
  --public-dir public --site-url https://example.com --dry-run
```

### Blogroll, OPML 2.0 Export & `/feeds/` Hub

- **Blogroll + OPML (`layouts/_default/blogroll.html`, `layouts/partials/blogroll-opml.opml`):** Populate `data/blogroll.toml` with grouped or flat feeds, add `content/blogroll.md` with `layout: "blogroll"`, and add `"OPML"` to `outputs.home` to publish a deterministic `/blogroll.opml` export alongside the HTML directory.
- **Feeds Directory (`layouts/_default/feeds.html`):** Create `content/feeds.md` with `layout: "feeds"` to publish a single discovery hub listing site-wide, section, series, featured/top tag, category, Babbler comment, and OPML feeds, and [the other ways to follow the site](#other-ways-to-follow-a-site-paramsfollow).

### JSON Feed 1.1 & Configurable RSS (`[params.rss]`)

The theme's own `hugo.toml` defines the `JSONFeed`, `OPML`, `OpenSearch`, `LLMsTxt`, `BabblerSearch`, and `TOML` output formats. A site only lists the ones it wants under `[outputs]`; a definition of the same name in the site configuration replaces the theme's.

Two things to know when a site has text or JSON templates of its own:

- A template for a format the site defines itself needs the format in its name: `layouts/index.humans.txt` for a format `Humans`, not `layouts/index.txt`. Hugo would otherwise pick the theme's `index.llmstxt.txt` or `home.jsonfeed.json`.
- `LLMsTxt` is the second format that writes `.txt` files, so Hugo parses a partial such as `example.txt` as HTML and prints the result as it is. Write `{{ partial "example.txt" . | string }}` to have it escaped.

Enable JSON Feed 1.1 (`layouts/home.jsonfeed.json`) alongside RSS (`layouts/_default/rss.xml`) in `hugo.toml`:

```toml
[outputs]
  home = ["HTML", "RSS", "JSON", "JSONFeed"]
  term = ["HTML", "RSS", "JSONFeed"]

[params.rss]
  sort = "publishDate" # "publishDate" (default), "date", or "lastmod"
  # fullText = false     # only a summary of every entry
  # fullTextItems = 20   # full text for the latest 20 entries of each feed, a summary for the others
  # quotedLead = true    # send a quotation at the top of an article as a normal paragraph in feeds
```

A single feed can have settings of its own. They stand in `rss` in the front matter of its page, such as `content/categories/research/_index.md`:

```yaml
rss:
  fullTextItems: 0 # full text for every entry
```

A JSON feed has the full text of each entry, so it ends after the latest 20, or after as many as the site has for its RSS feeds (`services.rss.limit`). Without such a limit, a `fullTextItems` of 0 gives it every entry.

Set `quotedLead = true` if your articles start with a quotation (`> ...`) holding your own opening line. Services such as [Rogue Scholar](https://rogue-scholar.org/) leave quotations out when reading feeds. With `quotedLead` on, RSS and JSON feeds send a quotation at the top as a normal paragraph, while your site's pages and other outputs stay as they are. Quotations further down, and one at the top with another inside, stay quotations. An article that starts with the words of somebody else can opt out in its front matter:

```yaml
rss:
  quotedLead: false
```

An opening line alone says little about an article. When `quotedLead` is on and an article has no `description`, a JSON feed `summary` of fewer than 100 characters goes on with the text after the first heading, up to 450 characters. A `summary` written in the front matter stays as it is.

- A person who opens an RSS or Atom feed in a browser gets a page with a link to each entry. `layouts/partials/feed-page.html` adds a stylesheet and a small script to the feed for this, both from your own site. Feed readers pass over them. Without the script, the browser shows the titles and addresses of the entries. None of this needs XSLT, which Chrome [no longer has](https://developer.chrome.com/docs/web-platform/deprecating-xslt). Send feeds as `application/xml`, as servers do with an `.xml` file unless a rule says something else. Feed readers take this type too. With `application/atom+xml` or `application/rss+xml`, Firefox downloads a feed, and Chrome shows its source.
- `layouts/_default/rss.xml` emits full-text `<content:encoded>` alongside `<description>` (for the latest entries only if `fullTextItems` says how many, so that a site with hundreds of long posts can keep all of them in a small feed), filters the home feed to configured content sections (`content-sections.html`), sorts items by `publishDate`, `date`, or `lastmod` (also accepting `byDate` / `byLastmod`), and emits multi-author `<dc:creator>` elements.
- A feed describes itself with the text of its page, up to the first heading, and the home feed with the `description` of the site.
- An entry of an RSS feed has the [description](#author-identity-json-ld-graph--reference-managers) of its article as `<description>`, if the front matter has one. Otherwise it has the start of the article, with its links.
- The text in RSS and JSON feeds has no line numbers and no elements for the colors of code, which mean nothing without the theme's styles. With `noClasses = true` the colors are part of the text, and stay.
- `layouts/home.jsonfeed.json` publishes a complete JSON Feed 1.1 home feed with `description`, site `authors`, auto-detected `icon`/`favicon`, `rssLimit` support, plainified item titles, `summary`, and per-item `image` metadata.
- `layouts/_default/list.jsonfeed.json` enables per-tag and per-series JSON Feed 1.1 alongside RSS whenever `term = ["HTML", "RSS", "JSONFeed"]` is configured, with discoverable RSS/JSON pills next to taxonomy headings (`layouts/partials/feed-links.html`).
- An item of a JSON feed names the ORCID iD of the site's author as `url` of this author, if [`[params.author]`](#author-identity-json-ld-graph--reference-managers) has one. Archives such as Rogue Scholar know the author by it.
- `head.html` automatically links both `application/rss+xml` and `application/feed+json` (page-level and site-wide), and emits `og:image:width`/`height` for local images.

### New Articles at Once (`webSubHub`)

A feed reader looks at a feed every few hours. With [WebSub](https://www.w3.org/TR/websub/), a hub tells it about a new article within minutes. `https://pubsubhubbub.appspot.com/` is a hub that is free and needs no account. Name it in `hugo.toml`, and all RSS and JSON feeds of the site lead to it:

```toml
[params]
  webSubHub = "https://pubsubhubbub.appspot.com/"
```

The hub has to hear of the feeds that have changed. Tell it after each deployment, with Node.js 22.18 or newer:

```bash
node themes/hello-friend-ng-hz/scripts/notify-hub.ts --public-dir public
```

The script compares the feeds in the output directory with those of its last run, and sends the addresses of the others to the hub. Keep its log, `.notified_feeds.json`, between the runs. Without the log, the hub hears of every feed again, which does no harm. With `--dry-run`, the script only lists the feeds.

Do not name a hub that you do not tell. A reader that relies on a hub looks at the feed itself only about once a day. The hub reads a feed as soon as it hears of it, so your server and the caches in front of it have to give it the new one.

Some readers look for the hub in the headers of a feed, before they look into it. If your host reads a `_headers` file, as Cloudflare Pages and Netlify do, put these into `static/_headers`:

```text
/index.xml
  Link: <https://example.com/index.xml>; rel="self"
  Link: <https://pubsubhubbub.appspot.com/>; rel="hub"
/feed.json
  Link: <https://example.com/feed.json>; rel="self"
  Link: <https://pubsubhubbub.appspot.com/>; rel="hub"
```

### Other Ways to Follow a Site (`[[params.follow]]`)

Many people do not use a feed reader. Name the other ways to follow your site in `hugo.toml`:

```toml
[[params.follow]]
  name = "Mail"
  url = "https://feedmail.org/subscriptions/new?url={feed}"
  note = "[FeedMail](https://feedmail.org/) sends you each new article. This site does not get your address."

[[params.follow]]
  name = "Mastodon"
  url = "https://mastodon.example/@jane"
  address = "@jane@mastodon.example"
```

A line below each article leads to them, beside the feeds. The feeds page (`layout: "feeds"`) lists them with their addresses and notes.

- `{feed}` in a `url` stands for the address of the RSS feed of the home page.
- `address` is what the feeds page shows as the link. By default it is the host of the `url`.
- `note` is a sentence for the feeds page. It can have links and other Markdown.
- `me` is the address by which a network knows the account. The home page names it with `rel="me"`, and then Mastodon shows that the account and the site belong together. The accounts in `[[params.social]]` and `[params.author]` [have this already](#author-identity-json-ld-graph--reference-managers).
- The link to the feeds leads to the feeds page, or to the RSS feed when the site has no such page.

[FeedMail](https://feedmail.org/feed-owner-faq) turns any feed into mails. It needs no account of yours, and you have no list of addresses to look after.

[Bridgy Fed](https://fed.brid.gy/docs#web-get-started) makes an account on Mastodon and one on Bluesky out of a site, and they post each new article. They have the name, the picture and the text of [the card of the home page](#the-card-of-the-home-page-paramshcard). After you have registered the site there, name the two:

```toml
[[params.follow]]
  name = "This site on Mastodon"
  url = "https://fed.brid.gy/web/example.com"
  address = "@example.com@web.brid.gy"
  me = "https://web.brid.gy/r/https://example.com/"

[[params.follow]]
  name = "This site on Bluesky"
  url = "https://bsky.app/profile/example.com.web.brid.gy"
  address = "@example.com.web.brid.gy"
```

### `robots.txt` (`[params.robots]`)

With `enableRobotsTXT = true` in `hugo.toml`, `layouts/robots.txt` generates `robots.txt` with an automatic `Sitemap:` entry and optional crawl/content-signal rules:

```toml
enableRobotsTXT = true

[params.robots]
  contentSignal = "search=yes, ai-input=no, ai-train=no" # optional Content-Signal directive
  disallow = ["/drafts/", "/private/"]                   # omitted -> emits "Allow: /"
  allow = ["/posts/"]                                    # optional extra Allow: paths
  extraRules = [
    "User-agent: ExampleBot\nDisallow: /",
  ]
```

### `llms.txt` Discovery Index (`LLMsTxt` & `[params.llms]`)

Publish a plain-text `/llms.txt` summary (`layouts/index.llmstxt.txt`) listing site navigation, content sections, recent articles, and feeds by adding the optional `LLMsTxt` output format:

```toml
[outputs]
  home = ["HTML", "RSS", "JSON", "JSONFeed", "LLMsTxt"]

[params.llms]
  description = "Technical essays, benchmarks, and notes." # falls back to params.description / summary / homeSubtitle
  limit = 20                                               # max recent articles listed (default: 20)
  notes = "Please link to the article that you quote."     # optional trailing block
```

### A Copy of Each Page in Markdown (`markdownCopy`)

Readers can keep the text of a page in their notes, quote it with its formulas, or give it to a program. Let each page lead to a copy of itself in Markdown:

```toml
[params]
  markdownCopy = true
```

Hugo writes only the links. This command writes the copies into the built site:

```bash
node themes/hello-friend-ng-hz/scripts/write-markdown.ts public
```

The copy of `/posts/ice/` is `/posts/ice/index.md`. It starts with the title, the authors, the dates, the tags, the address of the page, its DOI, and its license in YAML. The text below is in GitHub's kind of Markdown, with footnotes, tables, alerts, and formulas. The command reads the finished page and not your source, so the copy has the text of your shortcodes too. All of its links are complete addresses.

- **On the page:** Programs find the copy through `<link rel="alternate" type="text/markdown">`. For your readers, add `"markdown"` to the `networks` of the [sharing buttons](#sharing-buttons).
- **In `llms.txt`:** Recent articles lead to their copies, and `/llms-full.txt` has the text of all of them, the newest first. If your site has several languages, each gets a file of its own.
- **Per-page opt-out:** Set `markdownCopy: false` in frontmatter. A page without text, or with a `layout` of its own, has no copy.
- **Order:** Run it before [`check-site.ts`](#scriptscheck-sitets-built-site--feed-validator), which looks for every copy, and before [`prepare-snapper.ts`](#preparing-the-pages-after-the-build) and [`draw-formulas.ts`](#formulas-from-the-build), which change the pages. It needs Node.js 22.18 or newer and `parse5`, which can be in the `node_modules` of your site.
- **GitHub Pages:** If your site is published from a branch, it needs an empty file `static/.nojekyll`. Without it, Jekyll makes pages of the copies.
- **Search engines:** On Cloudflare Pages, this rule in `static/_headers` tells them that the page is the original:

```text
/*/index.md
  Link: <https://example.com/:splat/>; rel="canonical"
```

### Author Identity, JSON-LD `@graph` & Reference Managers

Configure `[params.author]` in `hugo.toml` to emit linked `schema.org` JSON-LD `@graph` blocks and IndieWeb `<link rel="me">` tags from `layouts/partials/head.html`:

```toml
[params.author]
  name = "Jane Doe"
  byline = "J. Doe"                       # distinct name is emitted as Person.alternateName
  page = "/about/"                        # fallback profile URL when researchUrl/url are unset
  id = "#author"                          # "@id" anchor or https:// IRI (default: "<homeURL>#author")
  orcid = "0000-0002-1825-0097"           # bare ORCID or https://orcid.org/... (also auto-detected from [[params.social]] name = "orcid")
  researchUrl = "https://example.edu/~jd" # primary Person.url (falls back to url -> page -> home)
  sameAs = [
    "https://github.com/your-handle",
    "https://scholar.google.com/citations?user=XXXX",
  ]
```

The organizations that you belong to, or have belonged to, go into `[[params.author.affiliations]]`. [ror.org](https://ror.org/) finds their IDs. The `Person` of an article has those of the day it came out, and the `Person` of the home page those of today:

```toml
[[params.author.affiliations]]
  name = "University of Iceland"
  ror = "https://ror.org/01db6h964"  # or none
  from = "2019-10"                   # a year, a month or a day, which counts in full
  to = "2025-12"                     # none for where you still are
```

- Homepage emits `@graph` combining `schema.org/WebSite` (`publisher` linked by `@id`) and `schema.org/Person` (`identifier`, `sameAs`, `alternateName`).
- Single pages in configured content sections (`posts`, `snippets`, etc.) emit `@graph` combining `schema.org/BlogPosting` (upgraded to `["BlogPosting", "ScholarlyArticle"]` with `citation` entries whenever the article has a DOI or cited DOIs, linking matching authors to the `Person` entity) and `schema.org/Person`, plus Highwire Press scholarly tags (`citation_abstract`, `citation_doi`, `citation_author`, `prism.genre`) and an OpenURL 1.0 COinS (`Z3988`) span inside `cite-this-page.html` for Zotero and reference managers.
- Selecting prose inside an article opens a lightweight Popover API selection toolbar (`assets/js/lib/selection-quote.ts`) with one-click **Copy link to text** (WICG `#:~:text=` Text Fragment permalink) and **Copy quote** (formatted Markdown blockquote with author, year, title, and DOI/canonical URL attribution).
- Display formulas (`mjx-container[display="true"]`, `.katex-display`) inside articles get an accessible **Copy TeX** button (`assets/js/lib/formula-copy.ts`) whether rendered at build time or in the browser.
- `[[params.social]]` entries with `rel` containing `me`, `[params.author].sameAs`, and `orcid` automatically populate `<link rel="me">` in `<head>`.
- The description of a page is `description` in its front matter. Without one, it is the first text that stands before a heading, a note, code, a table or a figure. It has no footnote numbers, and entries of a list get a full stop between them. `llms.txt`, the JSON feed and the cards of links use the same text, each up to a length of its own.
- OpenGraph (skipped only when `params.isTheme = true`), Twitter Cards (`summary_large_image` when a page image or cover is present), and Schema microdata are included automatically.
- For scoping custom site assets to specific page types (`home`, `single`, `list`, `all`), see [Custom Stylesheets & Scripts](customization.md#custom-stylesheets--scripts-customcss--customjs) in the Customization Guide.

### Share Cards (`[params.ogCard]`)

Beside a link, chats and social networks show the picture that the page names: the first one of `images` in its front matter, or its `cover`. For every other page, lists included, the theme can make one, of 1200 by 630 pixels, with the title, the date, the authors and the site:

```toml
[params.ogCard]
  enable = true
  # baseimage = "img/og-base.png"  # the picture below the text, in assets/
  # color = "#ffffff"              # title and authors
  # mutedcolor = "#91cdff"         # date and site
  # font = "fonts/my-font.ttf"     # one TrueType or OpenType font for all of the text, in assets/
```

- A site puts its colors and its logo on a base picture of its own, `assets/img/og-base.png`, which takes the place of the one in the theme. The text fills the space between 80 pixels from the left edge and 80 pixels from the right one. In the lowest quarter it is short, so a logo fits in the corner on the right.
- The card of a tag, a category or a series says so in place of the date. It names the site, not an author.
- If the author and the site have the same name, the card shows the address of the site in place of its title.
- The font of the cards is [Literata](https://github.com/googlefonts/literata) (`assets/fonts/literata/`, SIL Open Font License 1.1), which has Latin, Greek and Cyrillic letters. Text in other scripts needs a `font`.
- Hugo cannot set scripts whose letters join or change their order, such as Arabic, Hebrew, Hindi and Thai. Pages with such text keep the picture of the site (`params.images`).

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

## Site & Source QA Scripts

Two validation scripts ship under `scripts/` for local checks and CI pipelines. Neither needs a live preview server.

### `scripts/check-site.ts` (Built Site & Feed Validator)

Audits a built `public/` directory directly from `sitemap.xml`. Every page needs one `main` and one `h1` with text, unique IDs, `alt` text for images, names for checkboxes and dialogs, and whole TeX displays in its paragraphs. Inline scripts, inline event handlers, and `!important` are errors. Only the styles that MathJax writes for [formulas from the build](#formulas-from-the-build) can have `!important`. The script also checks internal links and `#anchor` targets, the files that the pages load from your site (with every version of an image in a `srcset`), their copies in Markdown, the web manifest, the order of multi-part series, `post_code` archive-to-article link parity, `/index.json`, `/feed.json`, and the RSS and OPML feeds.

A browser leaves out what the content security policy of your site does not allow, and the page shows no error. If the built site has a `_headers` file, as on Cloudflare Pages and Netlify, the script reads the `Content-Security-Policy` below its `/*` line, and names every script, worker, style, image, frame, and form that this policy would block. It also says when the rules let a cache keep the service worker for [reading offline](#reading-offline).

This needs Node.js 22.18 or newer and `parse5`, which can be in the `node_modules` of your site. Run the script from the theme's folder, as here. A copy of the file alone does not work, since it uses other files of the theme.

```bash
node themes/hello-friend-ng-hz/scripts/check-site.ts public \
  --sections posts,snippets \
  --require-index \
  --require-feed \
  --strict-authors
```

| Flag | Default | Description |
| :--- | :--- | :--- |
| `[publicDir]` | `public` | Built Hugo output directory |
| `--sections <list>` | `posts,snippets` | Comma-separated article section prefixes |
| `--base-path <path>` | Auto-detected from `sitemap.xml` | Override `baseURL` subpath (e.g. `/blog/`) |
| `--require-index` / `--no-index` | Auto (validate if present) | Require or skip `/index.json` validation |
| `--require-feed` / `--no-feed` | Auto (validate if present) | Require or skip `/feed.json` validation |
| `--feed-limit <n>` | `<=` article count | Expected maximum item count in `/feed.json` |
| `--check-rss` / `--no-rss` | `--check-rss` | Validate `/index.xml` and `/<section>/index.xml` when present |
| `--require-rss` | off | Require these feeds where there are articles, and only articles in them |
| `--require-404` | off | Require `/404.html`, which is checked whenever it exists |
| `--require-alt` | off | Require text in every `alt`, unless the image has `role="presentation"`, `role="none"`, or `aria-hidden="true"`. Without this flag, an empty `alt` marks an image as decoration |
| `--ignore-css <regex>` | — | Allow `!important` in local stylesheets whose path matches |
| `--strict-authors` | off | Require `h-entry`, `p-author`, `meta[name=author]`, `meta[name=prism.genre]`, JSON-LD `BlogPosting`, and feed author parity |
| `-h`, `--help` | — | Print usage help |

### `scripts/check_post_code.py` (`data/post_code.toml` Validator & Resolver)

Python 3.11+ standard-library script (zero third-party packages) that validates `data/post_code.toml` against Markdown or Org sources, rendered HTML checkout panels, local Git checkouts, and remote forge refs — and can resolve a branch or tag into a ready-to-paste TOML block.

```bash
# Validate data/post_code.toml against content/ and rendered public/ HTML
python3 themes/hello-friend-ng-hz/scripts/check_post_code.py --site public

# Also verify pinned commits/paths against a local checkout and remote refs
python3 themes/hello-friend-ng-hz/scripts/check_post_code.py \
  --site public \
  --checkout https://github.com/owner/repo ../repo \
  --check-remote

# Resolve a remote tag or branch into a pinned TOML entry
python3 themes/hello-friend-ng-hz/scripts/check_post_code.py \
  --resolve my-post owner/repo tag v1.0.0 --host github.com
```

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--data <path>` | `data/post_code.toml` | Path to `post_code.toml` |
| `--content-dir <dir>` | `content` (when `--org-dir` unset) | Hugo Markdown content directory to scan for published slugs |
| `--org-dir <dir>` | — | Optional Org-mode source directory (`#+hugo_bundle` / `:EXPORT_*`) |
| `--no-source-check` | off | Skip scanning Markdown/Org source directories (e.g., HTML-only check) |
| `--sections <list>` | `posts,snippets` | Comma-separated content sections to scan |
| `--hosts <list>` | `github.com,gitlab.com,codeberg.org` | Comma-separated allowed Git forge hostnames |
| `--site <dir>` | — | Rendered Hugo output directory (`public`) to verify checkout HTML |
| `--checkout <URL> <DIR>` | — | Repeatable: verify pinned commits and `path` subdirectories in a local Git clone |
| `--check-remote` | off | Verify branch/tag refs against remote Git repositories via `git ls-remote` |
| `--resolve <SLUG> <OWNER/PROJECT> <KIND> <REF>` | — | Resolve a remote branch/tag to a 40-char SHA and print a TOML table |
| `--host <hostname>` | First entry in `--hosts` | Forge host used with `--resolve` |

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
