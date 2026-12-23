# Upgrading

What to look at in your site when you move to a new version of the theme. The [changelog](../CHANGELOG.md) lists every change.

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

`babbler-count`, `keyboard-shortcuts`, and `smart-404` are written in TypeScript now too. Copies of templates can go on asking for the names in `.js`. But if your site has a file of its own with one of these names in `assets/js/`, rename it to `.ts`, or it no longer replaces the theme's file.

---

## From Version 2 to 3

The scripts of the theme are written in TypeScript now, and their files end in `.ts`. Hugo and Node.js read these files as they are, so your build needs no new step. If your site has only settings and pages, there is nothing to change, unless its build runs one of the theme's [commands](#commands).

### Copies of Templates

A template or partial that you copied into your `layouts/` still asks for the old names, such as `js/bundle.js`. Hugo then stops, or it leaves the script out without a message. This finds the places:

```bash
grep -rnE 'js/[A-Za-z0-9-]+\.js' layouts/
```

Copy the file from the theme again, or write `.ts` instead of `.js`. Copies can go on asking for `babbler-count.js`, `keyboard-shortcuts.js`, `ookcite-embed.js`, `sembr.js`, and `smart-404.js`, which got the new ending after version 3.0 or still have the old one.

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
