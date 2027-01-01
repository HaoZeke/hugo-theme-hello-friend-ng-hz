# Contributing to Hello Friend NG-HZ

Contributions, bug reports, accessibility improvements, and documentation updates are welcome.

- Report bugs or propose features on the [Issue Tracker](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/issues).
- Submit focused, well-described changes via [Pull Requests](https://github.com/HaoZeke/hugo-theme-hello-friend-ng-hz/pulls).

---

## Development Setup

Install the following tools before testing changes locally:

- **Hugo Extended** `>= 0.141.0`
- **Node.js** `>= 22.18`, which runs the TypeScript tests and scripts without a build step
- PostCSS, Autoprefixer, Dart Sass (`sass-embedded`), the TypeScript checker, and the test tools:

```bash
npm install --no-package-lock
```

Ensure `postcss` and `sass` (`dart-sass`) are available on `PATH` (for example from a global install or from `node_modules/.bin` and `node_modules/sass-embedded-*/dart-sass`).

---

## Testing Locally with `exampleSite`

Run the live development server from the theme root directory:

```bash
hugo server -s exampleSite --themesDir=../.. -t "$(basename "$PWD")"
```

Run a full production build to verify Dart Sass compilation, PostCSS autoprefixing, asset fingerprinting, and templates before opening a PR:

```bash
hugo --gc --minify -s exampleSite --themesDir=../.. -t "$(basename "$PWD")"
```

Verify visual and interactive changes across:

- Both **dark** and **light** themes (including toggling `#toggleTheme` and OS `prefers-color-scheme`)
- Narrow mobile (`<= 684px`), tablet (`<= 900px`), and desktop (`>= 75rem`, where the sticky TOC sidebar activates) viewports
- Print preview (`@media print`) and reduced-motion mode (`prefers-reduced-motion: reduce`)

---

## Styling, Accessibility & Performance Standards

### CSS Cascade Layers & Zero `!important`

All theme styles must participate in the canonical cascade layer order declared in `assets/scss/css/modern-normalize.css`:

```css
@layer reset, tokens, base, layout, components, utilities;
```

- **Do not use `!important`.** The stylesheet is designed so unlayered site overrides beat every theme layer cleanly without specificity escalation.
- Only minimal third-party vendor integration blocks (such as Littlefoot or DocSearch) may live outside `@layer`, with a brief comment explaining why.
- Use CSS custom properties from `assets/scss/_variables.scss` (`--bg`, `--fg`, `--fg-secondary`, `--link`, `--border`, `--border-control`, `--touch-target`, `--radius-*`, etc.) instead of hard-coding colors or magic pixels.
- Prefer CSS logical properties (`inline-size`, `block-size`, `margin-block`, `padding-inline`, `border-inline-start`, `inset-block-start`).
- Write lengths in `em` on `<html>` itself, except for the font size. Safari takes a `rem` for 16 pixels there.
- `scripts/split_fonts.py` cuts the fonts in `static/fonts/Cascadia/` into two parts and the signs out of those in `static/fonts/Inter-UI/`, and writes `assets/scss/_font_ranges.scss`. Run `uv run scripts/split_fonts.py` after a change of a font, or of the characters that a part has. The workflow `typescript.yml` cuts them as well, and compares the files.

### Accessibility (WCAG 2.2 AA)

- Maintain **>= 4.5:1** contrast for normal text and **>= 3:1** contrast for UI controls, borders, and focus indicators in **both** light and dark themes.
- Keep interactive controls at `>= 44px` (`var(--touch-target)`).
- Preserve semantic landmarks (`header`, `nav`, `main#main-content`, `footer`), the `.screen-reader-text` skip link, visible `:focus-visible` outlines, and keyboard interaction (`Tab`, `Enter`, `Escape`).
- The ring of the focus reaches 4 pixels over a control. A box with `overflow` or `content-visibility` cuts it off, so leave that room in the box, or draw the ring inside of the control with `outline-offset: -2px`.
- Respect `prefers-reduced-motion`, `prefers-contrast: more`, and `forced-colors: active`.
- `scripts/browser/accessibility.test.ts` looks at the pages with [axe-core](https://github.com/dequelabs/axe-core), in both themes, on a phone and on a wide screen. It opens everything that is folded away, each dialog, and the panels of the reader, and checks that the ring of the focus is whole. Add what is new to its lists. axe-core finds what can be measured, such as contrast, missing names, and small targets. Try the rest with the keyboard and with a screen reader.
- `npm run test:html -- exampleSite/public` reads the HTML of every page with the [Nu Html Checker](https://validator.github.io/validator/), which needs Java 17 or later. It finds the roles, names and attributes that the standard does not allow for an element. It does not know the rule `@view-transition`, so the command leaves that message out.

### Performance & Progressive Enhancement

- Do not introduce jQuery or heavy runtime libraries into the critical bundle.
- Gate optional scripts and stylesheets strictly to pages that need them (following the existing pattern for MathJax, Littlefoot, code folding, copy buttons, `#plot-ink`, and lazy DocSearch).
- Keep reading, navigation, and fallback links usable when JavaScript is disabled.
- A rule with `:has()` on a part that holds the whole text, such as `.post` or `.article-body`, may set the style of that part only. If it goes on to something in there, as `.post:has(.a) p` does, each change in the text makes browsers compute the styles of all links, pictures, paragraphs, and formulas again. Ask for a class from the template or for an element before the text instead. `scripts/browser/pages.test.ts` looks for such rules, also in the styles of your own site.
- A rule for `::highlight()` starts with `[data-highlights]`, which `assets/js/lib/reader/highlight.ts` puts on the page with the first color. Without that, browsers compute each of these colors for every element of an article, also when nothing in it is colored. On a long article, that was more than half of the time for styles and layout.
- A script that measures several elements reads all sizes first, and changes the page after that. A size that is read after a change makes the browser compute the whole page again.

### Browser Scripts

- Write new scripts in TypeScript as `assets/js/<name>.ts`, and put code that several scripts share in `assets/js/lib/`. Templates bundle them with `js.Build`.
- Hugo and Node run these files by removing the types, so use only syntax that disappears with them: no `enum`, `namespace`, or parameter properties. Write `import type` for types and keep the `.ts` ending in imports.
- Hugo does not check types. Run `npm run typecheck`.
- Test a script the way a reader uses it: open a page with `scripts/test-support/page.ts`, then type, click, and look at the page. `scripts/test-support/network.ts` answers its requests, so tests need no network.
- Some things only a browser can show: the focus, the Back button, what is downloaded, whether a page stays in its place when the scripts come, whether a page breaks a rule of WCAG, and whether the content security policy lets a script run. `npm run test:browser` checks them in Chrome on a built `exampleSite`, and in Firefox as well where browsers go different ways. Set `SITE` to test another folder or a site that is online, and `CHROME` or `FIREFOX` to use another program. For the Back button check, point `CHROME` at the full browser. The separate `chrome-headless-shell` can reload the right page but report `BackForwardCacheDisabledForDelegate` when the test asks how it got there. The tests skip what a site does not have. Name these things in `WITHOUT`, such as `WITHOUT="DocSearch, article with MathJax"`, and everything else has to be there. Start the workflow `typescript.yml` by hand with the address of a site that is online and with these names, and it opens that site in Chrome, Firefox and WebKit.
- The tests of the reader also run in Firefox and in WebKit, the engine of Safari, which divide a text into pages in ways of their own. So do those in `offline.test.ts`, because each engine has its own rules for service workers. Playwright brings both: install one with `npx playwright install webkit`, and run `ENGINE=webkit node --test scripts/browser/reader*.test.ts`. An older version of Playwright brings an older engine. The workflow `typescript.yml` names one with the oldest Safari that can open a book.
- Desktop WebKit and Chromium do not show phone browser bars, native word-selection handles, or on-screen keyboards. The workflow `mobile.yml` (`Reader on Phones`) runs the shared 14-step gesture protocol (`scripts/mobile/protocol.ts`) in Safari on an iPhone Simulator (`scripts/mobile/ios-safari.ts` via Appium XCUITest) and in Chrome on a Pixel 7 Android Emulator (`scripts/mobile/android-chrome.ts` via Playwright Android and ADB), uploading `protocol.md`, `protocol.json`, and full-device screenshots for every step. Start it by hand with `site` (and optionally `book`) to check a live deployment on both phones.
- `npm run test:packed-files` compares the packed data files of a built site with the JSON files. [Packed Search Index](docs/customization.md#packed-search-index) says how to write them.
- `assets/js/capnp/` is generated from `schema/` by the `capnpc-ts` plugin of [capnp-ts](https://github.com/HaoZeke/capnp-ts) `v0.2.5`. Change the schema and generate it again. Only add fields, so that older files stay readable. The workflow `typescript.yml` generates the code as well, and compares it. It also compares `assets/third-party/capnp/` with the version of capnp-ts that its `NOTICE` names.

---

## Adding a New Social Icon

1. Source a clean, single-color SVG icon (prefer [Feather Icons](https://feathericons.com/) or [Simple Icons](https://simpleicons.org/)) sized `width="32" height="32"` using `currentColor` for `stroke` or `fill` and an accurate `viewBox`.
2. Add an `{{- else if (eq .name "your-icon") -}}` branch in alphabetical order inside `layouts/partials/svg.html`.
3. Add the new icon name to the table in [`docs/features.md`](docs/features.md#social-icons-all-29-supported-icons).
4. Verify rendering, contrast, and hover/focus states in both light and dark themes using `exampleSite`.

---

## Branching, Commits & Releases

- Develop on topic branches branched from `develop` and merge back to `develop`.
- Write [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `security:`, `perf:`, `refactor:`, `docs:`, `test:`, `build:`, `ci:`, `chore:`) verified via [Cocogitto](https://docs.cocogitto.io/) (`cog.toml`).
- Releases merge `develop` into `main` (`--no-ff`) and tag with `v`-prefixed semver tags (`cog bump --auto`). In the new heading of `CHANGELOG.md`, let the link start at the tag before, because Cocogitto starts it at the first new commit and so leaves that one out. The page of a release comes once the tests have passed on its tag.
- A new major version has a module path of its own, since Go wants the number there. Change the end of the path in `go.mod`, in the README, and in a section of `docs/upgrading.md`. The tests on the tag load the theme by its version, and fail when the path has another number.

## Pull Request Checklist

- [ ] Conventional Commits pass (`cog check --from-latest-tag --ignore-merge-commits`).
- [ ] `npm test` and `npm run typecheck` pass with zero failures.
- [ ] `hugo --gc --minify -s exampleSite --themesDir=../.. -t "$(basename "$PWD")"` completes with zero errors or warnings, and `npm run test:browser` passes on the result.
- [ ] Tested in both light and dark modes across mobile, tablet, and desktop viewports.
- [ ] New SCSS lives in the appropriate `@layer` and introduces zero `!important` rules.
- [ ] Contrast, touch targets (`44px`), and keyboard focus meet WCAG 2.2 AA.
- [ ] Documentation (`README.md`, `docs/features.md`, `docs/customization.md`, `CHANGELOG.md`) is updated for any new or changed parameters, tokens, or features.
