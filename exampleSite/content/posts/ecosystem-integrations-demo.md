---
title: "Ecosystem integrations demo"
date: 2026-11-15
author:
  - "Jane Doe"
tags:
  - hugo
  - ecosystems
  - accessibility
description: "Walkthrough of Snapper, OokCite, and Meerkat shortcodes using offline example data."
toc: true
postPdf: false
syndication:
  - "https://mastodon.social/@example/1134567890"
  - "https://bsky.app/profile/example.com/post/demo"
bookmark-of:
  url: "https://indieweb.org/Webmention"
  title: "IndieWeb Webmention specification"
---

This article is a **self-contained integration test** for the Hello Friend NG HZ example site (see also the [theme showcase]({{< relref "theme-showcase" >}})).
Every widget below resolves from files under `data/` or from inline shortcode bodies, so `hugo server` works completely offline.

## Readable prose with Snapper

Long paragraphs benefit from semantic line breaks: one sentence per line when the toggle is on.
Use the shortcode below to add an in-page control, or rely on the global header/footer toggle when `[params.snapper]` is enabled.

{{< sembr-toggle >}}

Scientific posts often mix narrative text with identifiers and units.
Readers using screen magnification appreciate when sentences do not sprawl across the entire viewport width.
Snapper records cut points at build time (or runs via WASM or pure-JS fallback in the browser) so toggling semantic breaks does not reflow math or code blocks.

{{< no-sembr >}}
Identifiers such as `10.5281/zenodo.0000001` and inline math like \(E = mc^2\) stay intact even when semantic breaks are enabled elsewhere.
{{< /no-sembr >}}

## Figures

A figure without an `alt` text takes it from the caption:

{{< figure src="images/sample-plot.svg" caption="The solver's residual, which falls with every step" >}}

## Citations with OokCite

### Single work card

Reference a paper or software release with explicit metadata (no network lookup required when `remote` is false):

{{< ookcite-work doi="10.5281/zenodo.0000001" title="Reproducible Scientific Workflows" authors="Jane Doe, Alex Rivera" year="2026" venue="Journal of Open Tooling" >}}
@software{doe2026workflows,
  title = {Reproducible Scientific Workflows},
  author = {Jane Doe and Alex Rivera},
  year = {2026},
  doi = {10.5281/zenodo.0000001},
  publisher = {Journal of Open Tooling}
}
{{< /ookcite-work >}}

### Embedded BibTeX block with static download

Store canonical BibTeX inside the page source for fully offline builds with a static `.bib` download:

{{< ookcite-bib id="demo-bib" label="Example citation" >}}
@software{doe2026orbital,
  title = {orbital-calc: Deterministic orbit propagation for teaching notebooks},
  author = {Jane Doe and Alex Rivera},
  year = {2026},
  version = {0.9.2},
  doi = {10.5281/zenodo.0000001},
  url = {https://orbital-calc.example.com/},
  license = {MIT}
}
{{< /ookcite-bib >}}

### Shared reading shelf

Render a zero-JS reading shelf from `data/reading_list.json`:

{{< ookcite-reading-list data="reading_list" title="Reproducible Computing Reading Shelf" headingLevel="4" >}}

## Adoption metrics with Meerkat

Project health cards read `data/project_stats.json` (schema version 2):

{{< meerkat-project data="project_stats" headingLevel="3" >}}

Contributor reach cards read `data/contributions.json`:

{{< meerkat-contributions data="contributions" headingLevel="3" >}}
