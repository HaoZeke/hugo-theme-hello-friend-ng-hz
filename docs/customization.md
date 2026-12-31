# Customization Guide

Hello Friend NG-HZ is built around CSS Cascade Layers (`@layer`) and CSS custom properties so you can adapt palettes, typography, layout widths, and components without fighting specificity or writing `!important`.

## Contents

- [CSS Cascade Layers (`@layer`)](#css-cascade-layers-layer)
- [CSS Custom Property Reference](#css-custom-property-reference)
- [Color Palettes & Theme Switching](#color-palettes--theme-switching)
- [Typography & Fonts](#typography--fonts)
- [Sass Variables & `[params.style]`](#sass-variables--paramsstyle)
- [Header, Logo & Navigation](#header-logo--navigation)
- [Homepage Configuration](#homepage-configuration)
- [Favicons & Theme Color](#favicons--theme-color)
- [Templates, Hooks & Partial Overrides](#templates-hooks--partial-overrides)
- [Packed Search Index](#packed-search-index)

---

## CSS Cascade Layers (`@layer`)

The theme declares its canonical layer order at the top of `assets/scss/css/modern-normalize.css`:

```css
@layer reset, tokens, base, layout, components, utilities;
```

| Layer | Owns |
| :--- | :--- |
| `reset` | `modern-normalize.css` (`box-sizing`, `tab-size: 4`, `interpolate-size: allow-keywords`, baseline element normalization) |
| `tokens` | Design tokens in `_variables.scss` (`:root`, `.dark-theme` / `html[data-theme="dark"]`, `prefers-color-scheme`, `prefers-contrast: more`) |
| `base` | Root/heading `clamp()` typography, `text-wrap`, blockquotes, images, figures, inline code, `<pre>`, `:focus-visible`, `<details>` transitions |
| `layout` | Outer CSS Grid `.container`, `.header`, `.menu`, `.homePage`, `.footer` (`@container footer`), `#comments` |
| `components` | Alerts, buttons, code copy & fold buttons, code that readers can run, figures/plots, footnotes, link previews, archive lists, logo, maintained packages catalog, Meerkat rollups/projects/contributions, OokCite collections/works/reading lists & BibTeX rows, Antics & Babbler widgets/exports, PDF export controls, `.post-code`, search page, series, sharing links, single-post layout & sticky TOC, Chroma syntax, tags/topics, webmentions |
| `utilities` | Visibility helpers (`.hidden`, `.hide-on-phone`, `.hide-on-tablet`), Snapper `[data-sembr="on"]` rules, `.screen-reader-text`, `@media (prefers-reduced-motion: reduce)`, `@media print` |

The theme contains **zero `!important` declarations**. Only three small vendor-integration blocks sit outside `@layer` so they can cleanly style third-party stylesheets without `!important`: Littlefoot (`_footnotes.scss`), DocSearch (`_search.scss`), and IntenseDebate (`_layout.scss`). The surfaces and typography choices that a reader picks in the [book reader](features.md#reading-the-books-in-the-browser-layout-reader) (`reader.scss`) or the article reading-comfort toolbar (`article-reading.scss`) sit outside as well, so explicit reader choices override site styles cleanly.

### Overriding Without `!important`

In CSS Cascade Layers, **any unlayered rule takes precedence over every `@layer` rule**, regardless of selector specificity. You have two clean ways to customize styles:

#### Option 1: Static Override Stylesheet (`customCSS`)

Place your CSS in `static/css/custom.css` and register it in `hugo.toml`:

```toml
[params]
  customCSS = ["/css/custom.css"]
```

Because `head.html` loads `customCSS` after the compiled `main.css`, unlayered rules in `static/css/custom.css` win cleanly:

```css
/* static/css/custom.css — unlayered, zero !important needed */
:root {
  --link: #0b5cab;
  --link-external: #6d28d9;
  --measure: 46rem;
}

.dark-theme,
html[data-theme="dark"] {
  --bg: #1e2024;
  --bg-header: #181a1e;
  --link: #7cc4ff;
}

.post .post-title {
  letter-spacing: -0.015em;
}
```

#### Option 2: Site-Level SCSS Override (`assets/scss/_site_overrides.scss`)

If you want your overrides bundled, minified, and SRI-fingerprinted into `main.css`, create `assets/scss/_site_overrides.scss` and copy `themes/hello-friend-ng-hz/assets/scss/main.scss` into your site's `assets/scss/main.scss` with one extra line at the bottom:

```scss
// assets/scss/main.scss (site root)
@use "css/modern-normalize";
@use "config";
// ... keep theme @use lines ...
@use "topics";
@use "ookcite";
@use "ookcite_extended";
@use "ecosystems";
@use "meerkat";
@use "integrations";
@use "packages";
@use "sharing";
@use "site_overrides";
```

Anything written unlayered inside `assets/scss/_site_overrides.scss` overrides every theme layer cleanly with no `!important`.

---

## CSS Custom Property Reference

All public tokens are defined in `assets/scss/_variables.scss` inside `@layer tokens`.

### Surfaces & Backgrounds

| Token | Light default (`:root`) | Dark default (`.dark-theme` / `html[data-theme="dark"]`) | Usage |
| :--- | :--- | :--- | :--- |
| `--bg` | `#fff` | `#292a2d` | Primary page canvas |
| `--bg-secondary` | `#eaeaea` | `#3b3d42` | Secondary surface (buttons, inline code, citation box, webmention cards) |
| `--bg-header` | `#fafafa` | `#252627` | Header bar and dynamic `<meta name="theme-color">` |
| `--bg-blockquote` | `#f9f9f9` | `color-mix(in oklch, #3b3d42 75%, #292a2d)` | Blockquote background |
| `--highlight` | `#f3f3f3` | `#333538` | Table header cells, `.post-code` panel, featured tags, subtle hover fills |
| `--surface-code` | `#1c1c1c` | `#1c1c1c` | `<pre>` code block background |

### Text & Links

| Token | Light default | Dark default | Usage |
| :--- | :--- | :--- | :--- |
| `--fg` | `#222` | `#dfe1e8` | Primary body copy |
| `--fg-secondary` | `#565760` | `#c1c3ce` | Metadata, bylines, captions, footer, counts |
| `--fg-code` | `#e2e3ea` | `#e2e3ea` | Default `<pre>` foreground text |
| `--link` | `#095699` | `#91cdff` | Internal links, interactive accents, `<mark>` tint |
| `--link-external` | `#7434a8` | `#d1afff` | External link accent |
| `--link-border` | `#095699` | `var(--link)` | Bottom underline for internal links in `.post-content` |
| `--link-external-border` | `#7434a8` | `var(--link-external)` | Bottom underline for external links in `.post-content` |
| `--focus-ring` | `var(--link)` | `var(--link)` | Keyboard `:focus-visible` outlines |

### Borders, Radii & Elevation

| Token | Light default | Dark default | Usage |
| :--- | :--- | :--- | :--- |
| `--border` | `#dcdcdc` | `#4a4b50` | Structural rules, dividers, table row borders |
| `--border-control` | `#767676` | `#8e9099` | Interactive input/button borders (WCAG 2.2 >= 3:1 non-text contrast) |
| `--border-blockquote` | `#ccc` | `color-mix(in oklch, #c1c3ce 65%, #4a4b50)` | Blockquote accent border and opening quote glyph |
| `--radius-sm` | `0.25rem` | `0.25rem` | Alerts, inline code, copy buttons, pagination items |
| `--radius-md` | `0.5rem` | `0.5rem` | Code blocks, buttons, cover images, mobile menu, webmention cards |
| `--radius-pill` | `9999px` | `9999px` | Pill indicators (Snapper toggle state) |
| `--shadow-sm` | `0 1px 3px rgb(0 0 0 / 8%), 0 4px 6px rgb(50 50 93 / 11%)` | `0 2px 6px rgb(0 0 0 / 32%)` | Subtle card/button shadow |
| `--shadow-md` | `0 0.5rem 1rem rgb(0 0 0 / 14%)` | `0 0.5rem 1.25rem rgb(0 0 0 / 45%)` | Elevated popovers, mobile menu drawer, skip link |

### Typography, Layout & Motion

| Token | Default | Usage |
| :--- | :--- | :--- |
| `--font-sans` | `"geomanist", "Inter UI", -apple-system, BlinkMacSystemFont, "Roboto", "Segoe UI", Helvetica, Arial, sans-serif` | Body text and UI controls |
| `--font-serif` | `Bookerly, Palatino, "Book Antiqua", Georgia, serif` | Headings (`h1`–`h6`) and featured titles |
| `--font-mono` | `Cascadia, Hack, Consolas, Monaco, "Ubuntu Mono", Menlo, monospace` | Code, logo prompt, keyboard hints |
| `--measure` | `44rem` | Single-post reading column width |
| `--measure-wide` | `48rem` | Archive, taxonomy, and list page width |
| `--measure-header` | `60rem` | Header inner container width |
| `--touch-target` | `44px` | Minimum interactive hit target height/width |
| `--phoneWidth` | `(max-width: 684px)` | Phone breakpoint token |
| `--tabletWidth` | `(max-width: 900px)` | Tablet/mobile-menu breakpoint token |
| `--sidebar-width` | `1fr` | Outer container right grid track |
| `--transition` | `0.2s ease` | Standard hover and disclosure transition timing |

---

## Color Palettes & Theme Switching

### Default Mode & Runtime Behavior

Configure the initial fallback theme in `hugo.toml`:

```toml
[params]
  defaultTheme = "dark" # "dark", "light", or "auto"
```

At page load, a tiny script (`assets/js/theme-init.ts`) runs before the first paint, so that the wrong theme never shows. `assets/js/theme.ts` follows it:

1. If `localStorage.getItem("theme")` is `"dark"` or `"light"`, that explicit reader choice wins.
2. Otherwise, the theme follows OS `prefers-color-scheme`:
   - When `defaultTheme = "light"` or `"auto"`, dark mode activates if `(prefers-color-scheme: dark)` matches (with `"auto"` also matching OS preference when JavaScript is disabled via `@media (prefers-color-scheme: dark)`).
   - When `defaultTheme = "dark"`, dark mode remains active unless `(prefers-color-scheme: light)` matches.
3. Live OS theme changes update automatically whenever the reader has not set a manual override.
4. `<meta name="theme-color">` syncs automatically to the computed `--bg-header` color.

### High-Contrast Mode (`prefers-contrast: more`)

The `tokens` layer automatically strengthens structural and control borders for users requesting higher contrast:

- **Light**: `--border: #767676`, `--border-control: #404040`
- **Dark**: `--border: #8e9099`, `--border-control: #c1c3ce`

When customizing your palette, verify contrast against WCAG 2.2 AA (`>= 4.5:1` for normal text, `>= 3:1` for large text and UI borders) in both light and dark modes, and keep `@media (prefers-contrast: more)` overrides in sync if you change border colors.

### Alert Palettes

Alerts in `assets/scss/_alerts.scss` use CSS `light-dark()` and `color-mix(in oklch, currentColor 25%, transparent)`, so they automatically follow `color-scheme` on `:root` and `.dark-theme` / `html[data-theme="dark"]`. Override `.info-alert`, `.success-alert`, `.warning-alert`, `.error-alert`, or `.note-alert` directly if you want custom callout hues.

---

## Typography & Fonts

### Bundled Self-Hosted Fonts

The theme ships self-hosted font files under `static/fonts/`, declared in `assets/scss/_fonts.scss` with `font-display: swap`:

| Role | Bundled families | Weights & formats |
| :--- | :--- | :--- |
| Headings (`--font-serif`) | `Bookerly` | 400, 800 (normal & italic, WOFF2) |
| Body & UI (`--font-sans`) | `geomanist` (primary), `Inter UI` (fallback) | Geomanist 400–800 (WOFF2); Inter UI 400, 600, 800 (normal & italic, WOFF2) |
| Code (`--font-mono`) | `Cascadia` (primary), `Hack` (fallback) | Cascadia 400, 600, 700–800 (WOFF2); Hack 400, 700–800 (normal & italic, WOFF2) |

Each weight of `Cascadia` is in two parts. Nearly every page needs only the first one (`CascadiaCodePL-Regular-latin.woff2`, 32 KB), which has the letters of Western Europe, the usual signs, and the lines, arrows and check marks of a listing. A browser loads the second one (`CascadiaCodePL-Regular-rest.woff2`, 67 KB) when a page has another character of the font, for example a Greek or a Cyrillic letter. The whole fonts are in the same folder, for rules of your own.

Two more fonts are in `assets/fonts/`, for readers who choose them in the [options of a book](features.md#reading-the-books-in-the-browser-layout-reader): `Atkinson Hyperlegible Next` and `OpenDyslexic`. Only the page of the reader has them.

`Inter UI` and `Hack` stand in for characters that the font before them lacks, and a browser loads them only for a character that they have. For arrows, check marks, and other signs, a small part of `Inter UI` is enough (`Inter-UI-Regular-signs.woff2`, 13 KB, in place of 86 KB). On Android, whose own font has no arrows, most pages need it.

### Switching Font Stacks

Override the font custom properties in your unlayered stylesheet:

```css
/* Switch to Inter UI + Bookerly + Hack */
:root {
  --font-sans: "Inter UI", "Inter UI Fallback", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --font-serif: Bookerly, "Bookerly Fallback", Georgia, serif;
  --font-mono: Hack, ui-monospace, SFMono-Regular, monospace;
}
```

`"Bookerly Fallback"`, `"Geomanist Fallback"`, `"Inter UI Fallback"`, and `"Cascadia Fallback"` are fonts of the reader's system, scaled so that text takes about as much room as in the web font. Put each one right behind its web font, so that the page keeps its lines when the web font arrives.

Or use pure system fonts with zero font downloads:

```css
:root {
  --font-sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --font-serif: ui-serif, Georgia, Cambria, "Times New Roman", serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
```

> If you switch away from the bundled fonts and want to avoid emitting unused `@font-face` rules, place an empty (or custom) `assets/scss/_fonts.scss` in your site root to shadow the theme's file.

### Preload

A page asks for the fonts of its headings and of its text before it has read its style sheet. By default these are `Bookerly-Bold.woff2` and `Geomanist-Regular.woff2`. A site with other fonts names its own, and `preload = false` turns this off:

```toml
[params.fonts]
  preload = ["/fonts/Inter-UI/Inter-UI-Bold.woff2", "/fonts/Inter-UI/Inter-UI-Regular.woff2"]
```

Name only fonts that are on the first screen of every page, and of a font in two parts only the first one. For a font that only some pages use, give these pages a list of their own, in their front matter or with `cascade`:

```toml
[[cascade]]
  [cascade.target]
    kind = "page"
  [cascade.params.fonts]
    preload = ["/fonts/Bookerly/Bookerly-Bold.woff2", "/fonts/my-font/Regular.woff2"]
```

### Fluid Sizing & OpenType Features

- Root text scales fluidly via `clamp(1.0625rem, 1rem + 0.25vw, 1.25rem)`.
- Headings `h1`–`h3` scale with `clamp()` and apply `text-wrap: balance`; paragraphs and `<figcaption>` apply `text-wrap: pretty`.
- Body typography enables OpenType features (`"liga", "calt", "zero", "ss01", "locl"`); tables apply `font-variant-numeric: tabular-nums`, and inline `<code>` resets `font-feature-settings: normal`.

---

## Sass Variables & `[params.style]`

`layouts/partials/head.html` compiles `assets/scss/main.scss` through Dart Sass (`css.Sass` with `transpiler = "dartsass"`) and merges `site.Params.style` on top of a default `site_url` derived from `site.BaseURL`, exposing them to SCSS via `@use "hugo:vars" as h;`:

```toml
# Optional: override Sass variables passed via hugo:vars
[params.style]
  site_url = "example.com"
```

The underline in a post distinguishes links to this site from links to other hosts.
Leave `site_url` out to use the base URL. A host such as `example.com` also
matches `//example.com/notes/` and `https://example.com?lang=en`. Subdomains,
different ports and a copy of the address in someone else's query stay external.
If the site lives under a path, include it in the base, as in `https://example.com/notes/`.

Compile-time Sass variables in `assets/scss/_variables.scss`:

- **Colors**: `$logo-cursor-color` (`#002f46`), `$link-color` (`#095699`), `$external-link-color` (`#7434a8`), `$light-background`, `$light-background-secondary`, `$light-color`, `$light-color-secondary`, `$light-border-color`, `$light-highlight`, `$dark-background`, `$dark-background-secondary`, `$dark-color`, `$dark-color-secondary`, `$dark-border-color`, `$dark-highlight`
- **Breakpoints & Layout**: `$media-size-phone` (`"(max-width: 684px)"`), `$media-size-tablet` (`"(max-width: 900px)"`), `$sidebar-width` (`"1fr"`), `$sm` (`576px`), `$md` (`768px`), `$lg` (`992px`), `$xl` (`1200px`)
- **Typography**: `$serif`, `$sans-serif`, `$mono`, `$bold` (`800`), `$heading-base-size` (`1.05em`), `$heading-scale-ratio` (`1.333`), `$heading-line-height` (`1.22`), `$body-line-height` (`1.566`)

For most customizations, override CSS custom properties in an unlayered stylesheet rather than shadowing `_variables.scss` so you continue receiving upstream token and accessibility updates automatically.

---

## Header, Logo & Navigation

### Text Prompt Logo (Default)

```toml
[params.logo]
  logoText = "cd /home/"          # default: "hello"
  logoHomeLink = "/"              # default: baseURL
  logoCursorDisabled = false      # set true to hide the blinking cursor
  logoCursorColor = "#095699"     # CSS hex or named color
  logoCursorAnimate = "1.5s"      # CSS duration; "0s" disables blink
```

### Image Logo

Setting `path` replaces the prompt text with an `<img>`:

```toml
[params.logo]
  path = "/images/logo.svg"
  alt = "Site home"
  logoHomeLink = "/"
```

### Navigation Menus

`layouts/partials/menu.html` renders `menu.main` followed by `menu.other` in `<nav id="menu" aria-label="Main">`, sets `aria-current="page"` / `aria-current="location"` automatically, and collapses into a keyboard-accessible toggle drawer (`Escape` and outside-click aware) below `900px`:

```toml
[menu]
  [[menu.main]]
    identifier = "about"
    name = "About"
    url = "/about/"
  [[menu.main]]
    identifier = "posts"
    name = "Posts"
    url = "/posts/"
  [[menu.other]]
    identifier = "tags"
    name = "Tags"
    url = "/tags/"
```

Setting `[params.search] enable = true` also adds a `Search` link in the center header slot pointing to `/search/`.

---

## Tag previews

The title in `content/tags/_index.md` supplies the first part of `Tags / C++`.
Set it in each language. To describe a particular tag in your own words, set
`description` on its page, for example in `content/tags/cpp/_index.md`.
The theme uses the page summary or the latest titles when that field is empty.

## Homepage Configuration

`layouts/index.html` renders the centered landing layout controlled by these `[params]` keys:

```toml
title = "Your Name"

[params]
  homeSubtitle = "Researcher, programmer, and technical writer"
  homeAddl = "Explore the [Blog](/posts/), browse by [Series](/series/), or read [About](/about/)."
  showLatestPost = true

  [[params.social]]
    name = "github"
    url = "https://github.com/your-handle"
```

- `homeSubtitle` renders as plain text beneath the `<h1>`.
- `homeAddl` renders inline Markdown (through the theme's safe link render hook) below the social icon row.
- `showLatestPost = true` displays a "Latest post" section pulling the most recent entry from the configured content sections with its publication date and any series links.
  If several articles share a date and time, the first in the archive comes first on the home page and in the feeds.
  For example, a series published in one instalment can start with "Part I" in all three places.
- [`[params.hCard]`](features.md#the-card-of-the-home-page-paramshcard) says to services who the site is. Readers do not see it.

---

## Favicons & Theme Color

`layouts/partials/favicons.html` automatically detects standard favicon and manifest files placed in your site's `static/` directory (e.g., generated via [RealFaviconGenerator](https://realfavicongenerator.net/)) and emits `<link>` tags only for files that exist:

- `favicon.ico` (`sizes="any"`)
- `favicon.svg` (`type="image/svg+xml"`)
- `favicon-32x32.png` and `favicon-16x16.png`
- `apple-touch-icon.png` (180×180)
- `site.webmanifest` (referencing `android-chrome-192x192.png` and `android-chrome-512x512.png`)

Optionally configure browser chrome colors, Safari pinned-tab mask color (emitted only when `static/safari-pinned-tab.svg` also exists), and Windows tile color in `hugo.toml`:

```toml
[params]
  themeColor = "#252627" # falls back to params.favicon.color.theme, then "#252627"

  [params.favicon.color]
    mask = "#252627"
    msapplication = "#252627"
    theme = "#252627"
```

---

## Templates, Hooks & Partial Overrides

### `partials/extra-head.html` Hook

`layouts/partials/head.html` checks `templates.Exists "partials/extra-head.html"` and includes it right before `</head>`. Create `layouts/partials/extra-head.html` in your site to inject custom `<meta>` tags, preconnect hints, or font links without shadowing `head.html`.

### Custom Stylesheets & Scripts (`customCSS` / `customJS`)

Append site-specific assets without modifying `head.html` or `javascript.html`. Both `customCSS` and `customJS` accept either plain path strings (loaded on all pages) or scoped table entries:

```toml
# Simple global lists
[params]
  customCSS = ["/css/custom.css"]
  customJS  = ["/js/custom.js"]
```

```toml
# Scoped entries (can be mixed with string entries)
[[params.customCSS]]
  path = "css/home-hero.css"        # aliases: href, src
  scope = "home"                    # "all" (default), "home", "single", "list", or a list of scopes

[[params.customCSS]]
  path = "/css/article-tweaks.css"
  scope = ["single", "list"]
  bundle = true                     # optional: fold into the main fingerprinted stylesheet (root-relative URLs only)

[[params.customJS]]
  path = "js/post-enhancer.js"      # alias: src
  scope = "single"
  defer = true                      # default: true (set false to omit defer)
```

Paths are resolved through `layouts/partials/static-asset.html`:

- Files found in `assets/` are automatically fingerprinted (`resources.Fingerprint`) and served from their fingerprinted `RelPermalink`.
- A style sheet, a script, or an SVG picture in `static/` is published once more, in the same folder, under a name with its checksum, and the page uses that name. After a change, no browser and no CDN goes on with the old file. `hugo server` uses the plain names of style sheets and scripts.
- Setting `bundle = true` on a local `customCSS` entry (without a query string or fragment) concatenates it after the theme's compiled stylesheet into one fingerprinted, SRI-verified CSS request, avoiding an extra render-blocking network round trip. Use root-relative (`/fonts/...`) or absolute URLs inside bundled stylesheets because the combined file is served from the site root. Under `hugo server`, `static/` files fall back to a separate `<link>` so live edits remain immediate.
- Other site-relative paths under `static/` are passed through `relURL` so subpath deployments work without hardcoding the base path.
- `https://` URLs are validated (no embedded credentials) and emitted with `crossorigin="anonymous" referrerpolicy="no-referrer"`, with optional canonical SRI via `integrity`.

| Field | Applies to | Default | Description |
| :--- | :--- | :--- | :--- |
| `path` | CSS & JS | — | Asset path (`assets/`, `static/`, or `https://`); aliases `href` (CSS) and `src` (CSS/JS) |
| `scope` | CSS & JS | `"all"` | Page scope(s): `"all"`, `"home"` (`.IsHome`), `"single"` (`.IsPage`), `"list"` (section/taxonomy list pages), or a slice such as `["single", "list"]` |
| `bundle` | CSS only | `false` | Concatenate a local stylesheet (`assets/` or production `static/`) into the page's single fingerprinted main stylesheet |
| `defer` | JS only | `true` | Emit the `defer` attribute on `<script>` |
| `integrity` | CSS & JS | — | Optional canonical SRI hash (`sha256-...`, `sha384-...`, or `sha512-...`) for external `https://` assets |

### Overriding Theme Partials & Translations

Any file you place in your site's `layouts/` or `i18n/` directory overrides the identically named theme file via Hugo's standard lookup order:

| Theme file | Common reason to override |
| :--- | :--- |
| `layouts/partials/extra-head.html` | Add custom `<head>` tags (no shadowing needed) |
| `layouts/partials/footer.html` | Customize footer credits or links |
| `layouts/partials/site-services.html` | Customize ecosystem mascot badge links in the footer |
| `layouts/partials/antics.html` | Customize Antics tracker script or opt-out/outbound loaders |
| `layouts/partials/antics-badge.html` | Customize live 24h Antics SVG visitor badge markup |
| `layouts/partials/antics-widget.html` | Customize Antics shared dashboard widget iframe |
| `layouts/partials/meerkat-rollup.html` | Customize Meerkat adoption rollup KPIs or project cards |
| `layouts/partials/meerkat-project.html` | Customize single-project Meerkat `StatsSnapshot` card |
| `layouts/partials/meerkat-contributions.html` | Customize upstream OSS contributions rollup |
| `layouts/partials/ookcite-tools.html` | Customize OokCite collection toolbar, dialog, inline, or iframe embed |
| `layouts/partials/ookcite-work.html` | Customize single-paper OokCite citation card |
| `layouts/partials/ookcite-bib.html` | Customize standalone BibTeX disclosure and `.bib` download |
| `layouts/partials/ookcite-reading-list.html` | Customize zero-JS reading-list shelf |
| `layouts/partials/packages-catalog.html` | Customize Maintained Packages Catalog ledger, filter, or write-access panel |
| `layouts/partials/sharing-icons.html` | Customize per-post sharing buttons or add custom share targets |
| `layouts/partials/pdf-export.html` | Customize per-page Light/Dark PDF download controls |
| `layouts/partials/markdown-copy.html` | Choose which pages have a copy in Markdown |
| `layouts/partials/offline.html` | Choose which articles a browser keeps for reading offline, and whether it keeps books |
| `layouts/partials/article-byline.html` | Change author, date, or reading-time presentation |
| `layouts/partials/footnote-numbers.html` | Choose what stays beside the number of a footnote |
| `layouts/partials/affiliations.html` | Choose which organizations of the author a page names for programs |
| `layouts/partials/cite-this-page.html` | Customize the reference fields or format. Set individual [citation keys](features.md#bibtex-citation-box-cite-this-page) in `data/citation_keys.toml`. |
| `layouts/partials/doi.html` | Choose where the DOI of a page comes from |
| `layouts/partials/follow-links.html` | Change the line below an article with the ways to follow the site |
| `layouts/partials/home-card.html` | Change what the h-card of the home page says about the site |
| `layouts/partials/license.html` | Choose the license of a page |
| `layouts/partials/comments.html` | Plug in an additional comment provider |
| `layouts/partials/ttech-comments.html` | Customize Babbler comment widget/iframe embed and export links |
| `layouts/partials/babbler-count.html` | Customize Babbler live comment count badge markup |
| `layouts/robots.txt` | Customize `robots.txt` directives beyond `[params.robots]` |
| `layouts/index.llmstxt.txt` | Customize the index that the output format `LLMsTxt` writes |
| `layouts/_default/rss.xml` | Customize RSS feed sorting or item elements |
| `layouts/partials/script-i18n.html` | Non-executable JSON block (`#site-i18n`) that supplies `i18n/*.toml` strings to client scripts |
| `i18n/en.toml` (or `de`, `es`, `fr`, `hi`, `it`, `pt-br`) | Customize template and client-script UI strings (`readingTime`, `tableOfContents`, `wordCount`, `notFound`, `archives`, `home`, `postAvailable`, and all script-written labels, status messages, and reader texts) |

A template or partial that loads a script from `assets/js/` has to build it with `js.Build`, as the theme's own files do. All of these scripts end in `.ts`. A copy from an older version still asks for the `.js` file, and a script of your own that replaces one of the theme's needs the new name as well. [Upgrading](upgrading.md) says what to change.

The filters in `archive-filter.html`, `collections.html`, `meerkat-rollup.html`, `meerkat-contributions.html`, `ookcite-reading-list.html`, and `layouts/tags/list.html` show only when the script finds all of their parts. The same is true for the pages of a long conversation in `webmention.html`. A script looks for its parts by `data-` attributes, `id`s, and classes, so keep those in your copy. The archive filter also needs those in `archive-year.html`.

---

## Packed Search Index

The built-in search and the command palette read `index.json`, which holds the full text of every page. A site with many long posts can offer the same data as two smaller downloads:

| File | Content |
| :--- | :--- |
| `search-index.capnp.gz` | Title, address, section, summary, dates, and topics of every page |
| `search-text.capnp.gz` | The text of every page, which is most of the size |

The command palette then opens with the first file alone, and downloads the text when a reader starts to search.

Turn it on for a production build and pack the index after Hugo has written it. This needs Node.js `>= 22.18`:

```bash
HUGO_PARAMS_DATAFORMAT=capnp hugo --gc --minify --cleanDestinationDir
node themes/hello-friend-ng-hz/scripts/encode-site-data.ts public
```

`--cleanDestinationDir` removes the packed files of an earlier build, so that they are never published with newer pages. A site with a packages catalog has to name one more file, see [Packed List of Repositories](#packed-list-of-repositories).

With Hugo Modules, run the script from a clone of the theme at the version that your `go.mod` names.

Leave `dataFormat` in `[params]` at its default, `"json"`, because `hugo server` does not write the packed files. `index.json` is published in both cases, and browsers that cannot unpack the files (Safari before 16.4, Firefox before 113) keep reading it.

The files are gzipped [Cap'n Proto](https://capnproto.org/) messages, described in [`schema/site_data.capnp`](../schema/site_data.capnp).

### Packed List of Repositories

With this setting, the **Write access** section of a packages catalog reads a packed copy of the file that `upstream.data_url` names, and shows an error when that copy is missing. On a site with such a section, give the encoder the path of that file below `public` as well:

```bash
node themes/hello-friend-ng-hz/scripts/encode-site-data.ts public data/write-access.json
```
