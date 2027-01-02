# Changelog

All notable changes to this project will be documented in this file. See [Conventional Commits](https://www.conventionalcommits.org/) for commit guidelines.

[Upgrading](docs/upgrading.md) says what a site may have to change for a new version.

- - -
## [v5.2.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v5.2.0..v5.2.1) - 2027-01-02
#### Bug Fixes
- (**feeds**) leave room for the focus ring on a long feed page - ([912cc2f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/912cc2f6387619f85fd173f3e8df7ae3b1a74bb3)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v5.2.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v5.1.1..v5.2.0) - 2027-01-02
#### Features
- (**check-site**) report feeds that browsers download - ([8038791](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/803879124cb35f71763371af77e959c69fb7bb39)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) show feeds as pages without XSLT - ([2c063a0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2c063a027797229eb42a8c50f79d88f4077f4503)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) tell a picture that a page gave up from a broken one - ([7727c3c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7727c3cd21e4ad6af2f2706a10899994829e5e61)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v5.1.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v5.1.0..v5.1.1) - 2027-01-01
#### Bug Fixes
- (**images**) state the height of a picture that has only a width - ([ae0a015e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ae0a015e0600f1810efa505d39a6bae326c7ddf8)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v5.1.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v5.0.0..v5.1.0) - 2027-01-01
#### Bug Fixes
- (**notes**) let readers highlight and quote what other scripts have divided - ([c569c286](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c569c286bfebe10540eb245127019944f77f114a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) show the page of the focus when Safari tells of its scroll early - ([614d6a6e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/614d6a6e98122fdf6939e829bda3e788b7346b04)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**js**) give the slow parts of the article script a task of their own - ([76ebca38](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/76ebca38af585ab70728583df65f469fbc008a17)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**upgrading**) say who has to load the script for links to lines - ([cfaff480](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cfaff4805e81e3e57d4c81cf3651a3b85bdba52a)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v5.0.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.57.0..v5.0.0) - 2027-01-01
#### Features
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**module**) end the module path in /v5 so that a site can name a release - ([d62ed99a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d62ed99a8bb46340f2b5f2c2f974ab25769d71dd)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**reader**) keep the place of the panel for device sync until its script has come - ([f1e197b3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f1e197b3b580998dfec2a72fc17dd6a1641efb40)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**highlights**) have rules for colored text only once something is colored - ([df476bde](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/df476bde9c8e3b36179daebf418432f58ed9360a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) measure the formulas after the first frame - ([4dca40da](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4dca40dabb878a5fb31bbbb46c23957addb5b254)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) read the sizes of all wide boxes before the first one changes - ([406e07e9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/406e07e97f166584e2a9454b2028c1665f19973e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**notes**) look for the text in view only when the article has a bookmark - ([7aaaac56](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7aaaac5657525185afc7e10f6c3e19b9bf77eb92)) - [@HaoZeke](https://github.com/HaoZeke)
- (**styles**) do not compute a whole article again with each change in it - ([d59d9bc2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d59d9bc24a715d2132b27275669579b54739affc)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**upgrading**) say what a site with the old module path gets - ([a9bd5435](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a9bd5435b92d9815be3787f1bd793e6c0b80e35b)) - [@HaoZeke](https://github.com/HaoZeke)
#### Continuous Integration
- (**module**) download the theme by its number on a tag - ([e1a1712b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e1a1712b09a0fd80c3fc295584ea22b9b8f86b02)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.57.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.56.1..v4.57.0) - 2027-01-01
#### Features
- (**images**) inspect a full size figure in the article or book - ([b40780ad](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b40780adfda248fc39d394f488fbb5056a48495b)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**images**) keep the navigation arrows below a panned plot in view - ([96326278](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9632627897462e18ca6f25fa7d8a2527f26731e4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lists**) restore the filter Chrome blurs before pagehide - ([67db7a64](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/67db7a64271cb811a7ecaf1c7ca798165b58f354)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep the focused control in view when Safari scrolls to it late - ([b197bed3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b197bed3be722718bfabc5fce3481816a9dfcb1b)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**upgrading**) name the new text of the picture viewer - ([7f38b0c9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7f38b0c932c69aa1ac13d79332b167e8ea4a149e)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**fonts**) say when a computer has no font for a stand-in - ([d9f420f0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d9f420f0ee2b834e35037c3df95f88dc7c635533)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) check scrolling and focus at a picture's actual size - ([8060a17d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8060a17d2fc6fc09e8e0f8dcda1fd88b4dfae2f0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lists**) cover losing focus as the browser hides a page - ([d41c7d06](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d41c7d06138f12d0e3c995927ed62a91988590f3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) read the reader page as a document under the enforced policy - ([0ac40db4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0ac40db4676dbc2c42c3185b1c7295d56cb76538)) - [@HaoZeke](https://github.com/HaoZeke)
- (**offline**) say when a Firefox cannot open a tab - ([46293986](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/46293986b7e6335909e283c55123911d1cc67287)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) enforce the blog's Trusted Types policy on the example site - ([048be522](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/048be522cc8a02eadb4bb5b751130e8ed0d440e8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) let a busy Safari scroll to the focus after some frames - ([1878996b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1878996b7b56722ee66f1997b7401da6363b39bc)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) look at a focus ring after Safari has scrolled to it - ([10da562d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/10da562db0138a31e4345ab74a430537ddd4e74c)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.56.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.56.0..v4.56.1) - 2027-01-01
#### Bug Fixes
- (**css**) match the integrity of the preloaded stylesheet - ([5d7eaa5e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5d7eaa5ee2cb1e95f4b497a5dec03a795448dae2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) place sentence breaks once the formulas have their text - ([bac2793b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bac2793b7d8fe309197f7b82fbb12c76653d2556)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) share the policy between the theme and chapter parser - ([7c9320a2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7c9320a297570f488b7631f28dca4bb32e9d2b08)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**upgrading**) say how a site enforces Trusted Types - ([dffeb70e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dffeb70e0ed5ffed21ffda8d276e558acbdbcbd6)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**math**) check sentence layout while formulas are being drawn - ([6392a614](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6392a614a216686c95d71d7b71a75622b3d52971)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) exercise the theme and chapter parser as separate bundles - ([e7718d87](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e7718d87784694d0e2007829f811dbff29300bab)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.56.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.55.1..v4.56.0) - 2027-01-01
#### Features
- (**perf,security**) bundle deferred scripts, add Trusted Types policies, and emit style preload hint - ([af5bb756](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/af5bb756875d90eeb534bfdbece5acf42f4bbafd)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.55.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/0677fe1b2b208274cbb63ec3dc881b87dbdcdf0f..v4.55.1) - 2026-12-31
#### Bug Fixes
- (**seo**) respect curated author sameAs without leaking non-rel-me social icons - ([35e1675](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/35e1675ed7e6b6509b644f317fd26234150d7666)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.55.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.54.0..v4.55.0) - 2026-12-31
#### Features
- (**agent-webmcp**) add Agent Skills v0.2.0, WebMCP, FAIR Signposting, Zotero RDFa, and prerender - ([6df569c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6df569cfc34095760e5e65fb7e8ff014df9f95b1)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.54.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/12a9ab6c8f14aa29d80c8693b4953931ff7f8c9c..v4.54.0) - 2026-12-31
#### Features
- (**discovery**) emit .well-known/agent-skills/index.json with SHA-256 digests - ([12a9ab6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/12a9ab6c8f14aa29d80c8693b4953931ff7f8c9c)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.53.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/b151db51e1ec4efdc9d638434dec14e95c54c21a..v4.53.1) - 2026-12-31
#### Bug Fixes
- (**tags**) name the archive in link previews and show the latest titles - ([b151db5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b151db51e1ec4efdc9d638434dec14e95c54c21a)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.53.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.52.0..v4.53.0) - 2026-12-30
#### Features
- (**antics**) let a visitor turn the count off in the footer - ([f346fce](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f346fce1d18dda4c70955ac157e824ce8d620156)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.52.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/5830f98cfd04c032692075e05c93ad6e46e93e1e..v4.52.0) - 2026-12-30
#### Features
- (**babbler**) add selection quote bridge and margin comment markers - ([012c69f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/012c69f2d5b9103b4c117fcb4c4c1e81796887f8)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.51.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/62a71b408deef8e82e7c1e9eba58142fcd997893..v4.51.0) - 2026-12-30
#### Features
- (**run-code**) capture Pyodide SVG/HTML outputs and export PEP 723 / .ipynb - ([0570de0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0570de02c076504d351ccfc35e7cd797c050f19b)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.50.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/464bd5f089a3caea041558089ab3a15ed48a7fab..v4.50.0) - 2026-12-30
#### Features
- (**bibliography**) add per-post bibliography drawer and cross-post citation graph - ([d6dc0b1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d6dc0b12e72dcb0c65e1cdb627087313a8e875d5)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.49.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/58c615953d8e14fafa05892b1b31711e2347269b..v4.49.0) - 2026-12-30
#### Features
- (**article-reading**) add standalone highlights, bookmarks, margin notes, PKM exports, and sync - ([8bdb9f2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8bdb9f256cb0b1dbe4eaa163b1f6e14d05074bd7)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.48.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/97b68cbf0513671c96cf49192ddf3465f6bdca6a..v4.48.0) - 2026-12-30
#### Features
- (**previews**) add blog cross-reference popovers and jump-back chip - ([b381210](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b381210167eb70344e2fa018042e6c6319258d9e)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.47.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/97029ac49d9af66746f18b5a07403425a028210c..v4.47.0) - 2026-12-30
#### Features
- (**reader**) publish OPDS 2.0 catalog (/read/opds.json) - ([2dc84c4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2dc84c4364a95643bc0a0edd9be23df730653411)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.46.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/43132f36811074c6692ca6edc5a563cca56e372f..v4.46.0) - 2026-12-29
#### Features
- (**css**) bundle article-reading and opt-in local customCSS into one stylesheet - ([5ee0fef](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5ee0fef9b045bcacd69a807087bac99de1ddd8cb)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**article-reading**) place reader typography overrides outside cascade layers - ([630dab3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/630dab379b33f5eea84257f9c51f3fd2ab161976)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.45.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/633a2ea2cfe4981fc903d7d798fff917e3d5ea93..v4.45.1) - 2026-12-29
#### Bug Fixes
- (**epub**) satisfy WCAG AA contrast, OPF xml:lang, endnote semantics, and non-empty table headers - ([81630ec](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/81630ecd453d9745e50661c890b604609bfe3727)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) prevent display-equation paragraphs from capturing vertical wheel scroll - ([72a2b18](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/72a2b18a5838b269138191cadbea26a31234a5b5)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.45.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/6cc131c4d9645896627439d02b65f537cd02e5e2..v4.45.0) - 2026-12-29
#### Features
- (**reader-sync**) add open pluggable ReaderSyncAdapter contract and v2 UI hooks - ([67df089](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/67df089bcce1530334f48cddf7604b2087e66dbe)) - [@HaoZeke](https://github.com/HaoZeke)
- (**run-code**) add opt-in self-hosted Pyodide worker for runnable Python blocks - ([736d4b6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/736d4b6821fc42751b60d48b96f010886f9d8a76)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.44.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/5f2aadc2bf38430edf2d1914484e43220626b8f0..v4.44.0) - 2026-12-29
#### Features
- (**blog**) add article reading-comfort toolbar and standalone Read Aloud - ([deb0fb9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/deb0fb973d3b49642d91aeca6fc1129f8290e74f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**blog**) add code download button, line-range permalinks, and unified export menu - ([82c9c23](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/82c9c2364cc4be5450b942240209d8805a35d36d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add cross-reference popovers and Obsidian, Readwise, and W3C note exports - ([3e1c416](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3e1c41649edf97be7df3f88a5902823c9434eac0)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.43.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/fed7face9fbecd0fac0925f930671a40330d15ac..v4.43.0) - 2026-12-29
#### Features
- (**blog**) add selection toolbar for Text Fragment permalinks and quoted citations - ([dcb01d7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dcb01d72f79fa78b86f1f8b10887413fc5b6fa50)) - [@HaoZeke](https://github.com/HaoZeke)
- (**citations**) add Pandoc bibliography back-links and touch preview popovers - ([cca8c5a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cca8c5a94500804322cff58db5f1185049fcfc45)) - [@HaoZeke](https://github.com/HaoZeke)
- (**epub**) emit factual Accessibility 1.1 metadata and DPUB-ARIA roles - ([32e24d5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/32e24d513c9db529628761d7daead37bea22d6ca)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) add Copy TeX controls on pre-rendered and live display formulas - ([277233c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/277233c1992c1f3dc8b15ee8b9bb4e974442af7c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader-sync**) accept RFC 9110 strong ETags and explicit HTTPS endpoints - ([1aca6cf](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1aca6cf68501b20ac1ae2c8bc18ca60f9b6341e6)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scholarly**) emit JSON-LD citations, ScholarlyArticle typing, citation_abstract, and COinS - ([337e185](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/337e1850d28b3635cc554461067443e74c385307)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**reader**) hide empty footer bar on failed book state - ([558cd08](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/558cd0827dc99f9174798aa786cd9aff6824a601)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**features**) document scholarly metadata, Copy TeX, citation back-links, selection quotes, and EPUB accessibility - ([714cfca](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/714cfcad28cf9285b6f32aa49556559267122d60)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.42.5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.42.4..v4.42.5) - 2026-12-29
#### Bug Fixes
- (**citations**) distinguish articles with the same short title and year - ([cfc1cf7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cfc1cf7de10834d15d4e22673e0a3496ee4a6d89)) - [@HaoZeke](https://github.com/HaoZeke)
- (**epub**) include the dark drawing with its light fallback - ([0e077b0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0e077b0f53f83a5cde20646e21f450c074d79624)) - [@HaoZeke](https://github.com/HaoZeke)
- (**epub**) keep site styles out and declare the type of each dark drawing - ([d0ef938](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d0ef938e89ab29f3ae2a73925c41ff1f85e1d2e9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**figures**) keep caption links inline and reserve zoom for the image - ([2e8780e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2e8780ef39a246ecffda89268c4af3c0de10a083)) - [@HaoZeke](https://github.com/HaoZeke)
- (**figures**) separate source credits in enlarged captions - ([01c24ec](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/01c24ec653c2c96ca4f29fa2f3fb014a7dd7a72c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**offline**) save the home logo with the selected book - ([45372a2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/45372a21fe84d21229874815f4698ebe11340d89)) - [@HaoZeke](https://github.com/HaoZeke)
- (**offline**) serve a saved PNG as a file and as an image - ([2e13a04](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2e13a0437028c791316ababccea0cafcdb948c16)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) download the saved drawing without a second network request - ([adacc7f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/adacc7f8e46f898eb82844cff6555669307ff318)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) follow the page colour for plots and their full-size links - ([d01cce3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d01cce3daffb978cea648779e876dc35e80a3504)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep the focused shelf result in view - ([2c8e966](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2c8e966523d45fd3c2bb0ca681fbb4df63cde52b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) save both PNG downloads with the chapter - ([032e85f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/032e85f5820f9629e8fd8bffc2a184c072d5d8bc)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) select the PNG when the caption itself holds the links - ([e8fac80](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e8fac8015c1f4e67814cd3f828cd2b26dc3c61e3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) use the light drawing when printing a dark chapter - ([2c1233f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2c1233ff393c6104af282737b2c407e83fe8cd71)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**reader**) keep the spacer and a linked picture in one flex column - ([d0b15b8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d0b15b86abdd2ac7275ab8358dd14e0d7443053f)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.42.4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.42.3..v4.42.4) - 2026-12-28
#### Performance
- (**reader**) isolate paged MathJax typesetting and chrome layout containment - ([a137fa8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a137fa8a63d9c29f89256a9343841ef3d4a36f11)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.42.3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.42.2..v4.42.3) - 2026-12-28
#### Performance
- (**reader**) eliminate redundant paged relayouts, image refreshes, and per-sentence scans - ([46281bb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/46281bb57e100863731ecbeedab5a69bf2250f3d)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.42.2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.42.1..v4.42.2) - 2026-12-28
#### Performance
- (**reader**) exclude /read/* from speculation rules and observe single wrap container - ([f31eac0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f31eac0e14b4667010cca847d7094dc422c2906a)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.42.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.42.0..v4.42.1) - 2026-12-28
#### Performance
- (**reader**) batch code-wrap layout reads and remove root :has() selectors - ([bafc93f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bafc93fc157230b34fdfda5e7541b82881e00c48)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.42.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.41.0..v4.42.0) - 2026-12-28
#### Features
- (**reader**) add Media Session controls and sleep timer for Read Aloud - ([aeb7275](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/aeb727513fe3ac8969642d2efa38e914828152cc)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add notes search, deletion tombstones, and Markdown download - ([1129bd8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1129bd8faa2c7c69db95ec6528295cfa361a433d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add shelf filters, sort, annotation badges, and offline book caching - ([deffc55](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/deffc55fabfc43d811fa140ce26d5fa2b416807c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add whole-book clean print and PDF view - ([29f863e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/29f863eef11d97718d815ca94a617e26a695acec)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) add browser tests and docs for wave-2 round D features - ([148c32e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/148c32e4338dbbfba3441f7c52d4d27eb26183d5)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.41.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.40.0..v4.41.0) - 2026-12-28
#### Features
- (**reader**) add column layout, paragraph spacing, and focus ruler - ([08fd6e9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/08fd6e9f54775fbbad4cdf4427427c6f1c43e619)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add distraction-free immersion mode and fullscreen toggle - ([c647ae7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c647ae7edf68b2bc27e920f8d803a4eda47f6633)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add figures, tables, code, and equations tabs to contents - ([1dcf9bd](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1dcf9bd6fc566ccf0c024c5789f91960add38a7b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add jump-back navigation chip after non-linear jumps - ([5a1fd76](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5a1fd76a6a0fa5312fd4f1c1cf6a2a38ca37c554)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) add browser tests and docs for wave-2 reader features - ([e6bb6d2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e6bb6d2b405cdc783af9963bbc1a4b2eb2cbad70)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.40.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.39.0..v4.40.0) - 2026-12-28
#### Features
- (**article**) add code wrap toggle, citation exports, heading copy, and print URLs - ([4cbab27](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4cbab270b1bc4bf3cb71677f063f09a221c544b0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**perf**) add opt-in SpeculationRules output format and site checks - ([6941ac3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6941ac33f0ea1ef80e3dbb190abab09e2f7e64d2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**pwa**) add configurable WebManifest output format and manifest validation - ([961735c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/961735c3a255f2efc3ead0f68364d8f1287da430)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) keep command palette available alongside DocSearch - ([e0b2322](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e0b23225cca2a7a0e1c4e725f3c513479a6a8940)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**footnotes**) cancel pending hover open on scroll and dismiss unpinned hover on focusin - ([af1ecf2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/af1ecf2c5da707284be7ed5a99ecd3b41053295f)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- document SpeculationRules, WebManifest, article tools, and DocSearch palette parity - ([d048ba7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d048ba7283f79b0d41bfdfc0eb50281c0aa1824d)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.39.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.38.5..v4.39.0) - 2026-12-28
#### Features
- (**feeds**) add RFC 4287 Atom 1.0 output format, hub publishing, and site checks - ([9473feb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9473feb15e60b5989c22ed4177eb4c1c5ed6e899)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) add opt-in LCP fetchpriority=high hint for first inline article image - ([5bf585f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5bf585f587eea733e9e96b2249f2daf734939664)) - [@HaoZeke](https://github.com/HaoZeke)
- (**meta**) emit fediverse:creator, Highwire Press citation_*, and rich Schema.org JSON-LD - ([e14e104](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e14e10479f281b9ac77309b0f2121a6780ccd1a7)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**reader**) guard MathJax dynamic font loads across rapid chapter changes and navigation - ([63d99ce](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/63d99ce8b2ac89907bb37c740c17ace0d456f1f5)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**upgrading**) document v4.39 Atom feeds, scholarly metadata, and LCP priority - ([f915180](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f915180f269b5f7e2b966c9786ef0b935a1d7613)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**site**) verify scholarly metadata, rich JSON-LD, Atom 1.0, and LCP image priority - ([7c1716e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7c1716e0240fa9fbeb3c97bf4ab004786bf42301)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.38.5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.38.4..v4.38.5) - 2026-12-28
#### Bug Fixes
- (**reader**) announce page, bookmark and search changes in full - ([73fb00a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/73fb00a1945ad4b4a4a9a93806b79f44941ca67a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep the first tap after a page swipe - ([15b8f64](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/15b8f64fab15f40637f635a40186ce03f0b78f60)) - [@HaoZeke](https://github.com/HaoZeke)
#### Continuous Integration
- (**reader**) trigger screen reader workflow manually via workflow_dispatch - ([e62f82a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e62f82a382f1ccbb627a771c7ae5f503ceeddeb5)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**mobile**) require a single tap to open options after a page swipe - ([201f83b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/201f83ba8400d1dc99b000bf1127bfd873668100)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) check the last page and isolate the change in font width - ([bf80682](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bf80682bb88800964cf84f3a02e8bfa8c30a0d43)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) listen to the example book in VoiceOver and NVDA - ([a1e699b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a1e699b8d4c6294c93afd11bdeb10bc55baf337c)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.38.4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.38.3..v4.38.4) - 2026-12-28
#### Bug Fixes
- (**reader**) add layout containment to unclipped iOS WebKit pages - ([f918ef8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f918ef81829f28febca0406cee020b889ba4b1a5)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.38.3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.38.2..v4.38.3) - 2026-12-28
#### Bug Fixes
- (**reader**) unclip iOS WebKit touch pages so split paragraphs keep selection handles - ([bcdc09b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bcdc09bc5ee9d27bf744f2140679bfd839fb535d)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.38.2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.38.1..v4.38.2) - 2026-12-28
#### Bug Fixes
- (**reader**) skip prose block tabindex focus on touch so iOS Safari keeps selection handles - ([6648cee](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6648cee7d89088c6977a6c8aae86b1f7cff34bb6)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**mobile**) retry landscape options tap and record target block focus state - ([2326cec](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2326cec01bc1e77d7f97871b68c107ba9fcc972a)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.38.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.38.0..v4.38.1) - 2026-12-28
#### Bug Fixes
- (**reader**) pin Android touch-selection scroll and detect iOS viewport keyboard offset - ([c744210](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c74421052a86ef833410c36c70a87676febad5e2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep mobile overlays, touch marker, and selection gestures inside viewport - ([9a95eaa](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9a95eaa5204519376f82c15af2aee99e8619985e)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) document mobile Safari and Android Chrome verification workflow - ([caaf535](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/caaf5353e500e192e06a17c4de625f1a85c63c83)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) wait for iOS Simulator Safari remote debugger on startup - ([694882d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/694882dd84b386c21f955fa29b8660939468016a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add iOS Safari and Android Chrome mobile protocol - ([1ad62e4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1ad62e4ff97da24f794687be79efb79ad8f9dc8f)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.38.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.37.1..v4.38.0) - 2026-12-28
#### Features
- (**reader**) pair devices from the bookshelf by code or QR - ([462b8d4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/462b8d46a64ceb439b8ee07afeb9e19ac6accdd0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) pair an existing shelf without replacing local exports - ([b03e088](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b03e0887d4e3dfb25d5396809c137d4046a78e5a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep an encrypted reading record on the site - ([0ec1f39](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0ec1f39d7908add4d5b75e01ddacfb8c5a891e4e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) merge offline notes and reviews across devices - ([e2ab265](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e2ab265ea15e0c6978ef292fdabb78bf6d7b35bd)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**reader**) keep closed pairing controls out of the tab order - ([df9d78b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/df9d78b674b61b64a0269509a153773b03c6a0d2)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**reader**) reuse unchanged reading data between checks - ([4b18725](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4b18725475fcf68be807bc84c87459924f287ef3)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) explain pairing, expiry and local backups - ([9957a64](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9957a64706ff1b8ffd05aff6af05af7c5aa62ffe)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) keep the place reached in a second tab - ([0f0b65c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0f0b65c0b3fc4fcd61f61ff78fb29348a9cdc4c9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) scan the pairing image and reconnect three devices - ([676484b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/676484b50a322005901a2986dc085f7a7b8f9689)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.37.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.37.0..v4.37.1) - 2026-12-27
#### Bug Fixes
- (**reader**) refresh paged layout when view resizes before a jump or voice open - ([8d3a109](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8d3a109ca6a02992ca678002cc536d59b6d5a974)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.37.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.36.1..v4.37.0) - 2026-12-27
#### Features
- (**i18n**) localize all script-written texts via non-executable JSON catalog - ([ae5da92](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ae5da9210e75efb3fdd1ce5424e5477f436dec9a)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**upgrading**) document script i18n catalog for v4.37 - ([692be6a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/692be6a15eb0ef5001b5fce699247121e026901c)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.36.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.36.0..v4.36.1) - 2026-12-28
#### Bug Fixes
- (**reader**) keep speech controls readable on narrow screens - ([33b9bea](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/33b9bea5e5365b0266cd3801f73da8f2b2908967)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) leave room for the voice name on a narrow phone - ([2e0595c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2e0595cfba3290dada55388f766c529be7b6b08b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep long voice names from widening the page - ([6ed4487](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6ed4487b638d8ce323bd28df6c1e4b51ac6ccf86)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) explain the two rows and the browser history check - ([6af9eba](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6af9ebaa5c07a7b6b79587b9d83234564e95dd57)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.36.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.35.0..v4.36.0) - 2026-12-27
#### Features
- (**reader**) add global search across all books on the shelf - ([64a65f1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/64a65f1deb42749a06cbea2033485a7c6aefdb82)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.35.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.34.0..v4.35.0) - 2026-12-27
#### Features
- (**reader**) add Wiktionary lookup link for a single selected word - ([068e330](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/068e33096672009459fcc4c9c76832fc2a095fa2)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- (**typescript**) raise job timeouts for expanded reader browser suite - ([7f756a7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7f756a7ca3b06287d408fd397b9b246553bfed7f)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.34.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.33.0..v4.34.0) - 2026-12-27
#### Features
- (**reader**) show adaptive reading time left in chapter and book - ([0da192d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0da192d39afe9a3a4819f405cf17f35473d93b1a)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.33.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.32.0..v4.33.0) - 2026-12-27
#### Features
- (**reader**) add FSRS-6 flashcards and spaced-repetition review - ([4ca60fd](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4ca60fd56c2a5ad732fd2eb6143235ae99f8d93a)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.32.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.31.0..v4.32.0) - 2026-12-27
#### Features
- (**reader**) add direct quote links, copy with source, and #notes sharing - ([8c53b3c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8c53b3c4c65467d4a43b20fc41debdfa3a4e8870)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.31.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.30.0..v4.31.0) - 2026-12-27
#### Features
- (**reader**) add four highlight colors with custom names and filtering - ([9b41566](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9b4156616c3b2b189f99d2f3ee8fdc292ca22993)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**reader**) inherit chosen reader font inside footnote popovers - ([f813818](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f81381832df0968959a1388eda9f8fc0624d186b)) - [@HaoZeke](https://github.com/HaoZeke)

- - -
## [v4.30.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.29.1..v4.30.0) - 2026-12-27
#### Features
- (**reader**) offer a font for low vision and one for dyslexia - ([bd08d24](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bd08d247fe10937be89e8dc9fae254e3fcd732a7)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) offer sepia pages, and pages with a high contrast - ([7e66f25](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7e66f25f5edbd5132ac9f2988147a4e3b4b1c9a4)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**focus**) show the whole ring on the other pages too - ([00cffe8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/00cffe891b172dd8ecefb6d07e42aa68035e58e2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) show the whole ring around what has the focus - ([3efc443](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3efc443ed3b3187d2a1918036492559de4e94926)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep all buttons of the bar in a very narrow window - ([960096d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/960096d48fdb6878b04ecd27a08a2c48485be29e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**series**) let the series list below a post keep its own height - ([eb94dee](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/eb94dee95b2048c1cd491025def8a7913e6731db)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.29.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.29.0..v4.29.1) - 2026-12-27
#### Bug Fixes
- (**links**) distinguish the site from addresses that contain its name - ([d736782](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d736782d1e6f77ca0225080bb43c6e0d7c23572e)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.29.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.28.1..v4.29.0) - 2026-12-27
#### Features
- (**antics**) distinguish chapter opens from changes of reading format - ([ba4ee73](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ba4ee73313bdfab2b39ffbe2e8e6638d47cb8400)) - [@HaoZeke](https://github.com/HaoZeke)
- (**series**) open the current chapter from the top of each post - ([2e6c3ab](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2e6c3abb74d22bbc3d5c1d1307a2ccae97a659d9)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.28.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.28.0..v4.28.1) - 2026-12-27
#### Bug Fixes
- (**feeds**) keep articles released together in reading order - ([9e38871](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9e388717fe27ca1af9716ef00630eb308a696040)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.28.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.27.1..v4.28.0) - 2026-12-26
#### Features
- (**comments**) let the comments of Babbler wait for the reader - ([2226bc1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2226bc148703e666dc2ba6daccb58dc3768f68cf)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**code**) give a folded listing the width of the open one - ([6fb9f6d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6fb9f6dc5a18663939d86062371db620b85ca2a9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**code**) indent a line of code with a tab, also behind a number of one digit - ([d1a68ed](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d1a68eda8b170a7c5ac22f9b8da3e06120a1cc77)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) state the size of pictures in static/ - ([3b8c1a2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3b8c1a25ccdfd8a4a2b1f0f79e333b5f74b7d4aa)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) let Safari 18 find words in footnotes, comments and webmentions - ([268b260](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/268b26074375bcf44a0ec383c315378c85ea94b3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**theme**) give the bars of the browser the color of the header again - ([b66fab5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b66fab56b0b80e50d13455ce3aec3767b1f63067)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**code**) leave out the words of listings that are far from the view - ([89d3b0c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/89d3b0c97f1d6742343b98e2df05afe069d9193c)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**ookcite**) share the code that waits until the reader is near - ([b87d11d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b87d11d9ea9c61e9194871cfe96d4c76b1f748cb)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) keep other hosts away from Firefox and WebKit with a proxy - ([946fb20](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/946fb209cec797d4bbc79fe215f149bf57cbc3a6)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.27.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.27.0..v4.27.1) - 2026-12-26
#### Bug Fixes
- (**a11y**) show the ring of the focus in Safari only after a key - ([5867089](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/586708933e30cc7c70bac958ede5c39b1070c5f0)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) do not count what a policy only reports - ([e10db7b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e10db7b1c8c70eca7110d3fa0966608caf43c514)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) look for joined words only within a line - ([062a261](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/062a261683301e1538543b9d51f9474886d2bf53)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) look for folded words where they stand in their line - ([e0983cf](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e0983cf6f4c003dea640568425f494c84b9415f1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) judge the page of a found word once the browser has told of it - ([390db8a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/390db8a58f7217d252abdb3ed0ca8db56d6bb1e8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) do not take a parted paragraph or an indented quote for a mistake - ([2648d3e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2648d3eb1a94d9e462788a6838ce74b6e74138b9)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- (**browser**) open a site that is online in a job of its own, in three engines - ([3efe50b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3efe50bfefc92a5469f19aa4b523a16f3aa5a3cb)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.27.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.26.0..v4.27.0) - 2026-12-26
#### Features
- (**reader**) offer more space between letters - ([d67ac38](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d67ac3889a1159757148e5e50433b3fc08f907dd)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) say when the browser can delete the notes - ([43c3b08](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/43c3b085e9727d2078a6af193d5a95c8cd725266)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) say at which match of the search the reader is - ([6edf949](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6edf9497d606bfdd14d9a285e25a1993db08840f)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**a11y**) put the link to a heading beside it, not in it - ([bfd8379](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bfd83791d968489a146b8f77008b7bfd0e094b9d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y**) give the focus back after Escape when a screen reader has taken it - ([c36687f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c36687fe16606451301fbc8e8e032a6e4fd268ad)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y**) let a screen reader read on at the number of a footnote - ([e9e8550](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e9e85507509f7f7d6c3f74ee8af9b2c0e58a09eb)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y**) let the focus come back from what opens over a footnote - ([b870b31](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b870b318cb3a41ff254c9eb93c6624d5cbb5419b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y**) keep a footnote closed after Escape - ([b0b2dac](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b0b2dac08c08f936e6811ecc825408b52815c782)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) let a screen reader read on when a book has opened - ([46c3037](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/46c30379e3a0ba7583c51ec5ee7c76fed3bcf2a8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep to the page that a screen reader reads - ([50bf14c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/50bf14cef22529ebc4544518c2e34a417135ae75)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) let Safari find what begins a page - ([48c40d5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/48c40d558e1cf411a6d083b3f12b5423b9f72b6e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) show the words that Safari has found but not scrolled to - ([a81811a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a81811a0cb00a880663aa647ef46a4e7c12ba340)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) let the focus go along with the reader - ([28c28e8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/28c28e89a258291cd77f82c4dd94e030301c46e4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) say what the buttons below the text lead to - ([9fbec55](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9fbec5599d879fe3a38312c2d81bf1ac7f7d3bea)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) go on in the text where a panel has led to - ([dcbb88f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dcbb88f937dea59163155dc410d375ff4b865c7d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) read the book and its chapter as two names - ([68b1db8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/68b1db8cde72e68dacc79e94288c470d47c69c03)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) go by the words that the browser has found last - ([c4db20e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c4db20e7b0bb804e374d1e4a2884929dc9f7052e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) stay on the page when a footnote opens over it - ([bdf707a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bdf707aaf8d9aca48a3e3405d12c80d66d04cb8e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) leave a click in a footnote to the footnote - ([fe0e6f0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fe0e6f0584875785b96cc3b0bf31763c019a89c8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) move the focus into the menu when it opens - ([48645ef](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/48645efe16fbc63594ff905f9ee7acca45a6128b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) stay on a page that begins with the rest of a formula - ([09d041f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/09d041fcb4d6c541eaa04cc566970d68b680c374)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) describe the space between letters, and what Safari deletes - ([218966f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/218966f35691e97ccc0dbc288e5e7634252ae346)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) say where the focus goes - ([57c73ac](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/57c73acbc661a1b29b3388a57e364de44152fa1e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) say where the focus goes when a footnote closes - ([c82e529](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c82e529d8aed94c35b5d940ab613bb6c2a94b97b)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) name the files that a page waits for when it does not load - ([cddb8ab](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cddb8ab5a4975a2636581967852c52a0e058382f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) read letters that stand apart, and look for the warning in every browser - ([5e6f69c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5e6f69c0cf8db68e869cd341a7106842682b209c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) follow the focus from page to page and back from the panels - ([ea92cc2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ea92cc2c1efe00515aa87ba0ac01176a4f6deaf9)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.26.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.25.0..v4.26.0) - 2026-12-25
#### Features
- (**lib**) read a file of a whole archive, and write an archive with one file - ([a77d709](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a77d709153e28566f05e1c9593f1af3c0b3407cd)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lib**) give a thing a name that is the same everywhere - ([5c1f71d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5c1f71d5c73fbaaa69bc837f5a1c90aea3eb0e76)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep where the chapters are in the file of a book - ([ea5f551](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ea5f551e571f0789ce1dd00cf4cc902ccf404675)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) describe a place of a book as other programs do, and find it - ([f4fcc29](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f4fcc29d4764b356277a64cd61a0a4dbbb75d000)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add marks from elsewhere to those of a book - ([a5c1fee](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a5c1fee3ef7c533187a87709916ddd354e493406)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) write and read notes in the form of the W3C - ([f339f11](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f339f11403d100772b34e60094171c32e46effb5)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) take the notes and the place in a book to another device - ([df15c01](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/df15c013e268db2e10b40106186f4130763bbdd0)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**lib**) read an archive without files to its end - ([0f8d55a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0f8d55aa56faece6cacdbf7054efbdf8b83fa0b0)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) describe the file that takes the notes to another device - ([9483a21](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9483a2126f7a8339d3cf556b859cb4ea0e9989d4)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) save and open a file, and answer what a page asks - ([27b0670](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/27b0670b1e3b53600a86d1b5a985869c4c13dd5b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) divide the tests of the reader into three files - ([c330404](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c3304041d3f4987754e869eec60b844043daaad1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) cover the file that takes the notes to another device - ([5de8b9b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5de8b9b10fbb0e0dab24e7b8018fbb8f3c9b77ef)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) take the notes and the place from one tab to others in every browser - ([a701486](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a701486e5915a26e840a12ea4cc74d584f743939)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.25.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.24.0..v4.25.0) - 2026-12-25
#### Features
- (**citation**) save the citation of a page as a RIS file - ([288311c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/288311c88afe515711b49b13951f9a75d603b94d)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**code**) make code that is only indented a stop for the keyboard - ([4325008](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/432500853f1e1f0832b3ef731b90383fa4fc7f80)) - [@HaoZeke](https://github.com/HaoZeke)
- (**footnotes**) underline the links from the notes back to the text - ([0112ce6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0112ce611274d54cc10d6e2bb596521d68872781)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) give a picture of full width the shape that it has - ([4c95a5a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4c95a5a4ed2db7b275bf8d5cbb30754dfa896ec1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**names**) let the names of links have the words that are on them - ([bef4f02](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bef4f0217923bd082079d7147e6cf80fc49c5597)) - [@HaoZeke](https://github.com/HaoZeke)
- (**packages**) use elements for the rows that can be items of a list - ([3554ca7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3554ca7715eff5d0d001885812115aad1a22fa6e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**pages**) keep a page for the Back button that is left with a text field in focus - ([e9dc0db](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e9dc0dbe043d42a87bfe27bc9d867d993569523b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**post-code**) give the box with the commands a role that can have a name - ([7100874](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7100874ce6209051e88b3e5fdad01ea4367b59b3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) give the links to a book an address before it opens - ([7d6923f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7d6923fe574b935f5122391c94578dcd812b8e2f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep the switch for the dark theme out of the browser's memory by its form - ([ecd71e3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ecd71e322138832b144c89801e556d67b67348a0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) give marked words the color of the text - ([a49a517](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a49a5174d964e225b766eb2a56a1261c981104fc)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) let Escape close the command palette while it has words - ([cb267d7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cb267d72bd9d118a7aaf1174c77df8e816024819)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**fonts**) load only the signs of the second font for text for an arrow - ([568be25](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/568be25c63adc1d4f1c3cb2d9d65c0bc74886ef3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lists**) set the count of a year and the introduction of the packages in the font of the text - ([0274630](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0274630211155ce87565371cda4b7a45f749ccd9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) connect to Algolia when a reader searches - ([f6d37b0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f6d37b0471f955646e78a0ea4368d75401463181)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) read the packed data files with capnp-ts 0.2.5 - ([79df3cb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/79df3cb3bb002a99ca606dcf7a0b46557778d189)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**upgrading**) what to copy again for version 4.25 - ([02a46c3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/02a46c3366d8007d1dc47f300b9b0d9e781dfc9c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**upgrading**) the fonts of lists and signs in version 4.25 - ([627e6e3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/627e6e32d74a937dce72cc68adfb354d7087dcb5)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) check the pages, the dialogs and the reader with axe-core - ([3304796](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/330479690a440e4bd3cc458861c17bfcc9b3c0a9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) let each test of the steady pages run by its name - ([4172a9e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4172a9ef71fdfd74654ad2dc113eb5cb6b8cbfa7)) - [@HaoZeke](https://github.com/HaoZeke)
- (**html**) read the HTML of both example sites with the Nu Html Checker - ([f97bf1f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f97bf1f7181ed21e8745803376fc5bf3733ab125)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.24.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.23.2..v4.24.0) - 2026-12-25
#### Features
- (**feeds**) extend a short JSON feed summary past the first heading - ([9838695](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9838695c83950fcce389ef6ff252a21a5ceeeed6)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) send a quotation at the top of an article as a paragraph - ([1517e88](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1517e88402b514d5fd4b26045331942085dcf47f)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**seo**) keep unclosed blocks out of page descriptions - ([e85db3b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e85db3b5f723bc97001688f5dbe4b582a5d0610f)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.23.2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.23.1..v4.23.2) - 2026-12-25
#### Bug Fixes
- (**covers**) draw the signs of a title so that they can be seen - ([768e304](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/768e304850fd4febb7ea4e28263f469d6436735e)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.23.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.23.0..v4.23.1) - 2026-12-25
#### Bug Fixes
- (**feeds**) give an RSS entry the description of its article - ([77decf9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/77decf91100f250330d6e58ddf0324df5c44c153)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.23.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.22.4..v4.23.0) - 2026-12-25
#### Features
- (**covers**) draw the covers of the books - ([86b47bb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/86b47bbd5d51bc90bc76684cf709811829791f08)) - [@HaoZeke](https://github.com/HaoZeke)
- (**epub**) put the cover into the book - ([8acc538](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8acc538cecc4317dc6f30677fbfaf9e10c17a972)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) show the covers on the shelf - ([633a1d5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/633a1d5c273891a9bc3878f13f664a41159dab6d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**series**) show the cover of a book - ([8b80d9c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8b80d9c663fdf8b76e07964a72102e302a2baa77)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**reader**) keep long words whole in the titles below the covers - ([cd7cd9e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cd7cd9ed4979fad6dee0e07724586e6f3bfd014f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) name a package with a scope in full - ([dc32d93](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dc32d93bebafd3c15938e4c965fddcf0d626134b)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**covers**) say how a site gets covers for its books - ([69fba9d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/69fba9d2b96c3060f01a30061d973d962344671f)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**covers**) look at the covers in the browsers - ([6c1e59f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6c1e59f255f726addbc47aeacfe7f8f9a1b1e357)) - [@HaoZeke](https://github.com/HaoZeke)
- (**covers**) ask for a caption and a line in the guide for each drawing - ([6138d90](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6138d90255f6022483ea1ead823d7f406738cb47)) - [@HaoZeke](https://github.com/HaoZeke)
- (**covers**) compare each drawing with its checksum - ([d707d75](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d707d75bee6656f7c4f8987130eb1fd9fd13eb47)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) try a figure only where its heading moves - ([6671fd7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6671fd7e6b428cb4b6a7032afcf1ac5f98505f73)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) put a figure where Safari 17 parted it from its caption - ([9e398b0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9e398b0c1dfdae95ca2f4aca6f6f035efa9de173)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- (**reader**) give the file with the tests of the reader six minutes - ([2b83615](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2b83615c1581dc43c9ec31252096f2bfce69f141)) - [@HaoZeke](https://github.com/HaoZeke)
- ask for a text on every picture of the example site - ([a4a67ad](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a4a67adf45321b63a6ecf94ebf31633b59e86750)) - [@HaoZeke](https://github.com/HaoZeke)
- draw the covers for the books of the example site - ([537c4b4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/537c4b495dcd34297e3903f6a30d0e9e8aacacfa)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.22.4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.22.3..v4.22.4) - 2026-12-25
#### Bug Fixes
- (**epub**) give the book of a series the description of its page - ([f481fc3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f481fc3a776692a9746bba111ab4f1194c32b1b2)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**epub**) find the page of a series apart from reading it - ([9fbf173](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9fbf17345a5aaedc6e22915167a7e92e0a711aba)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.22.3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.22.2..v4.22.3) - 2026-12-25
#### Bug Fixes
- (**reader**) keep a figure whole when a heading above it moves it - ([75730b4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/75730b49364ae571c82aad305a6739e3aad57601)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) leave closed folds out when the pages are counted - ([757a08f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/757a08f396252002a9eb7acc0bac178670dc8b48)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) lay a chapter out afresh when its pages have another size - ([412adbc](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/412adbcc821962bc4d65a8c7571b244d8bd77ea2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep a picture whole that is the first thing in its box - ([61bde12](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/61bde12c3550fb9f0befd370994b675c090a2e03)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep the last letters of a line with long code on the page - ([26ced98](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/26ced98c091a7b9725fa949e6cce1f21b328e524)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep headings at one height at the top of a page - ([c057162](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c057162a39753dd39447d97cdfe9040591ef3808)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) renew the styles of a chapter when its letters change - ([7d128c1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7d128c1aec04162898a999029402828f30d796cd)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) let long quotes and figures go on in the next column - ([bf1d8e8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bf1d8e8d414b91507a884e08e0b7da6232f38c42)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) say which boxes stay in one piece - ([6d028b3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6d028b3f866f204f70c21b8a61cdc3812212de3c)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) look at three looks of a book at the same time, not at eight - ([6d6b1a5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6d6b1a5fa9ef7a1b454e46c52710fa52dbd7ccfe)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) look at each box after the letters had another size - ([cd541d9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cd541d9dbd6f7301e6851d39908334128e01aa19)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- (**reader**) ask another mirror when the first one is too slow - ([23e3f24](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/23e3f24e22151bd3860a3c53dbe82639de4c3e36)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.22.2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.22.1..v4.22.2) - 2026-12-25
#### Bug Fixes
- (**seo**) end the text of an entry before the list inside of it - ([7fee62f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7fee62fa8341e32b55b6f35af46346f0a4a0124c)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.22.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.22.0..v4.22.1) - 2026-12-25
#### Bug Fixes
- (**previews**) leave no space where the number of a footnote was - ([dd040f7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dd040f70b961bd65f717878b3f8e9ead6c78b877)) - [@HaoZeke](https://github.com/HaoZeke)
- (**seo**) leave no space in a description where a footnote number was - ([c6ab129](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c6ab129b166e105d55922c58c865b5b0e0153b0f)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.22.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.21.1..v4.22.0) - 2026-12-25
#### Features
- (**offline**) open the books of a series without a connection - ([2980082](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2980082945291f17d155bed120d6fe7bb92441c8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) hand out the part of a book's file that has the text - ([f515186](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f515186f663de04d1685dad15d6314818d650842)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**offline**) describe books that open without a connection - ([421e8da](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/421e8daab5277ecf5172ce25fa5e0c453da720e2)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) open pages in Firefox in a window of a fixed size - ([9790659](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/97906598668bc3d9ce76510aa72ad2954cec5a24)) - [@HaoZeke](https://github.com/HaoZeke)
- (**offline**) read without a connection in Firefox and WebKit of Playwright - ([245f2aa](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/245f2aa345957306dc5e9685489b66b32900a8d0)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**offline**) put what a page tells the worker into a module - ([f9ad562](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f9ad562c83788a75eca9ba62f8735d041f08869e)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.21.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.21.0..v4.21.1) - 2026-12-24
#### Bug Fixes
- (**epub**) leave footnote numbers out of the contents of a book - ([e105e4e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e105e4ed1ce978be41ea4a65ba75928c808af8f1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**palette**) leave footnote numbers out of the sections of a page - ([d3d5949](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d3d59493c65dddca302221943a3521b72b0f58a4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) show the whole number of a footnote in a heading - ([13ad7a4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/13ad7a403f1186056de821f8436049b263bc1915)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) leave footnote numbers and links back out of the texts - ([420aa53](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/420aa53d32906b041b829e7dc7e1dac8c3a144e9)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- say what the number of a footnote in a heading is no part of - ([72e4382](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/72e43826056eb0feabf2061b7f92b5d57dab3e30)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.21.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.20.1..v4.21.0) - 2026-12-24
#### Features
- (**epub**) name the license in each chapter - ([feca7be](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/feca7be5728c72437678a1128bbe2c166e766481)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) say what a feed is about - ([861c910](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/861c910b47c22681cd85612398fdef46977b463a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) name the ORCID iD of the author in JSON feeds - ([2217c74](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2217c74007683b8a3ba59e137855f24db8e06659)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.20.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.20.0..v4.20.1) - 2026-12-24
#### Bug Fixes
- (**footnotes**) know the IDs of footnotes that have a prefix - ([f887643](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f887643aa8d821ce70d37703eeca491fe044306e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**footnotes**) keep a number with the word before it and the marks after it - ([748b21c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/748b21cac6ef229af937f4a3cbdba77f33656233)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) keep the marks around a formula beside it - ([22af83d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/22af83d8f736a66f27ad6d1afb41a8afaa85c0f7)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**example**) show footnotes and formulas with marks beside them - ([09952f5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/09952f597164b4270b2ef6d6935947da5043ba32)) - [@HaoZeke](https://github.com/HaoZeke)
- tell what stays beside footnote numbers and formulas - ([c3b75a5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c3b75a5cf2a4ac8c36e74ae5568c1f8a06579452)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) expect no other wrong checksum than the one of an empty file - ([d2ba044](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d2ba044457b509aa5f902df155240e0f5d9c9725)) - [@HaoZeke](https://github.com/HaoZeke)
- look at both sides of footnote numbers and formulas at every width - ([1cbe6d7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1cbe6d73443c7d78ec6cb8ebc7a706284ef4692f)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- (**reader**) let a second attempt install the engine - ([7ea006b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7ea006b0078dbe7bc8da218904cba9282e9c3914)) - [@HaoZeke](https://github.com/HaoZeke)
- compare what stays beside the numbers of footnotes - ([398011b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/398011bd89b32bde609704f191c8e0c36bd56d2b)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.20.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.19.1..v4.20.0) - 2026-12-24
#### Features
- (**feeds**) give a single feed settings of its own - ([22515bb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/22515bb5c69393d603429a4a9deb8292ee5e7162)) - [@HaoZeke](https://github.com/HaoZeke)
- (**license**) let a category have a license for its articles - ([2a2bbc7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2a2bbc7778d94ab31086298a7443589688518d4b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**seo**) find the DOIs of a blog that is a part of the site - ([ae3b322](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ae3b3224c416d6532366a5672a91a749b8130055)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**upgrading**) say what licenses and feeds change for a site - ([b494bab](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b494bab2de22511b70e20d2143e9fe199cf1f1d0)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.19.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.19.0..v4.19.1) - 2026-12-24
#### Bug Fixes
- (**seo**) keep half a sentence out of the archives - ([df34675](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/df34675ac27b84ffe7423902ee7df66e012358f8)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) read the books in Firefox and in the engine of Safari as well - ([fd411bd](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fd411bd5971a99a102df47efa51aeb5734b0e273)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) wait for late fonts in a chapter without formulas - ([3987fad](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3987fad6d74121848fa2f4ef21e18439742adbe1)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.19.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.18.1..v4.19.0) - 2026-12-24
#### Features
- (**seo**) put single articles into an archive for a DOI - ([76eea22](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/76eea22a64dc6a2a4475e5af5ec7ed5772ff38cf)) - [@HaoZeke](https://github.com/HaoZeke)
- (**seo**) fetch DOIs from other archives by the author - ([6e6569f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6e6569f5085626e1ca2a5d566aac3cbcbff158fb)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**scripts**) read the JSON-LD of a page in a file of its own - ([0a2b2d8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0a2b2d82ed1cf7ffe184bd7aa933889df80d6f0e)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.18.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.18.0..v4.18.1) - 2026-12-24
#### Bug Fixes
- (**fonts**) lay a text out again when its fonts have come, in Safari too - ([3130d43](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3130d434d1a93fcdec1eeeeff1fe8c9f2434d01c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) let a wide formula scroll in a fold, in older browsers too - ([3157cdb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3157cdb9891b2b489423c57a0c74d9efa1d7dae4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep the size of the buttons right when the window gets wider - ([04516ad](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/04516ad79bc9b627c80ff2a102b9ed63f0256c94)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) show all pages of a chapter in Safari before 26.2 - ([9707be5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9707be5aeb31cbff9d7c3aee07146777084f12ee)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) hold the web fonts back until a book is open - ([cf8df28](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cf8df28f1df624bfe21403864207ce75a0c8bdd9)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.18.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.17.0..v4.18.0) - 2026-12-24
#### Features
- (**author**) name the organizations of the author by their ROR IDs - ([3cf9a99](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3cf9a991fb80a1fab441c6a2e8ffd58c29cf1fdf)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) tell half a formula from a broken one - ([59e595f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/59e595f0658492fd73ae956ba67218999bb16aaf)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.17.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.16.0..v4.17.0) - 2026-12-24
#### Features
- (**follow**) name the accounts of the site with rel=me - ([1789b42](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1789b42be3f24074e4b5c8ed4919155bb9208db1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**home**) say in an h-card who the site is - ([ff688af](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ff688af0db79e433b779ae5bbe7531264004e3f0)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**webmentions**) leave out the ways to follow the site - ([3417604](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/34176049456a356967213af69a1250453bb40263)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.16.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.15.2..v4.16.0) - 2026-12-24
#### Features
- (**fonts**) load only the part of the code font that a page needs - ([f9e5626](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f9e5626c462d82db9eac5e4d88a80a1706d18730)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**fonts**) describe the code font in two parts - ([aafc7a2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/aafc7a24a55c0575ed00de7459072fc19e2807f1)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**fonts**) check which part of the code font a page loads - ([40b03b3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/40b03b30e395c704e2fd3ba87091282b128a9a26)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- (**fonts**) cut the fonts again and compare the parts - ([7b79ca1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7b79ca1fa42eb25115c95648aa7794d1d6ff264e)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.15.2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.15.1..v4.15.2) - 2026-12-24
#### Bug Fixes
- (**quotes**) leave no empty line around a verse or the title of a note - ([58c4116](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/58c4116ff4c08855a973e450e5f8447be2300017)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) stay at the end of a text that gets shorter - ([c111ee2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c111ee267bf938a7d92d9957989b3b839e93f533)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep every heading with what it stands above - ([af77bdf](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/af77bdfe25b3b57864025fe06a43ac0e13929856)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) say what stays with a heading - ([27ec3b8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/27ec3b8045670c030d274327ade98dd1ca9babc9)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) look for the word of a voice in the page that is drawn - ([f478257](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f478257e070d55321f5de30a0553e3513c97a06c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) measure a formula by its letters and lines - ([5530509](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5530509078fb6a8ee40331b08be4ef3abe0b4932)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.15.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.15.0..v4.15.1) - 2026-12-24
#### Bug Fixes
- (**series**) keep the lines of the row under the title when its font comes - ([ca5b75a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ca5b75a3ecd1d52cc52d3300f48de35b2433e730)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**math**) name the fonts of drawn formulas in the head of a page - ([53e9bb2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/53e9bb208806d71539fb76837276d63ecad2f4a2)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.15.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.14.0..v4.15.0) - 2026-12-24
#### Features
- (**check-site**) let the styles of drawn formulas have !important - ([fef36c7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fef36c7bae99ecae245afa5dd67a67dd2a65a728)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) draw the formulas of a built site - ([7a7b159](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7a7b159a879c4fd4e464e9cfa2677c5767e9909e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**previews**) show formulas that were drawn with the site - ([c225ba9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c225ba9c322bb1b8a9b27f045eaaecce623e4245)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**math**) let the keyboard scroll a wide formula without MathJax - ([1ca4600](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1ca46003ba53a6fd3fa7c25b048a67381122c07f)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**math**) say how to draw the formulas when a site is built - ([a462b75](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a462b756704f0eee141374bd3ddfdc6fac9a1583)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**math**) compare formulas from the build with MathJax in the browser - ([5dd5a12](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5dd5a121e97daf2dac48ec3b0cb1a33cf74f85df)) - [@HaoZeke](https://github.com/HaoZeke)
#### Build & Packaging
- (**deps**) name MathJax among the packages for the tests - ([aa12c85](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/aa12c85d80337e8d1f1d94c9a499966b3557cb5f)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**scripts**) share what a command needs to change pages - ([ef9b1d8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ef9b1d8050f7084ace4cfce3a707ed2259f6dd68)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.14.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.13.0..v4.14.0) - 2026-12-24
#### Features
- (**check-site**) report a feed that names another file as itself - ([55841d4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/55841d4c129c5de8cf3dfe30f82bee219e0f96d4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) lead from each article to the ways to follow a site - ([5e21686](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5e2168646399aebe621a38e588412a8c03ee34eb)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) name the hub of a site in its feeds - ([72bfaf6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/72bfaf62216fea2e2506705081488a682c8472bf)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) tell the hub which feeds have changed - ([cdb6041](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cdb604102891a7b647f513040231ea37c2fcb65a)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**directory**) underline only the titles that lead somewhere - ([b1a4ff6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b1a4ff6f3866d4bdd238af7625d7eeef0f61692d)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- say what the ways to follow a site ask of an upgrade - ([eb74ef4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/eb74ef488a37d510d74c8bffb7ce3be31224d528)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**scripts**) find the files of a site by their ending - ([d77aab5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d77aab5cb3e6b9cf531bdd0d6d887f70319f72eb)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.13.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.12.1..v4.13.0) - 2026-12-24
#### Features
- (**archive**) ask the Internet Archive for copies of the pages - ([1215e82](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1215e8207559f5c3a109e28249eb2afb6002c945)) - [@HaoZeke](https://github.com/HaoZeke)
- (**check-site**) report a service worker that caches can keep - ([446c3fe](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/446c3feed98fac51c050a39284995aa14845bc23)) - [@HaoZeke](https://github.com/HaoZeke)
- (**epub**) give the license of the chapters in a book - ([c92a552](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c92a55256c1f0cea6a2f7f82bb93c735c435fa37)) - [@HaoZeke](https://github.com/HaoZeke)
- (**markdown**) give the DOI and the license in the copies - ([fcd38cd](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fcd38cd384bbf57eb2b5b1ddbc0d972daec6031a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**seo**) fetch the DOIs of the articles from Rogue Scholar - ([9317061](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/931706101c18af8ff9c9b6d6ecb4ca1f44f706e1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**seo**) name the DOI and the license of a page - ([14ff019](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/14ff019049ce2ce415af0a509cfb92e83bab6a58)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- describe licenses, DOIs and copies in the Internet Archive - ([222a8cf](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/222a8cf1574ac2ce1cdb4221bd5d2576967b83d6)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**seo**) check the DOI and the license of pages in a built site - ([bdd7470](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bdd7470f57e570723417a834e3edf80a5baeb23b)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**scripts**) share the reading and writing of data files - ([ec05e27](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ec05e27167a1dd82e37718277319bc9153c31792)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.12.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.12.0..v4.12.1) - 2026-12-24
#### Bug Fixes
- (**offline**) open stored articles in Firefox - ([9410ccc](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9410cccbd0aef344c1745be4b8771cbc3d591ad8)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**offline**) read without a connection in Firefox as well - ([c1962e9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c1962e93bca07ca62064dc029b9906dbb232bded)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**browser**) share what the driver of each browser needs - ([2d4c51e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2d4c51e88f11b590b508973eab50d4ead9eff56c)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.12.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.11.0..v4.12.0) - 2026-12-24
#### Features
- (**check-site**) hold a service worker against the policy - ([042141c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/042141c7c86ddc22ef7bef781b7705196e8ddb01)) - [@HaoZeke](https://github.com/HaoZeke)
- (**offline**) keep opened articles for reading without a connection - ([f6509ca](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f6509ca49fed5e6e17474107c1c2b17ba53f2e51)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**example**) let the example site be read without a connection - ([7f59cf2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7f59cf283d6d4b9a1b753c584a5dc7ce08c89396)) - [@HaoZeke](https://github.com/HaoZeke)
- (**offline**) describe reading without a connection - ([d522481](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d522481d3852e143e8ca8aa8b1fa09a30cbcfb82)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) close the site and open it again in a test - ([78f0fe6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/78f0fe6134a88134c44a63a64d904fc6b7d457a6)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- (**offline**) check what a site gets for reading without a connection - ([816b1b0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/816b1b07b2ab12e451e8748aedf63ea15c5297d5)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.11.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.10.0..v4.11.0) - 2026-12-24
#### Features
- (**reader**) read a book aloud - ([4c79945](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4c7994505300ed53c20989731f75c213076a3a52)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) let a voice of the browser say a text - ([49a0800](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/49a080006146783bd62638ca50518f490751b567)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) find the sentences of a chapter for a voice - ([e74ab98](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e74ab98374cb36672b0a06d966d5b37a497b9de4)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**math**) measure a formula again when its letters have come - ([f0f519b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f0f519b7e802ff61046c4addf5917abdf3437f51)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) fit the formulas to the letters and lines that the reader chooses - ([1a851d9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1a851d9102a6d9a3c46c699227342905ace0daff)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep a text that scrolls in its place in Firefox - ([c8d8e98](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c8d8e98fff74fce928ac3adad6263e51d2a02e61)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) give words that are folded away no color - ([08863b3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/08863b3499d4d3a312d167380b64bd90a54f91fe)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) show a word that a wide table hides - ([a40495c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a40495cb2d3e843ea2edc00400df7c61152d306a)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) describe how a voice reads a book - ([45205e9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/45205e9386a8a88d628260872ba90129497c5b46)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**reader**) hear every book in Chrome, and search in wide tables - ([c644b23](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c644b23ad016349d057de3859200828f359ca8b6)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.10.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.9.0..v4.10.0) - 2026-12-24
#### Features
- (**check-site**) look for the copies in Markdown - ([91bd2e0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/91bd2e0f7a69d40f68dfd9adbbac4216b03c4e93)) - [@HaoZeke](https://github.com/HaoZeke)
- (**markdown**) lead from each page to its copy - ([f3d4c35](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f3d4c35ca6c34557f6dbbbc2d59f5401d8aef79e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**markdown**) write each article and the whole site in Markdown - ([b3db7d8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b3db7d81f3d58b2d379b62574056935cbdc105db)) - [@HaoZeke](https://github.com/HaoZeke)
- (**markdown**) turn the content of an article into Markdown - ([f213616](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f2136160d31b02d026ad4573f46a5931f4a4b171)) - [@HaoZeke](https://github.com/HaoZeke)
- (**sharing**) offer the copy in Markdown - ([0a9342d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0a9342dc3b2781f4c8a2be5797dd06844a4e6594)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**markdown**) describe the copies of pages - ([68ee48f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/68ee48f6702ff0824267556f0d175d9ef6e6276a)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**scripts**) share what reads and compares parts of a page - ([2636add](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2636add8141decb028da549f36cd98ae6de30a16)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.9.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.8.0..v4.9.0) - 2026-12-24
#### Features
- (**math**) let a site have its own copy of MathJax - ([080dc9d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/080dc9d7196661a61f9d47f134b386cf6b343f29)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) start the worker for speech from a file of the site - ([0e3b651](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0e3b651b357abafbbd4a17c58091985197bfe1a3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) move to MathJax 4 - ([f7e7387](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f7e7387cc3f73ed44ab3ef9c8e53b3fcf8b6be0c)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**reader**) keep every displayed formula within a page - ([51fb666](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/51fb666866d30183c2fcd04812093a15be41602a)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**upgrading**) say what MathJax 4 changes for a site - ([dd986f2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dd986f238b523ea10bae897b9496021a0406b299)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**math**) open formulas in Chrome with MathJax itself - ([6755393](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6755393760a905f46687cde072583868d417c5a0)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.8.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.7.0..v4.8.0) - 2026-12-23
#### Features
- (**reader**) show the citation of a chapter - ([7ef68f8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7ef68f87c01f1d5027e2254b435939f11172f171)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) highlight words, set bookmarks and write notes - ([b1ff1a1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b1ff1a1b58b34e4e2582adeceef003476594fe18)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) let a place in view stay there when the text changes its size - ([5de0ab5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5de0ab51ccc1bd46e0f0b98c02f0c89cc5f24152)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep what the reader marks in a book - ([2cc83dc](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2cc83dc2b9444dca3ea516b57b4fdca43975ec6d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) color the formulas in what a search finds - ([64662c5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/64662c5ebb190d572b31d4b435ad3384d275b5b3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) find the words that a selection covers, and say what is in view - ([33254cf](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/33254cf2b75e871b4902769a73c90e7e24bb8aec)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**reader**) name the chapter below the text on a narrow phone - ([d54f550](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d54f550deecc3a96433b2df0d118d01b37312149)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) count the pages again when a picture does not come - ([9e37aed](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9e37aed9e1278113f295b384c3d1eb5711e5ed7d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) keep the number of a footnote beside its word - ([b23269e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b23269e2275a853d953a575920978efc27f424c2)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) describe highlights, bookmarks, notes and citations - ([20293f6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/20293f61df00e6de0067c1a72c20c6bf6abace07)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.7.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.6.0..v4.7.0) - 2026-12-23
#### Features
- (**check-site**) report values that Hugo has refused - ([fd808e5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fd808e58d8baa58e68af82ed4a344a3f1944a83d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**pdf**) style the names of files on code blocks - ([495a27b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/495a27be5f95820f2fc3bfcedbefc4459dce53e3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**previews**) show what links to other sites lead to - ([69f78d0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/69f78d0f95dd582a7273d9259c7ec82b2e589ac4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**previews**) ask other sites once what their linked pages are about - ([a098fef](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a098fef6c691e4973fa2fc0592d39f60906b80f1)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**feeds**) show the code of every tab - ([3df031d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3df031d1225ae0dfb49e870474677a0b894016d6)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) say that a request took too long - ([1c590d6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1c590d6e606f4fcd135949d4ad9d9fbf3738026f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) read the answers of servers in their own encoding - ([47e3491](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/47e349119010a06ce53c290ee4ad86e9dfcf7887)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**scripts**) share the network with time between requests - ([ae16dc2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ae16dc2d7d90c7dfcbbf766caad532c4b8bfc4df)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.6.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.5.0..v4.6.0) - 2026-12-23
#### Features
- (**code**) let readers run and change the R code of an article - ([27467de](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/27467de1075e73356dc2c67acdd7111bdc6e792c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) run R code in a worker of the page - ([0f5a1df](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0f5a1df02d1b81ebfa02431606c675682794673a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) fetch R for the browser and the packages of a site - ([93a5de8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/93a5de84b8bb3574b67ac1611888f502d9bfc252)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**example**) show R code that readers can run - ([75fdd90](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/75fdd90ec0b93e0adfb0a5771b2e5f27751209e6)) - [@HaoZeke](https://github.com/HaoZeke)
- explain how readers can run the code of an article - ([3c0188b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3c0188b880be20b0b367e602675efcd1aa5a40de)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) give a whole file four minutes - ([f15b331](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f15b33187a4aa49158f9a138e98c01f0376400ce)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) run code with R itself - ([17be68d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/17be68d4b1435d5ac61c902955ac22a374fb19a9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) give each file the headers that the site has for it - ([f2a1a01](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f2a1a016ebd001a4c13bb31f4adbae589d6a9bd1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**code**) check which listings get the marks to run - ([80a599c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/80a599c1a8cb2d2fbe1e6f242dfc4ddd73d31d17)) - [@HaoZeke](https://github.com/HaoZeke)
- (**code**) try the runs of code with a stand-in for R - ([783b6f3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/783b6f3b754ef9a61d896810671277e049ea8cc0)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**scripts**) share how the code of a listing is read - ([5e1e227](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5e1e2276a5108f029dd830a897651a3cf8ff04e3)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.5.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.4.0..v4.5.0) - 2026-12-23
#### Features
- (**epub**) say in a book where the site keeps each image - ([f9766cf](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f9766cf20b7b442fe903062849a9262d07fcf2ba)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) read a book on a page of the site - ([fdf0dcb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fdf0dcb3d280ccf09e31fe66146eea2a2f518425)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) list the contents of a book and search its text - ([f513daa](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f513daa3bbbc28d96c200a9fbf623c0f82b07baa)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) show the chapters of a book, one at a time - ([dc500e8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dc500e8be8d653f1eea2357300d7f56315e3e419)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) draw the formulas of one chapter after the other - ([d967eee](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d967eeee8b1a71a7e84292d0e2a41d90961a0722)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) keep the look of a book and the place in it - ([0ffe51c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0ffe51c81138d3e7b423f476534e227b1113e89e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) move through a chapter by scrolling or by pages - ([61ef68e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/61ef68e33ae189b90170df3da7071d9e35111014)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) find places in the text of a chapter - ([c0288be](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c0288be136bb5c4d63ac97c2e8d36ff5fbac919f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) read the book of a series in the browser - ([6c098db](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6c098dbb93fd183b2d5d109c9bd0d5bbac0a9f00)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) add a page where the books of the series can be read - ([cbc243e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cbc243e7dddfb2c6b4874be54800fcf3bed94b43)) - [@HaoZeke](https://github.com/HaoZeke)
- (**series**) lead from every series to its book in the browser - ([c9c0a94](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c9c0a94d300e717b0122c13fd6ec0c134e3ecc86)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**example**) write a unit that MathJax can show - ([913f88a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/913f88aca21917757da60e437c2e71a0b15a7030)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**reader**) say how to read the books of the series in the browser - ([75e9de1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/75e9de154d3dc7f57170ba8f3c6201bb309c4424)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) read every book of a site in Chrome - ([323c936](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/323c936d34dc7b14c831293d0e12762a2bddc839)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) keep the checks of texts in a module of their own - ([9284831](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9284831addae66285458fa42371fd0dfea16e827)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) turn the wheel, swipe, and press the keys that turn pages - ([0608662](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0608662901cb3b1ec789f90b560792fac9947b70)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) open a book, turn its pages and come back to the last place - ([6d4da15](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6d4da15bc5b684b64757b55e75a0f5662626a2a6)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reader**) try the flows, the keys and every part around the text - ([9a82f04](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9a82f04db07a46f98464032c633c385d4df2c476)) - [@HaoZeke](https://github.com/HaoZeke)
- compare elements of a page without the window behind them - ([c6f9314](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c6f931411fb51d613e05fe4d2d80e9d16fca73a3)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- check that every series leads to its book on the page for reading - ([1e60fdc](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1e60fdce38caf85300993ab40b4c4f03039196db)) - [@HaoZeke](https://github.com/HaoZeke)
- build the books for both example sites that Chrome opens - ([77b1005](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/77b1005b544f97302829a80f0430aea60e99f3aa)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**js**) share how a list scrolls to its current line - ([895d558](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/895d5583345780f1c817e0aac4b9130ab7c4bc73)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) split what works on a text from the scripts of a post - ([c3bc1c0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c3bc1c0a5ee0f7fcb08424f7345f673c3a332810)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.4.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.3.0..v4.4.0) - 2026-12-23
#### Features
- (**js**) show what a link leads to while the mouse rests on it - ([2b4c419](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2b4c4197292115c80338ba0cd1cb148f738ed9c5)) - [@HaoZeke](https://github.com/HaoZeke)
- (**seo**) give the cards of links a longer description - ([d2d1a7c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d2d1a7c85e6bb554ee78d629c97977bdb2501224)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**js**) show a preview as its text is written - ([dd27293](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dd2729386de5ce30a61c1d6403fcab0032465dbc)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) keep the entry of a bibliography on running lines - ([cc15fa0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cc15fa04394c965273b2f5a94ff6db04f6e2bc92)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- describe the previews of links - ([f29ab02](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f29ab029b1c7e643f5ce43ae4fde5f7b7dbef6c6)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**js**) cover the previews of links - ([b5d72a2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b5d72a2e8d49c4edd4616a9dee882a834fabdb89)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**scss**) share the box and the bar of popovers - ([a14016f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a14016f1626c3c0dd2987280eba2cde255462646)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.3.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.2.3..v4.3.0) - 2026-12-23
#### Features
- (**seo**) draw share cards with date, title, authors and site - ([3e791b2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3e791b2f345d2731b00eb561fdea7689847bd0c1)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**seo**) keep notes, code and footnote numbers out of descriptions - ([e1db411](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e1db4117924900d9a4fa0615da7e232d4a27c8ec)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**seo**) look for text outside the margins of share cards - ([cd4c5b0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cd4c5b04d80e38e245f3f392363b44233694be72)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- audit history for files at or above 1M - ([6d836f6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6d836f669405a37866c68bfc63ae3749b2acb819)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.2.3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.2.2..v4.2.3) - 2026-12-23
#### Bug Fixes
- (**seo**) end the description of a page at its first heading - ([1f5e078](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1f5e078c2f29f6145796cbc9df37aa8ce921faa6)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.2.2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.2.1..v4.2.2) - 2026-12-23
#### Bug Fixes
- (**webmentions**) show a mention with its title and its first words - ([104a64a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/104a64a16413863b7fc230e00d0f4ea7fb028758)) - [@HaoZeke](https://github.com/HaoZeke)
- (**webmentions**) keep the title of a mention and the spaces in its text - ([6eeace3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6eeace398336aad4592996f96d3ab517fba96ce8)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.2.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.2.0..v4.2.1) - 2026-12-23
#### Bug Fixes
- (**ookcite**) leave the list of edited fields out of the copies - ([fd3815f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fd3815fa3ef5a1df00fbf4d7ad49e8296cdc394d)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.2.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.1.3..v4.2.0) - 2026-12-23
#### Features
- (**packages**) say when the write-access figures were taken - ([8e986c9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8e986c9c8744c447959253948e322d4ad347e1d9)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**a11y**) say that the quick search is a window, and what it found - ([acd49ab](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/acd49ab3c7f9ca06b897224b22c83703f5f5bc37)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y**) announce a filtered list once the reader pauses - ([0727127](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0727127a7a6f4f8a2787f01bf4628189f879f58d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y**) name a heading by its own text - ([4e36639](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4e3663937d78fee6536a8e6b8562686d37033a1a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y**) make the examples in empty fields readable on dark pages - ([7ecb982](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7ecb98220c4056c76e4f2041816cd1d76d36b953)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y**) show the text of chosen buttons in forced colors - ([231ffda](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/231ffda7807e15458eceaad0fcd94fff6be29a4e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**css**) do not publish where the theme lies on the building computer - ([00a6db5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/00a6db5121858282fe8fb8fde5244c1cad68746a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) leave out the links on headings - ([7e2c215](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7e2c2154c4b033f2a219016df61334e66f6acf61)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) let a formula scroll that is wider than its line - ([a5fe29a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a5fe29a82578949c0737cec9b8cd43df71b63eb7)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) ask the next index when one does not answer - ([f6e7036](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f6e7036ec40c785d8bf1f6b59f709e036e5119bf)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) keep the space beside a marked word - ([34b1767](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/34b176743cc598fa89dae52ec543cc0294b24d53)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ui**) do not wait forever for Snapper or a list of organizations - ([c98d185](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c98d185ad54aea39b482caeded3d58a0ca5abad2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**webmentions**) say why a webmention failed - ([1f77d3b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1f77d3b334f0028178806cf3d5630d8ae5d98e29)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**changelog**) start each comparison at the version before - ([e55d3e3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e55d3e3ae5d415dd4a81302e3fcacde46d239ff2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**readme**) say how to choose a release as a Hugo module - ([560b3ed](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/560b3ed45d39a8011f2e0ce461c45c899836a18f)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) look at the dots between the figures about packages - ([5506ba4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5506ba40b0c43564c6245d78976cab2aed87a484)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- (**hugo**) give the example site its settings once the theme is there - ([9ec3b39](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9ec3b39543fec71eaf792dfb2410b4a94078e596)) - [@HaoZeke](https://github.com/HaoZeke)
- (**hugo**) compare a site that downloads the theme as a module - ([4dd85ab](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4dd85aba440eb5a821ede89023a938aead0fe72a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**hugo**) check that Autoprefixer has run - ([b18470e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b18470e0b821e5fec437c892be1a67358eb37e4d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**release**) run the tests on the tag before the release page - ([5f87713](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5f877132a04303df64cb52dd6c3e515d390b886f)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.1.3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.1.2..v4.1.3) - 2026-12-23
#### Build & Packaging
- (**deps**) take the runtime of capnp-ts v0.2.0 unchanged - ([87e27f3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/87e27f3e2873bf8b0cde386f92bab9b43e787e62)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.1.2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.1.1..v4.1.2) - 2026-12-23
#### Bug Fixes
- (**codefold**) let readers find and hear the code in a folded block - ([8e41c23](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8e41c2300d35c97cf35ae2779b182386af94794e)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.1.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.1.0..v4.1.1) - 2026-12-23
#### Bug Fixes
- (**a11y**) keep the words around a hidden separator apart - ([834f5c7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/834f5c738f3e7f8a2164ab775d942c985e289f77)) - [@HaoZeke](https://github.com/HaoZeke)
- (**series**) keep series with the same date in the order of their titles - ([6527d7e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6527d7e673e4fd0c28af9c5cdf4edd401e19ba22)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**webmentions**) say that a fresh checkout needs all of them - ([d404e87](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d404e874c6c6576d4192ea5e2658318ac77e244d)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**lightbox**) drop conditions that always hold - ([82d03d4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/82d03d4d2301a07aa5b4f4e013b4cd67ff9f5d2e)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.1.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.0.2..v4.1.0) - 2026-12-23
#### Features
- (**check-site**) check the policy, the web manifest and all loaded files - ([5f24299](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5f24299d79622439f58a90aaa8b5fe3c84e7099c)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**check-site**) tell an article from what it quotes - ([f17fd4e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f17fd4ea2bbdfe7290cb771478fe1fb3f77b1a96)) - [@HaoZeke](https://github.com/HaoZeke)
- (**webmentions**) let one that failed wait, so that older ones get a turn - ([a7a026d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a7a026d55e8f0c94816fde163cc2a707a118dd20)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- compare the capnp files with their sources - ([75fac62](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/75fac6217302cbd090f3afa86363705dd372c32d)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**js**) read srcset in a module of its own - ([a226d60](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a226d60c4a13de5b1af99274073a6358e5977349)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.0.2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.0.1..v4.0.2) - 2026-12-23
#### Bug Fixes
- (**packages**) start and end no line of figures with a dot - ([6b6badc](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6b6badc035ebafada104ebca28398c89779e137b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**toc**) keep the count beside the title in the side column - ([b9e27a8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b9e27a861e28d02c3b24e2286bab2812b47af740)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.0.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v4.0.0..v4.0.1) - 2026-12-23
#### Bug Fixes
- (**footnotes**) keep the text in its place when the numbers become buttons - ([f0ca064](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f0ca0645ac3aaddf31196b2fae4e0e4852a75e33)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) name every width at which a page moves - ([1326eeb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1326eeb5fac278ac3d3f0458eee7810a35413b90)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v4.0.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v3.2.1..v4.0.0) - 2026-12-23
#### Features
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**js**) put sentences on their lines before any other script comes - ([2192849](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/21928499f925bab480aa295099e626ed2aea336c)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**ookcite**) announce a copied entry, and ask for each list once - ([02379c2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/02379c2c1f73ccf9a37c820675ef740bfe389116)) - [@HaoZeke](https://github.com/HaoZeke)
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**search**) keep DocSearch for sites that use the theme as a module - ([992299a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/992299a610c5629413c992b393ec7f1bb71be0d7)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- say where the sentences come from, and what version 4 changes - ([a3843a6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a3843a69ec93499b14864a8ac63a3b362064ae46)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) look at the sentences before and after the scripts come - ([bc7ed0c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bc7ed0c1bdb766e867bbdc4602becf3900cca17c)) - [@HaoZeke](https://github.com/HaoZeke)
- let an answered import have a default export - ([188a853](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/188a853b8c16e00434c0d7d13ab2a3d81a366471)) - [@HaoZeke](https://github.com/HaoZeke)
#### Build & Packaging
- (**npm**) say that the scripts are ES modules - ([a775d37](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a775d376fcee60dbed64617ab3f2dfa561b27a3d)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**js**) remove the names of scripts that ended in .js - ([48b1d73](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/48b1d730abc62ba3f4a9b321b6c23326a4f50f14)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) let every command use the readers of parsed elements - ([191b505](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/191b50579d3a0b0ee4dc4d1628d6241a9c2dfb52)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v3.2.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v3.2.0..v3.2.1) - 2026-12-23
#### Bug Fixes
- (**assets**) give own files in static/ an address for each version - ([77e709f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/77e709fb0af3e48fd9465eb68724e02ddabcac0e)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v3.2.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v3.1.0..v3.2.0) - 2026-12-23
#### Features
- (**head**) let a page name the fonts that it preloads - ([7bdd8a9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7bdd8a999c41aa7d724ef00dc7cb45301c800758)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**css**) keep small pictures in tables at their size - ([88d9bcc](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/88d9bcc294dd9e3618ff055f32457907162b153a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) link OwlRSS only if the site gives its address - ([49f6f5e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/49f6f5e4ff63c9a131447b5b092a858c081c40bd)) - [@HaoZeke](https://github.com/HaoZeke)
- (**fonts**) scale the stand-ins so that text keeps its lines - ([a7b3557](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a7b3557a14c214667d3264055aeaad7dd833c091)) - [@HaoZeke](https://github.com/HaoZeke)
- (**head**) preload the font of the headings - ([83334b5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/83334b54bef04d90485e02d75ff38c147033267b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**sharing**) send readers to Mastodon's own share page - ([ca4247e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ca4247eda17c6fb4e5a29a7cb020c18aeb4a9c75)) - [@HaoZeke](https://github.com/HaoZeke)
- (**sharing**) encode the title and the address only once - ([03ffd3b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/03ffd3b1c8496989d747e3e53346e211cefd00b1)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) wait until the text is drawn in its own font - ([ea68e42](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ea68e42e8f4e4f5c26becf8c615e1b68aef72239)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v3.1.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v3.0.1..v3.1.0) - 2026-12-23
A site with its own copy of `layouts/partials/head.html` does not build until that copy is changed. See [From Version 3.0 to 3.1](docs/upgrading.md#from-version-30-to-31).
#### Features
- (**js**) keep the old names of the last scripts for copied templates - ([9ea5b4b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9ea5b4b471c4e9c714a3d61b480367117401587d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**rss**) give only the latest entries their full text, if a site says so - ([bdabb6d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bdabb6d34dc457f0c6b09cc718f5d8150c91de4d)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**archive**) give entries without a date a heading in words - ([f6cd8d8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f6cd8d856872664815d022e4eea626d80d60fa6e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**css**) keep the footer in its place when suggestions come - ([0d1f1bb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0d1f1bb76ff106205f4b89c8344922ecb5946893)) - [@HaoZeke](https://github.com/HaoZeke)
- (**css**) run Autoprefixer without a configuration file - ([1b95bac](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1b95bacc9766e27e800ffec3650dc92b3a3c150f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**head**) fade between pages before the style sheet has arrived - ([9dbb409](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9dbb409655de7d6051372fb9514c1961ef10cbf4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**hugo**) read the languages of a site the way current Hugo versions do - ([2c0c87a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2c0c87a760f791e04556a2af721353d740c637b1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lists**) write the number of entries into the page - ([6e02392](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6e0239278c886b2fec54a82f6397036f475c2876)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) leave line numbers out of the index - ([9f74bec](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9f74bec39edf8d22d61428ee96c381bf0d628f02)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) keep room for the topics and the status line - ([2808059](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2808059f5f68852d4eb81bfeb63a14b160c45e12)) - [@HaoZeke](https://github.com/HaoZeke)
- (**shortcuts**) leave single keys alone behind DocSearch - ([fec0f85](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fec0f8588ef2734d0ab63a50303954c6b8d3cd98)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**404**) suggest pages without reading the text of all of them - ([5d09a0d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5d09a0dcb271607e18dd0560e702e27de2782c65)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) check that a page stays in its place when the scripts come - ([b71d2ef](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b71d2eff5efb41dbf3cc2e111191c8f3ada895d2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) keep what the tests know about the site in one place - ([a74b3fc](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a74b3fc01136dde8945f7e64e1891cebf16e2494)) - [@HaoZeke](https://github.com/HaoZeke)
- (**epub**) compare the books with the series pages that exist - ([44b49d5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/44b49d530264fa2a59a8c8a28a51c9f72ba6b697)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) say how a command ended when it has no exit code - ([8f05213](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8f05213e37a233743a7c8fc5048acf2af7ea407e)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- build with the oldest Hugo that the theme allows, and the newest - ([425e8a7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/425e8a713739bfd1c4a1e9ef03b72d6e667a8c27)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**js**) write the comment counts in TypeScript - ([b47fe38](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b47fe38265e8732904f43ce39c23600cc44ab99d)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v3.0.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v3.0.0..v3.0.1) - 2026-12-22
#### Bug Fixes
- (**images**) let a style make an SVG icon as small as it says - ([d0d0976](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d0d097680c2e674e8730916e7793cf14e152504d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) keep a picture with a limited width inside its column - ([e0f2dbc](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e0f2dbc8dd1807d2a15274b166f1719b5a86748e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lightbox**) leave every picture where the page has it - ([1ac3328](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1ac33285359b1111ade32b01a290c2370507b38e)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) click where a picture is, not where it was - ([e76ed24](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e76ed249b43f711958166f893282723440d59218)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v3.0.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v2.2.1..v3.0.0) - 2026-12-22
#### Features
- (**archive**) lead from the filter to its first result - ([7133cc2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7133cc26a31e48b3c80b98d2f5664251eb780c55)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) warn about scripts of a site that have an old name - ([4f18581](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4f18581d3bc32ffa0366e19ca9ad09835c237213)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**analytics**) let browsers run the script of an older Umami - ([c6e3c96](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c6e3c960a9edef4e21e9761e3392cfcbd9274fc4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**analytics**) name the site before the script of Clicky starts - ([65c455e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/65c455e52d3e94935c5a6bc4d8126375f1a0b634)) - [@HaoZeke](https://github.com/HaoZeke)
- (**antics**) change the theme of a widget without a step in the history - ([d9664c6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d9664c64e8ee1ce57a702e2ed284a28fdab965db)) - [@HaoZeke](https://github.com/HaoZeke)
- (**code-tabs**) leave the browser's own shortcuts alone - ([4d7097d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4d7097d2f22ffc1883b47e36cc25052412515ec1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**comments**) let Remark42 follow the theme of the page - ([e41cafe](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e41cafe266150af6f60156d6b60b54013549359a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**comments**) let browsers run the scripts of three comment services - ([b0e933c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b0e933ca4e03b2488bfd20fe5ba819b0e9db43c8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**comments**) send no message to a frame that is still empty - ([edc3cd6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/edc3cd68612dc7a48dd9c00cc7780078a00b7b0e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**footnotes**) keep a footnote open when its number is pressed - ([08ccbbe](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/08ccbbe27a0d77afa56088f70abae77de6c45142)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lightbox**) leave Alt and the arrow keys to the browser - ([5e7ea63](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5e7ea63f449cadb1a921cbbb84d1e4e76be89c94)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lightbox**) show the largest version that a page offers - ([74f5832](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/74f58323e7d95dd4458eea71ec1b28dc5d450d27)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) keep the search keys while a dialog is hidden - ([2dfc85c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2dfc85cd8e14c856ef18b48d7b140d6b0a66c3a9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**shortcuts**) keep the choice about short keys without storage - ([17cd9c1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/17cd9c139ea2057a34545abffbd016b45eccc13c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**sidenotes**) close the notes again when printing is announced twice - ([f44f7fa](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f44f7fa4e8149442086f8d78551759909ba00b62)) - [@HaoZeke](https://github.com/HaoZeke)
- (**tags**) show what the address says when the reader comes back - ([8adf9b0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8adf9b03cddab899138a61c5bf061991880fe5b0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**toc**) mark the right section after a jump - ([095799d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/095799d23db7a0c412de2b19d8aa7376d9eaa68e)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- correct what fonts, footnotes, tables and covers do - ([1aece70](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1aece70ca56f6b919edc3f23edc69313685a8c3a)) - [@HaoZeke](https://github.com/HaoZeke)
- say what to change for version 3 - ([63996a7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/63996a7b69a7f2ca392a14d75bf0226e4a63a4fd)) - [@HaoZeke](https://github.com/HaoZeke)
- name the scripts by their TypeScript files - ([463940b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/463940b41519a806960b694a241284c051ecd1d7)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) go back, jump, hover and click like a reader - ([297870b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/297870bf1005b7e0bb2bd7c142659c7d53a69cf6)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- (**release**) point from each release to the upgrade notes - ([de69381](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/de69381cdefa92754006820c88899fd23fee23ff)) - [@HaoZeke](https://github.com/HaoZeke)
- let the test of an online site run beside the usual ones - ([91865ba](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/91865bad34afe37edaea44ab104304b70b584930)) - [@HaoZeke](https://github.com/HaoZeke)
- check the scripts of comment and analytics services - ([056382e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/056382e50df4ee8bacb9bf138ff8fa246efc9771)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**archive**) drop an attribute that nothing reads any more - ([b6f8d64](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b6f8d64ec390df2a8cf34c7157d3e3f6807f2913)) - [@HaoZeke](https://github.com/HaoZeke)
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**js**) give every TypeScript script one name - ([cd9418f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cd9418f61a8b4f7ac5dce54b6af7c24ecde26947)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) write the last small scripts for services in TypeScript - ([606ae55](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/606ae5519665ea5dd39c3fc8689119fbd6527030)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) add the files of services to a page in one place - ([19dd05c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/19dd05cf71dfa2ed152abae749a02d2270063242)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) write the scripts that count outbound links in TypeScript - ([b6f0a1d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b6f0a1df8d096f59ed70a3db2e9abf6e38e542a0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) write the pages of webmentions in TypeScript - ([3059c26](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3059c264470be322e2e798d82cb9acc786038325)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) let dialogs share their opening and closing - ([2ae4fb4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2ae4fb435f013c896ed6a315ef01c75f2ed22f9c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) write the scripts for code blocks in TypeScript - ([8cfcc34](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8cfcc34b3c12d6bac9b8ab8d80a373b9b7a64972)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) write the scripts of every page in TypeScript - ([3a42267](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3a42267e20ba809989abdc7c7726092b0bcb486c)) - [@HaoZeke](https://github.com/HaoZeke)
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**scripts**) check a built site with a TypeScript command - ([c9d20f4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c9d20f4ea0306580b1a50aa8ee93cf9d26c28889)) - [@HaoZeke](https://github.com/HaoZeke)
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**scripts**) send webmentions with a TypeScript command - ([d801435](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d801435b59e81d7dc585918c15e862ffd222d2f7)) - [@HaoZeke](https://github.com/HaoZeke)
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**scripts**) fetch webmentions with a TypeScript command - ([14e7d3b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/14e7d3be8eb25fe816775c091970dd34dc72f14a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) give the commands their shared parts - ([bf34fe2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bf34fe2b9fecf026c8a4577de6638a3b5f956000)) - [@HaoZeke](https://github.com/HaoZeke)
- (**theme**) read the choice again when the reader comes back - ([b4d5a0b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b4d5a0bfde6ea29c9636a83b823fbd58b7ab92c6)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v2.2.1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v2.2.0..v2.2.1) - 2026-12-22
#### Bug Fixes
- (**charts**) state the size of SVG charts - ([c9ae99d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c9ae99d12e05b2e77e6a1a1c58d7e154ad5b59cb)) - [@HaoZeke](https://github.com/HaoZeke)
- (**comments**) keep the page from waiting for the comment service - ([ea4a4c9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ea4a4c9b4f2e45e163a69b5bb208f04fb4c0bf6b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**filters**) keep the lists in place when their filters appear - ([30efa92](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/30efa92ff25ab74f3311544df54dcf3f5f6be3b7)) - [@HaoZeke](https://github.com/HaoZeke)
- (**header**) draw no line beside a button that is not there - ([6913464](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/69134641de9690d78fbb124faa8e836fe863d9e4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**header**) give the menu the whole width when its script stays away - ([f3d3941](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f3d394119735dc57c6e0e77549f76868a36b806c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**header**) let the menu work before MathJax and comments have loaded - ([c214c40](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c214c4049d54dae13691368760bdabd7656021d8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**header**) keep the page in place when its scripts arrive - ([a0d3eec](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a0d3eecf1a07fc4eec212bfb7f999c3ad88fe26d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) keep a small picture small when its style limits its height - ([5340dd3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5340dd3c627a82496db96755d0e85bdd904a7089)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) skip comments when reading the size of an SVG - ([2ab134f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2ab134fb372e386ebbd16f74b940ed8dd421edaa)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) keep the shape of a picture whose style sets its height - ([4c2ee62](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4c2ee628fa5cad3f203de2332f9f608620710e50)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) keep an SVG icon small in a table - ([a2d59e5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a2d59e544cfe0785c4ca1dea2a167ce4296df71f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) state the size at which browsers draw an SVG - ([d248c6a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d248c6aa750bf3da5bec61091dcc0244ca1bef31)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) state the size of SVG pictures - ([7c261a1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7c261a15a6838a9e8f53b6c1ed7600534795bac4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lightbox**) load the breakpoints that the phone layout uses - ([c184af6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c184af68061e36ee4386a9dc570eef7f5528cb88)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lightbox**) give the picture the whole width of a phone - ([d4f8604](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d4f8604c74a1aa1932623124d191d6f1ec14b085)) - [@HaoZeke](https://github.com/HaoZeke)
- (**lightbox**) keep the text below a picture in place - ([0a72754](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0a727543c5f3d69d9a59a33dd2a66e33a72eab46)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**charts**) check the size of pixel pictures too - ([9d06299](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9d062993d934e171a72015f9b224b4aac7a72e68)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v2.2.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v2.1.0..v2.2.0) - 2026-12-22
#### Features
- (**archive**) let one archive set its own page size - ([fd3138f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fd3138f30efff5fa93e8d14c63c5ca4c10a30333)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**archive**) keep the list in place when its filter appears - ([c58042c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c58042c06f71ba301e523949f9bb16e5dc2ac687)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archive**) lift the width limit of the text field on a phone - ([7fc124c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7fc124ccecbcde2fc73af67c23bae2bc624e22e4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archive**) use the page size of the site when an archive says false - ([df7464c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/df7464c19cb040410fb7be76ba00bfa604e6314d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archive**) let the text field use the whole row on a phone - ([76419c4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/76419c4b55ed91d6705293340a271942fd19ac63)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archive**) offer no lone button above an archive - ([ff33b4b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ff33b4baad8ca1255437553ba02a561f78b9bf86)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archive**) line up the filter buttons with the text field - ([d80ba76](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d80ba76faff3cf5f165f334f923632f2b01487e3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archive**) count all entries of a year when an archive has several pages - ([78b72eb](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/78b72ebae4f62eccf805156c49a7507ccba5ba06)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**archive**) leave the filter and its script out of split archives - ([16771ed](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/16771edf5cb2d630675b16ddbaaa8e869db8fa1c)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**archive**) name the archives that count and split their entries - ([217ab89](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/217ab89a407f99da8320975f0f58cdd02607c5ce)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archive**) say where the filter shows and how to keep an archive on one page - ([18f0501](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/18f0501138cab92b1891ce2c7377ee5e137aae70)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- check the archives of authors and the filter as well - ([9fc8cc7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9fc8cc79a416e9300e9021c6942ca9373c397a47)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v2.1.0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/compare/v2.0.0..v2.1.0) - 2026-12-22
#### Features
- (**a11y,snapper**) add prepare-snapper tests, ARIA/Pagefind fixes, and forced-colors polish - ([9b1bb6a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9b1bb6acff79742582ee80fdc377b6362d444f1c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archive**) add client-side archive filter and year counts - ([55ded4a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/55ded4a6169650cb9afb29453274db6738e0e6b3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**catalog,tags,search**) add filter recovery, URL sync, and keyboard navigation - ([c376c93](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c376c935746dfb8101c4c7dfbb585dca4d1503bf)) - [@HaoZeke](https://github.com/HaoZeke)
- (**code**) join header, code and fold control, and wrap one-line commands - ([6505125](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/65051255237d70af07478fa979d136fe5b097a84)) - [@HaoZeke](https://github.com/HaoZeke)
- (**code**) add codeblock filename headers, diff tinting, and synced code tabs - ([a05aa6f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a05aa6f5cd80684b9eb76a42dfa51e34b5d9808b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**discovery**) add opt-in related posts and build-time internal backlinks - ([7fc8df0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7fc8df01d331c2c026934e002558cca0d97f3814)) - [@HaoZeke](https://github.com/HaoZeke)
- (**epub**) add opt-in series EPUB 3 badges, subpath support, and empty-series guard - ([b0f35ea](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b0f35ea116be49ea8345f56e63088853d17fb26c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**favicons,epub,search**) auto-detect favicons, surface series EPUB pills, wire command-palette header trigger - ([b00174c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b00174c60bd4828364b598816617cfaed1c0e506)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feed,logo**) emit intrinsic logo dimensions and JSON Feed 1.1 metadata - ([3d71756](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3d71756d52737fb615af5e73d75cc80253462bc3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) add feeds hub layout and RSS item category elements - ([036eb93](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/036eb93ac443cbd4e7fc502d8a1f70cde4d89f69)) - [@HaoZeke](https://github.com/HaoZeke)
- (**images**) add native dialog lightbox with original-colors toggle for plots - ([73aab7e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/73aab7ebd06535c45587e83fe8aa45868afa1522)) - [@HaoZeke](https://github.com/HaoZeke)
- (**indieweb**) add reusable blogroll directory and OPML 2.0 export - ([037ea6e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/037ea6ea0c58425dc985a87f6ca038f45d97c29e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**indieweb**) add outgoing webmentions sender, syndication links, and micro-post kinds - ([44efce3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/44efce3a22e3dd182cae804d1463db262fd8d82f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) default transform.ToMath strict option to ignore and harden display math overflow - ([ec9f276](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ec9f2761325ded2912927b65ceb1a6f7bf87a3d4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**meerkat,series,menu**) add interactive contributions explorer, series reading totals, and mobile menu polish - ([8fa0876](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8fa0876d8e445a15fc00da13c84c4b31e46e1f5d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**nav**) add palette heading jump, explorer keys, and series polish - ([a4d6e7c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a4d6e7c35c510465d7ac13a8678f58f74df7c61c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ookcite,tags,search,palette**) add interactive reading shelf, tags popularity sort, search reset, and touch/print polish - ([06e7971](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/06e79710da708fb29e0499588156ec7ba31e3e57)) - [@HaoZeke](https://github.com/HaoZeke)
- (**packages**) publish the repositories with write access in packed form - ([34332df](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/34332df67995c3b4bf4311b76839b82b27a67d74)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reading**) add sticky TOC scrollspy and CSS reading progress bar - ([3d58042](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3d58042384e7cb7dc8897c1c90619931f4ae97f8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reading**) add editorial freshness notices and Tufte-style margin sidenotes - ([d1fb07e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d1fb07e0232936c05e7c4e2fde19b166f750cfe1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) publish the search index as two packed files - ([38a9ae5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/38a9ae5fb1ce01821b362e2d062089e62e9e6cca)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) add Pagefind sub-results, pagination, sort, OpenSearch, and SearchAction - ([d20517b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d20517bd995a73c1c924508507a97e64b2cdf8c1)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search,a11y**) enrich search indexes, Pagefind hygiene, and post-code tests - ([27eeeca](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/27eeecaa3d5fad46ee10c2d253cc36824dc3df1e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**stats,palette,home**) add interactive rollup explorer, palette highlights/actions, and card/photo polish - ([29412ee](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/29412eeba2f8200c3f66aed3cde38da69a652b11)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ux**) harden Babbler/outbound JS, Pagefind ignores, and a11y styles - ([de56f0e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/de56f0edd537223dfd7ad88e2beedca0a850b9d8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ux**) improve mobile menu keys, search resilience, and print/touch polish - ([94fce37](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/94fce3716eb969039d5e5e0eb67d5f237cf44792)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ux**) add collections explorer, multi-word packages filter, and touch/print polish - ([84e7258](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/84e7258525be693d345ca63c027292b356f604f7)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ux**) add smart 404 suggestions and keyboard shortcuts dialog - ([7bd109d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7bd109d2f90bbcfb85ef57564ebb798be19c33fc)) - [@HaoZeke](https://github.com/HaoZeke)
- add self-hosted DocSearch + Pagefind fallback, EPUB export, and blog UX suite - ([090de4f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/090de4f73acf6bb2b4ddbb381df92ef2eea9ed3b)) - [@HaoZeke](https://github.com/HaoZeke)
- add responsive WebP images, WOFF2 fonts, zero-CDN defaults, strict CSP, and feed upgrades - ([0866e8d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0866e8d872d514a4e2bb2237d59eb722bbb13986)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**a11y,feeds,search**) unescape feed summaries, broaden Pagefind ignores, and add forced-colors polish - ([3445650](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3445650575e656ada962a49be19698847c54d65b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y,ux**) harden interactive controls, filters, print, and touch targets - ([c7ff5d0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c7ff5d0ce3539e0fe5543b54a0b62a22e4e34dbb)) - [@HaoZeke](https://github.com/HaoZeke)
- (**catalog**) validate Meerkat, OokCite, package, PDF, and code-revision data - ([bfe58c2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bfe58c24f034329e6c82091209f9142b6369ac5a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ci**) use command and args inputs for cocogitto-action v4 - ([53b78b3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/53b78b36dc2de8bab53d6a603efd53e2af0a5b82)) - [@HaoZeke](https://github.com/HaoZeke)
- (**cite**) keep the triangle of "Cite this page" inside its box - ([accf887](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/accf887661f7a756fa9b76b200a72ea59f155ff8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**code**) fade out the last rows of a folded block - ([dc560f0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dc560f0749d055f52b023e493e7daf9e6df4da01)) - [@HaoZeke](https://github.com/HaoZeke)
- (**code**) keep the copy button off the code - ([d308ba4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d308ba443f4ca406947659f3b212b7e24c810019)) - [@HaoZeke](https://github.com/HaoZeke)
- (**code**) keep flags whole and show every tab without scripts - ([cd204c9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cd204c942e116e4825a0ac6233e320c9903e3b4e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**collections**) put the series with the latest post first - ([36a254f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/36a254fe4129046fc351721779f560a12e9901a6)) - [@HaoZeke](https://github.com/HaoZeke)
- (**discovery**) guard feed, blogroll, archive, and taxonomy templates against malformed data - ([dc312a1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/dc312a1c3723a44b79b82cac525cfb2b2fae67e9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**discovery**) harden backlinks, code-tabs a11y, scrollspy, and archive-filter - ([ac261bd](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ac261bd0c8a463acf6d114cb8af96aea3af6d68a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**embeds**) keep embedded frames inside the text column - ([91714a6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/91714a6003af62bad4f15aa81af2806e8571c251)) - [@HaoZeke](https://github.com/HaoZeke)
- (**epub**) lead every link somewhere and never share a file name - ([143fac0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/143fac0f44327651cea31030c54ec735c6984265)) - [@HaoZeke](https://github.com/HaoZeke)
- (**epub**) write books that pass the format's checks - ([f98e7a1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f98e7a1562ad55a6fa5220208b74d83ac8485f0e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) keep footnote links and leave line numbers out - ([3318216](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/33182166ccfed1481247454770ec375a9c9f5d43)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds,seo**) harden feed HTML, OG cards, BibTeX escaping, and microformats2 - ([d7b2bee](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d7b2bee44fa0d0abecfad37278d754f8d2fef547)) - [@HaoZeke](https://github.com/HaoZeke)
- (**i18n**) give templates the same fallback text as the English strings - ([288243d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/288243df9bbd03ae5b59fa78c4c1dc559592bf8c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**i18n**) declare the strings that only had a fallback - ([b052ecf](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b052ecfcea226248c4173c3fbd601f01014ceffb)) - [@HaoZeke](https://github.com/HaoZeke)
- (**indieweb**) harden OPML escaping, blogroll filtering, and feeds URL validation - ([5848242](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/584824226da1e08590fe8605e526c6518b613b2f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**integrations**) validate third-party embeds and load them without inline scripts - ([12ca08b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/12ca08b2cda371a50f6b5f9d406df2a58964c6cd)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) ask the server again for a data file that did not load - ([6044c54](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6044c54c2372437e9c89dbea916ea9a52b400c93)) - [@HaoZeke](https://github.com/HaoZeke)
- (**layouts**) write the labels of a series without entity codes - ([e2cf638](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e2cf638559637f2a68a15a5b8af9e57d30623401)) - [@HaoZeke](https://github.com/HaoZeke)
- (**layouts**) write names in attributes without entity codes - ([6531c69](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6531c69c0e9db53bb7e10f169491497f2aeaf2f0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**links**) keep targets that contain a colon - ([001580a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/001580a406d988ddc6d21749a6a492ba27faa9db)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) cut the hidden copy of a formula to its size - ([d7ab46b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d7ab46b9497c42cb7cd5ef7c60d68a1a63a451d6)) - [@HaoZeke](https://github.com/HaoZeke)
- (**math**) show no scroll bar beside display equations - ([ecf0d81](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ecf0d81c7f51313b30e44e9f383a28e03eacc500)) - [@HaoZeke](https://github.com/HaoZeke)
- (**outputs**) leave the site's own JSON, XML and text templates alone - ([2ca1dba](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2ca1dba333cd1c2dfd85b05adf4e8d7ce765b880)) - [@HaoZeke](https://github.com/HaoZeke)
- (**outputs**) define the theme's output formats in the theme - ([23d73b5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/23d73b538392c7b38ab4bf7f3f095a33233a113b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**packages**) keep the access labels at their own width on phones - ([1a20843](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1a208430241ee40cae636b7e9da352122b0f2f38)) - [@HaoZeke](https://github.com/HaoZeke)
- (**packages**) show the whole hint in the filter field - ([e93c035](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e93c03588cab7675f2579bb4f677cd4e031e8523)) - [@HaoZeke](https://github.com/HaoZeke)
- (**palette**) wait for the first results after an arrow key - ([92f16ab](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/92f16abfcbcce6ef9ad82ecb015e276dfb28f65d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**print**) style folded blocks, tables, alerts and notes in the PDFs - ([ea818c9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ea818c96b2342dab2e7a6798674b8cbf800ae4eb)) - [@HaoZeke](https://github.com/HaoZeke)
- (**quotes**) hang the quote mark and keep paragraphs apart - ([58fd12c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/58fd12c0bf19c72f6cf605e2e401eafeee14dc18)) - [@HaoZeke](https://github.com/HaoZeke)
- (**render**) validate figure links and image attributes - ([d8577da](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d8577da6e9a3898c79aa125cc9f7e048c6f81f95)) - [@HaoZeke](https://github.com/HaoZeke)
- (**render,a11y,ux**) harden render hooks, media, math, tabs, and interactive controls - ([b2e2443](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b2e2443abc07710c1478b4add9fb935440019523)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) write atomically and check archives, attributes, and capabilities - ([cb345a1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cb345a1a4da50759ed99f7da8d9c698b64c14800)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) keep the search page as it was for the Back button - ([5f94172](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5f941724e247d5d2e2f5ede8e2932aa0f8d8029e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) find the search page through the link in an older footer - ([a13e4e2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a13e4e292b0d5697bd247e88c98323fc473102b0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) leave Ctrl+Shift+K to the browser - ([1f37686](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1f376863aba9a33fbc59d371c25485d2c1d11ed4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) keep the packed index working with Hugo Modules - ([7be4d76](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7be4d76fd1d46cf2464a00e931f23b6fc1343126)) - [@HaoZeke](https://github.com/HaoZeke)
- (**stats**) keep large numbers on one line - ([0dc4d36](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0dc4d369b8c0048b9c55849fe04f877ad65926bc)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ux**) harden lightbox, sidenotes, and freshness notices - ([a15b477](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a15b4774fee8d5c9bb575b8b24b2169ab0345b2e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**webmentions**) harden SSRF IP pinning, IPv6 parsing, RFC parsers, and target cooldown - ([7fb6474](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7fb6474f392b3ddd32e8c331bd7952160b9bf717)) - [@HaoZeke](https://github.com/HaoZeke)
- (**webmentions,embeds,check-site**) sanitize payloads, fix fallback parsing, harden embeds and site verifier - ([6a05545](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6a05545c59f61b3c81a45ac15d12966a29972b70)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**antics**) say that the site-wide opt-out also drops the tracker - ([1440aac](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1440aacaf7abe2e843051b748c7bbfc8dbb8ce6b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**customization**) say what the filter of a copied list needs - ([c35c68a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c35c68a0c23329225d8cbb1dba14096c474ea0a0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**customization**) say that copied partials have to build their scripts - ([74788ac](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/74788ac333812da501811a3eae4498a70d7d330e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**example**) add the repositories with write access - ([3b4255c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3b4255cc1894d0bdc2bcec5ce6884fb85b49eb18)) - [@HaoZeke](https://github.com/HaoZeke)
- (**features**) name the search scripts by their new files - ([0ae44c4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0ae44c44f5e46abf70e9f085978713c446d8d2d8)) - [@HaoZeke](https://github.com/HaoZeke)
- describe the packed search index and the TypeScript setup - ([63c3833](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/63c3833e30bc262852ff5963c589ebb5b58ab361)) - [@HaoZeke](https://github.com/HaoZeke)
#### Tests
- (**browser**) check every list, and the sections of the search page - ([861e68a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/861e68a29d1d47c821158dd81fbeeebd3f2dcefb)) - [@HaoZeke](https://github.com/HaoZeke)
- (**browser**) check pages in Chrome - ([26030c1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/26030c18a8fa5dd3985001a52d6e4849cbd5948f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**packed-files**) read every packed file with the script that the pages name - ([f81ec4e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f81ec4e8d38107696a598f94d46d46eaf97b1f38)) - [@HaoZeke](https://github.com/HaoZeke)
- (**support**) choose the option that the markup says - ([e287698](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e2876987d8c71417c20ac0b3e09a14d0953200cb)) - [@HaoZeke](https://github.com/HaoZeke)
- (**webmentions**) use multi-chunk stream fixture to verify maxBytes cancellation - ([db3e896](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/db3e8965d3beb0e54c6d6399c84a3a23b75e79a2)) - [@HaoZeke](https://github.com/HaoZeke)
#### Build & Packaging
- (**scripts**) add a type checker and the capnp-ts runtime - ([c60981d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c60981d00af69b1082d87280dc5ae306211d2a8a)) - [@HaoZeke](https://github.com/HaoZeke)
#### CI & Automation
- install parse5 before the script tests that need it - ([e169a65](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e169a650fbf6f97bb4e4dec42f7ac98afd29ac36)) - [@HaoZeke](https://github.com/HaoZeke)
- open a site with only JSON data files in Chrome as well - ([71aba03](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/71aba0318ee573a2a90cb702653e87dfd9248b50)) - [@HaoZeke](https://github.com/HaoZeke)
- run the TypeScript checks with the oldest Node.js as well - ([fbce2f5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/fbce2f5efbafb42e969db41bc6a5880435b67639)) - [@HaoZeke](https://github.com/HaoZeke)
- check types, run the TypeScript tests and read a packed index - ([0901e5c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0901e5cf9d95e46ffa9a24523ad5d30b847582e0)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**js**) share how a script finds and loads a data file - ([687b4e4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/687b4e46545e7c5fb608b58c9e4b53b21315ae61)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) write the scripts of the three other lists in TypeScript - ([bebd1e9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bebd1e96d1016ba5f5724431084dd5ca613ce107)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) move what lists with a filter share into modules - ([1fc3a5f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/1fc3a5f4c29b152f7f252b030e76325a5205e94c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**layouts**) drop data attributes that no script reads - ([8002d62](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8002d6283316b2da7763a3839671c6ce2577bd78)) - [@HaoZeke](https://github.com/HaoZeke)
- (**palette**) rewrite the command palette in TypeScript - ([27e5730](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/27e57302965d4e1ca24d59bf76c8a3140a0efb80)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) rewrite five more scripts in TypeScript - ([689f653](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/689f653d6bbc42b108d45d8d0a4c404ff04f2945)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) define the size of the first batch once - ([feefb47](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/feefb47f754845939c1eb9475b5b1f3c5753662d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) rewrite the search page in TypeScript - ([537f4f8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/537f4f89c15dac45edc03e8e46ef700c04be0310)) - [@HaoZeke](https://github.com/HaoZeke)

- - -

## [v2.0.0] - 2026-12-20
#### Features
- (**analytics**) add Plausible support with TurtleTech attribution - ([cf7ccf5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cf7ccf56b8be48cfb86700f04cb3fc76a72cce6f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archives**) group readable links by year and flag articles with code - ([a446865](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a446865aed5be4e2a58694f19ac349b255a5bea3)) - [@HaoZeke](https://github.com/HaoZeke)
- (**assets**) add integration JS/SCSS, packages catalog, contrast tokens, and service icons - ([b3f4bd7](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b3f4bd7db0c4b1d85939d87e04e9e038fa3a1de0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**assets**) add layered integration styles, OokCite embed, native code folding, and Snapper pre-annotator - ([79bf42b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/79bf42b742716b45ef10ff0697a525aea0514d09)) - [@HaoZeke](https://github.com/HaoZeke)
- (**css**) modernize stylesheets with cascade layers, tokens, and container queries - ([f08f22b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f08f22b36faffd339d6285fc44a44418801702e8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**exampleSite**) add Hugo Module packaging, showcase site, and pinned CI workflow - ([e7068d3](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e7068d38ea80911a4809b4c362a7d3c5de4eb1f2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**feeds**) render JSON Feed separately from the search index - ([a245722](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a245722a8716f486c0e352a483c95df0d0750b5b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**figures**) give keyboard drawings and handwritten notes a dark treatment - ([5030595](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/5030595df9af04ec58ecd01e466d079542028159)) - [@HaoZeke](https://github.com/HaoZeke)
- (**figures**) follow the selected colour scheme in diagrams and plots - ([09e4ac8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/09e4ac82ff6e97eb238df021291548c998a5cbd4)) - [@HaoZeke](https://github.com/HaoZeke)
- (**integrations**) expand Antics, Babbler, Meerkat, OokCite, OwlRSS, and Snapper partials - ([919e672](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/919e672ec1614ec8c87fe7f785c23b97e65e284c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**integrations**) add configurable Antics, OokCite, Meerkat, Snapper, Babbler, PDF export, and footer service partials - ([c02515c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c02515c95dc46189a1beb308381bb3a7101c4175)) - [@HaoZeke](https://github.com/HaoZeke)
- (**js**) modernize scripts with IIFEs, theme parity, and hardened webmention tooling - ([0380d50](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0380d503d6c18f190a17607bf8bde12aff0f440f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**navigation**) keep the main menu together and mark the current section - ([e983d75](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e983d755b4eee6843d54ba18bbf9bf4d5e898533)) - [@HaoZeke](https://github.com/HaoZeke)
- (**posts**) link examples to a revision and copy the checkout commands - ([4e10923](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4e10923ace15e9e74c6ae5d18c710c57efd296fa)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reading**) use a single native outline, dated byline and taxonomy links - ([4498400](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4498400c36f7db15755b302fc65df1ed2891ee6c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**scripts**) add parameterized site checker, post-code verifier, and Snapper CLI options - ([16d7c41](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/16d7c41fa140f08f515fddb7d521ddd6fab32880)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) match text and topics on demand using Hugo term links - ([8fafaaf](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8fafaafecbeff58988f551411d50a48f9ce233bf)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) add DocSearch footer widget, fix dual container init - ([6303618](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/630361806b3bb766627de79b9731038c5616236a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**sembr**) split sentences with the Snapper WebAssembly formatter - ([bb191fa](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bb191fa10cce591d11d43df6d3caf9d3718790b0)) - [@HaoZeke](https://github.com/HaoZeke)
- (**seo**) page descriptions, JSON-LD, and preconnects in the head - ([34291e5](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/34291e589c6f6f3c585da9f26a61a1cb5c784664)) - [@HaoZeke](https://github.com/HaoZeke)
- (**series**) link each chapter to its checkout and highlight the target - ([519a84f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/519a84f8c21957e69e05fe58ebe72a1fb6362b4c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**series**) show the whole reading order and link neighbouring parts - ([51d0505](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/51d0505617401e29d4c6b6c8e57ac5fb4479212c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**snapper**) add semantic line breaks reader toggle - ([138c7aa](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/138c7aa791f8068cf7afe2b457f36b9d04892a5b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**tags**) use readable topic names across articles, archives and search - ([57ee84d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/57ee84d8468b67d77249b97417fbbd64cd234f96)) - [@HaoZeke](https://github.com/HaoZeke)
- (**topics**) index tags by letter and give each collection a starting point - ([a19a0ec](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a19a0ecee7cb840a31d38897c5b267053e906ab8)) - [@HaoZeke](https://github.com/HaoZeke)
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) (**webmention**) overhaul static rendering, validation, and Node fetcher - ([78e444f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/78e444fa93bb019f229fcd98236e80f52ddaa3f0)) - [@HaoZeke](https://github.com/HaoZeke)
- add a cite-this-page details block as @online - ([53d98ca](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/53d98ca4bd95562d37f2955f36612fb94bcc1dcc)) - [@HaoZeke](https://github.com/HaoZeke)
- add hover and focus permalinks on h2 and h3 - ([8121880](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/8121880138f73d82871c3cd69a144b19c2036553)) - [@HaoZeke](https://github.com/HaoZeke)
- gate MathJax, slash-to-search, reduced-motion scroll - ([aa8fcf8](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/aa8fcf837d7f40b6b8f0e6105270a1acaa1602ff)) - [@HaoZeke](https://github.com/HaoZeke)
- add Antics analytics provider support - ([952caec](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/952caec1b1f275712c672bb42fb2fccf0dd0b1fa)) - [@HaoZeke](https://github.com/HaoZeke)
- add TurtleTech comments partial (comments.turtletech.us) - ([98152f4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/98152f4af567da4842284313bfd5875c7c922ed6)) - [@HaoZeke](https://github.com/HaoZeke)
- add remark42 comment provider partial - ([d883c82](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/d883c8202bc656ed49663d61c63a406d32107b68)) - [@HaoZeke](https://github.com/HaoZeke)
- add Bluesky butterfly SVG icon - ([aac9b36](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/aac9b3638f12c889a14d2680d104cd359ec405db)) - [@HaoZeke](https://github.com/HaoZeke)
#### Bug Fixes
- (**a11y**) give comments, highlighted lines and muted text readable contrast - ([80adf73](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/80adf73d2449d8081cef53efbca9e6705043a21c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**a11y**) skip link, named controls, link underline, focus - ([20eef09](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/20eef09d445937e0e35b35d6b8c0593f366109e9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**archive**) separate article headings from titles and line up the code links - ([cb9dc6f](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cb9dc6f797ffe5a2dd93ca9009a717011059172d)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ci**) install PostCSS tools inside checkout root for Hugo npx lookup - ([bf46abd](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/bf46abdd8b668324c4e14ae1d9279ac66748dd25)) - [@HaoZeke](https://github.com/HaoZeke)
- (**ci**) resolve native dart-sass binary ahead of npm sass shim - ([da3e69d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/da3e69d6d514c79e71b5050497a4e4b73d55a76a)) - [@HaoZeke](https://github.com/HaoZeke)
- (**citations**) use the article byline in structured data and JSON Feed - ([972933b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/972933bed554d72f7cd400074f13aea64b73cada)) - [@HaoZeke](https://github.com/HaoZeke)
- (**comments**) render embed frame fallback - ([6300574](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6300574f5b9911623a3c85635bcbd1e495e8abfd)) - [@HaoZeke](https://github.com/HaoZeke)
- (**comments**) version embed widget script - ([9313769](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/93137693105a128d91ef73e9b95e62c772bef210)) - [@HaoZeke](https://github.com/HaoZeke)
- (**footer**) load footer styles, fix inline sembr button reset and spacing - ([433bd15](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/433bd15663ac0988572f63730840a60736a845ab)) - [@HaoZeke](https://github.com/HaoZeke)
- (**layout**) keep dates and durations aligned on phones and size the footer to the text - ([ffcadc1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ffcadc1b04a6a17aad8b9d70c8a9637a1a5406c2)) - [@HaoZeke](https://github.com/HaoZeke)
- (**layout**) center homepage text on narrow screens - ([9a8dca9](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9a8dca9ef210148acd5fff04b396fd0fcecedba9)) - [@HaoZeke](https://github.com/HaoZeke)
- (**layouts**) harden templates, add safe link hook, feeds, robots.txt, and subpath URLs - ([3216f64](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3216f649f68017ce658982686244e1383913cf8e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**layouts**) harden templates, add responsive image render hook, and improve accessibility - ([7570c21](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7570c2118485389ac14a793646d51af0f9d469ed)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reading**) keep numbered equations and data tables within narrow columns - ([9eb3b1b](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9eb3b1be1406ecd683ac1f18530a8e009e40ba6e)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reading**) keep sentence breaks out of TeX and dark diagrams off paper - ([0f25244](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/0f252445a3b90ef7ae510e728b8a04ce67b6827f)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reading**) contain wide equations and enlarge the footnote controls - ([4990a9a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4990a9af378d840b7649720b7c4cb9de9804ec0b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) header always links to search page, not DocSearch widget - ([7bfab5c](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7bfab5cf5ebdbcf28d01714aa9b112878586a642)) - [@HaoZeke](https://github.com/HaoZeke)
- (**sembr**) keep the reader defaults and live updates - ([be47767](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/be47767442a9c531db1c3be1d2ed25f8ba5b2a55)) - [@HaoZeke](https://github.com/HaoZeke)
- (**theme**) include checkout controls for snippets without code blocks - ([b295f02](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/b295f02b1ca884f18dfb3c1d25af927b86024d1b)) - [@HaoZeke](https://github.com/HaoZeke)
- (**theme**) keep header controls accessible by touch and keyboard - ([9f9e862](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/9f9e8625b74646e278d591c42045a7895f8659b8)) - [@HaoZeke](https://github.com/HaoZeke)
- (**theme**) guard the theme-color meta lookup - ([6329611](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/6329611c621293e214799998c59af968340502c7)) - [@HaoZeke](https://github.com/HaoZeke)
- (**tracker**) version antics script - ([cbc6934](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/cbc693491dc0f605769d36cab2f289559e0544cb)) - [@HaoZeke](https://github.com/HaoZeke)
- resolve subpath, multilingual, Disqus, webmention, and Sass review findings - ([2a9d617](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/2a9d617b6e786c34356b8ebb399f84d44ff8c3e0)) - [@HaoZeke](https://github.com/HaoZeke)
- mint cite-this-page keys with the OokCite BBT rule - ([03032a2](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/03032a2bf3b9ff961511828238ffc004f4641d52)) - [@HaoZeke](https://github.com/HaoZeke)
- do not flatten #main-content with display contents - ([f603f36](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f603f36140d0286fef2d1c10e965442e3a0fdaa5)) - [@HaoZeke](https://github.com/HaoZeke)
- pin grid items so posts share one centerline - ([32ab443](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/32ab443daddf19daebae0162a6b37c80e6db90c4)) - [@HaoZeke](https://github.com/HaoZeke)
- keep skip target on grid items - ([f1631b6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/f1631b6215f99d26c3227545a4b8b038abd72202)) - [@HaoZeke](https://github.com/HaoZeke)
- stop rendering the stale sharing-icons row - ([ee383e4](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ee383e4181f0ea0eb4d050d1ba2d774e4d266711)) - [@HaoZeke](https://github.com/HaoZeke)
- add alt text and lazy loading to post cover images - ([4871236](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4871236ed1c83e097faea57d1c627d268183c363)) - [@HaoZeke](https://github.com/HaoZeke)
- update antics default host to antics-api domain - ([e46a5a0](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e46a5a0635b3573ac633e6de305f48f17a357f73)) - [@HaoZeke](https://github.com/HaoZeke)
- center search button in nav with flex: 1 - ([04d843d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/04d843dcb53517d73d5d37da6e0e76e146e8ed27)) - [@HaoZeke](https://github.com/HaoZeke)
- span search widget across full grid with grid-column - ([987d74e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/987d74e590ca3696dbf04ded5260f0265234d08b)) - [@HaoZeke](https://github.com/HaoZeke)
- force full-width on search widget container - ([c3bfae6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c3bfae687f099d9fc4f6a93223ef04139f4e86da)) - [@HaoZeke](https://github.com/HaoZeke)
- center search widget with flexbox - ([4e79c1a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/4e79c1a518225abb6233e85162bca5d2c5d69840)) - [@HaoZeke](https://github.com/HaoZeke)
- move search widget above footer - ([a7eb58a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/a7eb58ad00eb2e3c9b40cfc4d0e69d801ec50dc3)) - [@HaoZeke](https://github.com/HaoZeke)
- DocSearch accessibility -- placeholder contrast, iframe title - ([71aab40](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/71aab40857e13a1e8edea9667026ba836ad7effb)) - [@HaoZeke](https://github.com/HaoZeke)
- accessibility -- aria labels on buttons, WCAG contrast for secondary text - ([15e9ec1](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/15e9ec198e2f37d675d30dedfee9ee6c0d9edd3d)) - [@HaoZeke](https://github.com/HaoZeke)
- update TurtleTech turtle SVG (closed arm paths) - ([815e9d6](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/815e9d6d9fa694ae8e9c40499df2da09ac9bb074)) - [@HaoZeke](https://github.com/HaoZeke)
#### Performance
- (**reading**) use precomputed sentence boundaries and ignore menu mutations - ([6794193](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/679419338c331163cca12906e64fbfcdb82c3d59)) - [@HaoZeke](https://github.com/HaoZeke)
- (**reading**) load the sentence formatter only for paragraphs it can split - ([7a8da91](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/7a8da9101246a4d48c5f1726ba27fd6634680259)) - [@HaoZeke](https://github.com/HaoZeke)
- (**search**) load the quick search dialog on demand - ([c2bf213](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/c2bf213f32c779bab21aa90b165cc3c900ffe7dc)) - [@HaoZeke](https://github.com/HaoZeke)
#### Documentation
- (**exampleSite**) add full integration demos, security policy, guides, and CI checks - ([3b4ebde](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/3b4ebdee804167c1fc42c4e20be309d72974a92c)) - [@HaoZeke](https://github.com/HaoZeke)
- (**exampleSite**) showcase ecosystem integrations, update guides, and extend CI checks - ([84ffd6e](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/84ffd6e2db5583dbb4c9502b0e25dab94c22ec9e)) - [@HaoZeke](https://github.com/HaoZeke)
- overhaul documentation, guides, and theme showcase screenshots - ([225086a](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/225086a74209e95db795fc5f2c5762d050c62789)) - [@HaoZeke](https://github.com/HaoZeke)
#### Build & Packaging
- ![BREAKING](https://img.shields.io/badge/BREAKING-red) remove legacy webpack, node2nix, eslint, and getwms submodule - ([ebfa78d](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/ebfa78d859c5bcc40de00d262aa0086f14f59cc7)) - [@HaoZeke](https://github.com/HaoZeke)
#### Refactoring
- (**analytics**) support GoatCounter, Plausible, Umami with opt-out TurtleTech attribution - ([e0c4599](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/commit/e0c459902473a4c12817313f24f9a7c67deb7cbe)) - [@HaoZeke](https://github.com/HaoZeke)


- - -

Changelog generated by [cocogitto](https://github.com/cocogitto/cocogitto).
