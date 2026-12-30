---
title: "Hello Friend NG HZ Theme Showcase"
date: 2026-12-15
description: "A tour of typography, cascade layers, callouts, Chroma syntax highlighting, MathJax, responsive tables, footnotes, reproducible code panels, and BibTeX citations."
toc: true
math: true
comments: true
series: ["Getting Started"]
tags: ["hugo", "css", "tex", "cpp"]
categories: ["Showcase"]
author: ["Jane Doe"]
---

`hello-friend-ng-hz` is built for long-form engineering write-ups, technical blogs, and computational research notes. Every feature below renders with Hugo Extended, Dart Sass, and progressive enhancement rather than heavy client-side frameworks.[^1]

## Typography and Reading Layout

Body prose uses a calibrated measure (`--measure: 44rem`) paired with Bookerly headings, Geomanist body text, and Cascadia monospace. Internal links such as the [built-in search page](/search/) use a distinct accent from external links like the [Hugo documentation](https://gohugo.io/documentation/), while the dark/light toggle in the header respects `prefers-color-scheme` without a flash of the wrong theme.[^2]

{{< sidenote label="Margin note" >}}
Sidenotes float into the outer margin on wide viewports (switching sides automatically when a sticky table of contents occupies the right margin) and collapse into an accessible disclosure on narrow screens.
{{< /sidenote >}}

> Good technical typography gets out of the reader's way: equations stay legible inside narrow viewports, tables scroll horizontally without breaking the grid, and code blocks copy cleanly without dragging line numbers along.

### Heading Hierarchy and Permalink Anchors

Second- and third-level headings render through the theme's Markdown heading render hook, adding accessible `#` permalink anchors on hover and keyboard focus. On wide viewports (`>= 75rem`), setting `toc: true` promotes the table of contents into a sticky sidebar alongside the article body.

#### Fine-Grained Subsections

Fourth-level headings remain compact and scannable in prose without cluttering the sidebar outline (configured via `[markup.tableOfContents]` with `startLevel = 2` and `endLevel = 3`).

### Footnotes[^4] {#footnotes}

The number of a footnote stays on the line of the word before it, and the marks after it stay beside the number.[^4] That holds in brackets (as it does here[^5]), after `code`[^4], after a [link](/search/)[^5], after "a quote"[^4], before a dash[^5]---without spaces around it---and for two numbers in a row.[^4][^5]

## Accessible Callout Alerts

All five callout variants use modern CSS `light-dark()` tokens calibrated for WCAG 2.2 AA contrast (`>= 4.5:1`) in both light and dark modes.

<div class="alert info-alert" role="note">
  <strong>Info:</strong> Set <code>toc: true</code> in front matter to place the table of contents in the sticky right margin on desktop viewports.
</div>

<div class="alert success-alert" role="note">
  <strong>Success:</strong> Built-in search indexes <code>/index.json</code> directly in vanilla JavaScript with zero third-party runtime dependencies.
</div>

<div class="alert warning-alert" role="note">
  <strong>Warning:</strong> Building the theme stylesheets requires Hugo Extended (<code>&gt;= 0.141.0</code>) with Dart Sass available on <code>PATH</code>.
</div>

<div class="alert error-alert" role="note">
  <strong>Error:</strong> Leaving <code>noClasses = true</code> in Chroma overrides the theme's contrast-safe <code>_syntax.scss</code> token colors.
</div>

<div class="alert note-alert" role="note">
  <strong>Note:</strong> Display labels such as <a href="{{< relref "/tags/cpp" >}}">C++</a> and <a href="{{< relref "/tags/tex" >}}">TeX</a> come from <code>data/tag_titles.toml</code> while keeping clean lowercase URLs.
</div>

GitHub and Obsidian Markdown alert blockquotes also render natively via `_markup/render-blockquote.html`:

> [!IMPORTANT]
> Markdown alert callouts (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`) require zero raw HTML and automatically localize their headings via `i18n/*.toml`.

## Syntax Highlighting and Copy Controls

Code fences render through Chroma with `noClasses = false` and `lineNos = true`. The theme's clipboard script adds a **Copy** button to every `.highlight` block and leaves the line numbers out of the copied text.

A command on a single line needs no number and no bar of its own. A long one wraps instead of scrolling sideways:

```bash
python3 scripts/build_epub.py --site exampleSite/public --all-series --out-dir exampleSite/public/epub
```

Plain text has no language to name, so it carries only the button:

```text
exampleSite/public/epub/
├── series-getting-started.epub
└── series-hugo-101.epub
```

Quotes can hold code as well:

> Start the example site from the theme's root folder:
>
> ```bash
> hugo server --source exampleSite --themesDir ../.. --theme hello-friend-ng-hz
> ```

### CSS Cascade Layers

The stylesheet organizes design tokens, base typography, grid layout, and components into explicit CSS cascade layers so downstream sites can override tokens cleanly:

```css
@layer tokens, base, layout, components;

@layer components {
  .info-alert {
    color: light-dark(#00447b, #c8e8ff);
    background-color: light-dark(#bef, #142a3a);
    border: 1px solid color-mix(in oklch, currentColor 25%, transparent);
    border-inline-start-width: 4px;
  }
}
```

### Hugo Configuration

Configure Chroma classes, Goldmark MathJax passthrough, JSON Feed output, and built-in search in `config.toml`:

```toml
[outputs]
  home = ["HTML", "RSS", "JSON", "JSONFeed"]

[markup.highlight]
  codeFences = true
  lineNos = true
  lineNumbersInTable = false
  noClasses = false

[params.search]
  enable = true
  searchableSections = ["posts"]
```

### Scientific Computing in C++ and Python

Dense numerical code remains crisp with tabular numerals and high-contrast syntax tokens:

```cpp
#include <cmath>
#include <numeric>
#include <vector>

double l2_norm(const std::vector<double>& gradient) {
  const double sum_sq = std::transform_reduce(
      gradient.begin(), gradient.end(), 0.0, std::plus<>(),
      [](double g) { return g * g; });
  return std::sqrt(sum_sq);
}
```

```python
import math


def rbf_kernel(x: list[float], y: list[float], length_scale: float = 1.0) -> float:
    """Evaluate an isotropic squared-exponential kernel."""
    dist_sq = sum((a - b) ** 2 for a, b in zip(x, y))
    return math.exp(-dist_sq / (2.0 * length_scale**2))


def kernel_matrix(
    points: list[list[float]],
    length_scale: float = 1.0,
    noise_variance: float = 1e-6,
) -> list[list[float]]:
    """Build a symmetric positive-definite Gram matrix with diagonal jitter."""
    n = len(points)
    gram = [[0.0] * n for _ in range(n)]
    for i in range(n):
        gram[i][i] = 1.0 + noise_variance
        for j in range(i + 1, n):
            val = rbf_kernel(points[i], points[j], length_scale=length_scale)
            gram[i][j] = val
            gram[j][i] = val
    return gram


def trace(matrix: list[list[float]]) -> float:
    """Return the trace of a square matrix."""
    return sum(matrix[idx][idx] for idx in range(len(matrix)))
```

## Mathematical Typesetting with MathJax

MathJax 4 loads automatically whenever `math: true` is set or TeX delimiters appear in the rendered prose.[^3] Inline expressions such as the squared-exponential kernel \( k(\mathbf{x}, \mathbf{x}') = \sigma_f^2 \exp\bigl(-\|\mathbf{x} - \mathbf{x}'\|_2^2 / (2\ell^2)\bigr) \) and convergence criterion \( \|\nabla E(\mathbf{x})\|_\infty < 10^{-5}\,\mathrm{eV/\mathring{A}} \) align seamlessly with surrounding text.

The marks around a formula stay beside it as well: for every \(n \geq 1\)[^5], the \(n\)th sum (\(S_n\)) has the terms \(a_1\), \(a_2\), \(a_3\), and so on up to \(a_n\).[^4] A formula that is wider than the page scrolls in its line, and leaves room for its comma: with \(\sqrt{(x_1 - y_1)^2 + (x_2 - y_2)^2 + (x_3 - y_3)^2 + (x_4 - y_4)^2 + (x_5 - y_5)^2}\), a phone shows only a part of the distance. It leaves more room for the number of a footnote: \(\sqrt{(x_1 + y_1)^2 + (x_2 + y_2)^2 + (x_3 + y_3)^2 + (x_4 + y_4)^2 + (x_5 + y_5)^2}\)[^5], for example.

Display equations scroll safely inside narrow viewports without causing horizontal page overflow:

\[
\mathcal{L}[\psi] = \int_{\Omega} \left( \frac{\hbar^2}{2m} |\nabla \psi(\mathbf{r})|^2 + V(\mathbf{r}) |\psi(\mathbf{r})|^2 \right) \mathrm{d}^3 r
\]

Multi-line derivations use standard AMS alignment environments:

\[
\begin{aligned}
p(\mathbf{f}_* \mid X, \mathbf{y}, X_*) &= \mathcal{N}\bigl(\boldsymbol{\mu}_*, \Sigma_*\bigr), \\
\boldsymbol{\mu}_* &= K_*^{\top} \bigl(K + \sigma_n^2 I\bigr)^{-1} \mathbf{y}, \\
\Sigma_* &= K_{**} - K_*^{\top} \bigl(K + \sigma_n^2 I\bigr)^{-1} K_*.
\end{aligned}
\]

## Responsive Tables and Disclosures

Code blocks support filename headers, diff highlighting, and synced tabbed language examples:

```fortran {title="verlet.f90"}
subroutine step(x, v, a, dt)
  real, intent(inout) :: x, v
  real, intent(in) :: a, dt
  x = x + v * dt + 0.5 * a * dt * dt
end subroutine step
```

```diff {title="config.toml"}
- codefold = false
+ codefold = true
```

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

Markdown tables render through `_default/_markup/render-table.html` inside a focusable `.table-scroll` container with column alignment classes and tabular numerals. Org and Pandoc exports name their targets with a colon, and links such as the one to the [component table](#tbl:components) keep it:

<a id="tbl:components"></a>

| Component | Configuration Key | JS Required | Output Format |
| :--- | :--- | :---: | ---: |
| Full-text search | `[params.search]` | Optional | `index.json` |
| JSON Feed 1.1 | `[outputs]` | No | `feed.json` |
| Reproducible code panel | `data/post_code.toml` | Copy only | HTML |
| Citation card | Built-in (`cite-this-page`) | Copy only | `@online`, RIS |
| MathJax 4 equations | `math: true` | Optional | TeX CHTML |
| Littlefoot footnotes | `littlefoot = true` | Progressive | HTML |

Native `<details>` disclosures work out of the box for supplementary derivations, logs, or benchmark tables:

<details>
  <summary>View reproducible build checklist</summary>
  <p>Pin your Hugo Extended release, commit <code>data/post_code.toml</code> with full 40-character commit hashes, and keep <code>[markup.goldmark.renderer] unsafe = true</code> enabled for accessible HTML callouts and disclosures.</p>
</details>

<figure class="plot">

![Sample residual convergence curve](images/sample-plot.svg)

<figcaption>Sample plot figure demonstrating dark-mode ink inversion and the native lightbox original-colors toggle.</figcaption>
</figure>

## Reproducibility, Search, and Citations

Every post can bind directly to a pinned repository state and produce ready-to-use academic metadata:

- **Reproducible code checkout panel:** Look at the [code panel at the top of this article](#article-code), driven by `[theme-showcase]` in `data/post_code.toml`. It links to the pinned commit and provides one-click copyable `git switch --detach` commands.
- **Series navigation:** Posts with a `series` taxonomy display reading-order navigation at both the top and bottom of the page, and appear together under [Series](/series/).
- **Cite this page:** Open the **Cite this page** card below to copy a formatted plain citation or `@online` BibTeX entry, or to save the entry as a RIS file for EndNote, RefWorks, or Zotero. It is generated from the article's authors, title, date, and permalink.
- **Per-post bibliography drawer:** Articles with Pandoc `#refs` entries or cited DOIs such as [Doe and Rivera (2026)](#ref-doe2026workflows) collect every reference into a collapsible drawer with BibTeX, BibLaTeX, CSL-JSON, RIS, APA, and IEEE export.
- **Feeds and search:** Subscribe via [RSS](/posts/index.xml) or [JSON Feed](/feed.json), or filter all content live on the [Search](/search/) page.

## Ecosystem Integrations

The theme ships opt-in partials, shortcodes, assets, and footer badges for companion publishing tools:

- **OokCite reading lists:** Embed a shared collection with the `ookcite-collection` shortcode (or attach `ookcite: "<token>"` in front matter to auto-enrich Pandoc `#refs` bibliographies):

{{< ookcite-collection token="demo_reading_list" title="Theme Showcase Reading List" >}}

- **Meerkat adoption metrics:** Browse the build-time package rollup on the [Adoption Stats](/stats/) page, generated from `data/adoption_rollup.json` via `{{</* meerkat-rollup */>}}`.
- **Snapper semantic line breaks:** Toggle **One sentence per line** in the footer to read prose one sentence per line. The sentences are marked after the build, or found in the browser.
- **Antics, Babbler, and PDF export:** Configure `[params.antics]`, `[params.babbler]`, or `postPdf = true` in `config.toml` to enable cookieless analytics, theme-synced comments, or light/dark PDF downloads.

## References

<div id="refs" class="references csl-bib-body hanging-indent">

<div id="ref-doe2026workflows" class="csl-entry">

Doe, Jane, and Alex Rivera. 2026a. "Reproducible Scientific Workflows." *Journal of Open Tooling* 12 (3): 45--62. <https://doi.org/10.5281/zenodo.0000001>.

</div>

<div id="ref-doe2026pipelines" class="csl-entry">

---------. 2026b. *Notes on Reproducible Pipelines*. Open Science Press.

</div>

</div>

[^1]: Every interactive enhancement (copy buttons, native Popover API footnotes, full-text search, and theme toggling) degrades gracefully when JavaScript is disabled.
[^2]: The external pre-paint script (`assets/js/theme-init.ts`) runs synchronously before first paint with SHA-512 SRI (strict-CSP compatible, no `'unsafe-inline'`) so light and dark readers never see a flash of unstyled colors.
[^3]: Enabling `[markup.goldmark.extensions.passthrough]` in `config.toml` passes inline and display TeX delimiters straight through to MathJax or build-time KaTeX (`[params.math] engine = "katex"`) without requiring escaped backslashes or underscores.
[^4]: The template does this when the site is built, so it needs no script.
[^5]: A note can have more than one number. Each of them opens it, and the list at the end leads back to all of them.
