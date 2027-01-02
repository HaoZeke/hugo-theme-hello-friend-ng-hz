// The check of a built site. A site is an object here: the text of its files by their paths.

import assert from "node:assert/strict";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { readOptions } from "./check-site.ts";
import { type Result, checkSite } from "./lib/check-site/site.ts";
import { detectBasePath } from "./lib/check-site/sitemap.ts";
import { loadParser } from "./lib/html.ts";
import { folderWith, runScript } from "./test-support/folder.ts";

type Files = Record<string, string>;

const HOST = "https://example.org";

function page(title: string, content = "", head = ""): string {
  return `<!doctype html>
<html lang="en">
<head><title>${title}</title><link rel="stylesheet" href="/css/site.css">${head}</head>
<body>
<header><a href="/">Notes</a></header>
<main><h1>${title}</h1>${content}</main>
<script src="/js/site.js"></script>
</body>
</html>`;
}

function article(title: string, authors: string[], content: string): string {
  const byline = authors.map((name) => `<span class="p-author">${name}</span>`).join(" and ");
  const posting = { "@type": "BlogPosting", author: authors.map((name) => ({ name })) };
  return page(
    title,
    `<article class="h-entry"><p>By ${byline}</p>${content}</article>`,
    `<meta name="author" content="${authors.join(", ")}">
<meta name="prism.genre" content="blogentry">
<script type="application/ld+json">${JSON.stringify(posting)}</script>`,
  );
}

const PAGES: Files = {
  "/": page("Notes", '<a href="/posts/">Posts</a>'),
  "/posts/": page(
    "Posts",
    `<p class="archive-entry"><a class="archive-title" href="/posts/a/">Arrays</a>
<a class="archive-source" href="/posts/a/#article-code" aria-label="Code for Arrays">Code</a></p>`,
  ),
  "/posts/a/": article(
    "Arrays",
    ["Ada"],
    `<p class="article-terms"><a href="/tags/cpp/">C++</a></p>
<p class="series-position"><a href="/series/letters/">Letters</a> Part 1 of 2
<a href="/snippets/b/" aria-label="Next part, Bindings">Next</a></p>
<nav class="series-index"><a href="/series/letters/">All parts</a>
<a class="series-part" href="/posts/a/" aria-current="page">Arrays</a>
<a class="series-part" href="/snippets/b/">Bindings</a></nav>
<h2 id="setup">Setup</h2>
<aside id="article-code" class="post-code">Code</aside>`,
  ),
  "/snippets/b/": article(
    "Bindings",
    ["Ada", "Emmy"],
    `<p class="series-position"><a href="/series/letters/">Letters</a> Part 2 of 2
<a href="/posts/a/" aria-label="Previous part, Arrays">Previous</a></p>`,
  ),
  "/series/letters/": page(
    "Letters",
    `<p class="series-entry"><a class="series-part" href="/posts/a/">Arrays</a>
<a class="series-source" href="/posts/a/#article-code" aria-label="Code for Arrays">Code</a></p>
<p class="series-entry"><a class="series-part" href="/snippets/b/">Bindings</a></p>`,
  ),
  "/tags/cpp/": page("C++"),
  "/feeds/": page(
    "Feeds",
    '<a href="/index.xml">RSS</a> <a href="/feed.json">JSON</a> <a href="/blogroll.opml">OPML</a>',
  ),
  "/blogroll/": page(
    "Blogroll",
    `<ul class="directory-list"><li><a href="https://other.example/">Other</a></li></ul>
<a href="/blogroll.opml">OPML</a>`,
  ),
};

const sitemap = (...paths: string[]): string =>
  `<urlset>${paths.map((path) => `<url><loc>${HOST}${path}</loc></url>`).join("")}</urlset>`;

const INDEX = [
  {
    title: "Arrays",
    link: "/posts/a/",
    section: "posts",
    terms: [{ kind: "tags", title: "C++", path: "/tags/cpp/" }],
  },
  { title: "Bindings", link: "/snippets/b/", section: "snippets", terms: [] },
];

const FEED = {
  version: "https://jsonfeed.org/version/1.1",
  title: "Notes",
  home_page_url: `${HOST}/`,
  feed_url: `${HOST}/feed.json`,
  items: [
    {
      id: `${HOST}/snippets/b/`,
      url: `${HOST}/snippets/b/`,
      title: "Bindings",
      date_published: "2026-12-21T08:00:00Z",
      authors: [{ name: "Ada" }, { name: "Emmy" }],
      content_html: "<p>Text</p>",
    },
    {
      id: `${HOST}/posts/a/`,
      url: `${HOST}/posts/a/`,
      title: "Arrays",
      date_published: "2026-12-20T08:00:00.5+01:00",
      authors: [{ name: "Ada" }],
      tags: ["C++"],
      content_html: '<p id="top"><a href="#setup">Setup</a> <img src="/plot.png" alt="Plot"></p>',
    },
  ],
};

const rss = (...items: string[]): string => `<?xml version="1.0" encoding="utf-8"?>
<?xml-stylesheet type="text/css" href="/css/feed.css"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
<link>${HOST}/</link>${items.join("")}</channel>
<script xmlns="http://www.w3.org/1999/xhtml" src="/js/feed.js" defer=""></script></rss>`;

const ARRAYS = `<item><link>${HOST}/posts/a/</link>
<category>C++</category><dc:creator>Ada</dc:creator></item>`;
const BINDINGS = `<item><link>${HOST}/snippets/b/</link>
<dc:creator>Ada</dc:creator><dc:creator>Emmy</dc:creator></item>`;

const OPML = `<?xml version="1.0"?>
<opml version="2.0"><head><title>Blogroll</title></head><body>
<outline text="Other" xmlUrl="https://other.example/index.xml" htmlUrl="https://other.example/"/>
</body></opml>`;

/** A site in which everything is as it should be. */
const SITE: Files = {
  ...PAGES,
  "/sitemap.xml": sitemap(...Object.keys(PAGES)),
  "/404.html": page("Not found"),
  "/css/site.css": "body { color: black }",
  "/js/site.js": "",
  "/plot.png": "",
  "/index.json": JSON.stringify(INDEX),
  "/feed.json": JSON.stringify(FEED),
  "/index.xml": rss(BINDINGS, ARRAYS),
  "/posts/index.xml": rss(ARRAYS),
  "/css/feed.css": "",
  "/js/feed.js": "",
  "/blogroll.opml": OPML,
};

const parser = await loadParser();

/** Checks a site with the options of the command. */
function check(files: Files, ...argv: string[]): Result {
  const nameOf = (path: string): string | undefined => [path, `${path}/`].find((name) => Object.hasOwn(files, name));
  const exists = (path: string): boolean => nameOf(path) !== undefined;
  const read = (path: string): string => files[nameOf(path) ?? ""] ?? assert.fail(`There is no ${path}`);
  return checkSite({ exists, read }, readOptions(argv) ?? assert.fail("This asks for the help"), parser);
}

/** The site after a change in one file. */
function changed(path: string, from: string, to: string, files = SITE): Files {
  const text = files[path] ?? "";
  assert.ok(text.includes(from), `${path} does not have ${from}`);
  return { ...files, [path]: text.replace(from, () => to) };
}

function without(...paths: string[]): Files {
  return Object.fromEntries(Object.entries(SITE).filter(([path]) => !paths.includes(path)));
}

function withPages(pages: Files): Files {
  return { ...SITE, ...pages, "/sitemap.xml": sitemap(...Object.keys(PAGES), ...Object.keys(pages)) };
}

/** What to replace in a file, and all messages that this leads to. */
type Change = [from: string, to: string, ...messages: string[]];

function checkChanges(path: string, changes: Change[], ...argv: string[]): void {
  for (const [from, to, ...messages] of changes) {
    const { errors } = check(changed(path, from, to), ...argv);
    assert.deepEqual(errors.sort(), messages.sort(), `${path}: ${from} → ${to}`);
  }
}

/** What is wrong with the first article after this markup is added to it. */
function problemsWith(markup: string, files = SITE, ...argv: string[]): string[] {
  const { errors } = check(changed("/posts/a/", "</article>", `${markup}</article>`, files), ...argv);
  return errors.map((error) => error.replace("/posts/a/: ", "")).sort();
}

test("a site in which everything is right passes", () => {
  const { errors, ...counts } = check(SITE);
  assert.deepEqual(errors, []);
  assert.deepEqual(counts, {
    pages: 8,
    articles: 2,
    searchEntries: 2,
    feedItems: 2,
    rssFeeds: 2,
    atomFeeds: 0,
    opmlFeeds: 1,
    opdsFeeds: 0,
  });
  const required = ["index", "feed", "rss", "404", "alt"].map((name) => `--require-${name}`);
  const files = { ...SITE, "/snippets/index.xml": rss(BINDINGS) };
  assert.deepEqual(check(files, "--strict-authors", "--feed-limit=2", ...required).errors, []);
});

test("different articles need different keys for their BibTeX files", () => {
  const file = (key: string): string =>
    `<a class="cite-this-page__file" download="${key}.bib" href="/">BibTeX</a>`;
  const first = changed("/posts/a/", "</article>", file("TaylorLight2020") + "</article>");
  const both = (key: string) => changed("/snippets/b/", "</article>", file(key) + "</article>", first);
  assert.deepEqual(check(both("TaylorLight2020")).errors, [
    "/snippets/b/: citation key TaylorLight2020 also belongs to /posts/a/",
  ]);
  assert.deepEqual(check(both("TaylorLight2020b")).errors, []);
});

test("a page has one main part and one heading", () => {
  const message = "/: expected one main and one named h1";
  checkChanges("/", [
    ["<main>", "<div>", message],
    ["</main>", "</main><main></main>", message],
    ["</main>", "<h1>More</h1></main>", message],
    ["<h1>Notes</h1>", "<h1> </h1>", message],
    ["<h1>Notes</h1>", "", message],
  ]);
});

test("markup that is not safe, or has no name for a reader, is reported", () => {
  const cases: [markup: string, ...problems: string[]][] = [
    ['<h3 id="setup">Setup</h3>', "duplicate #setup"],
    ['<p onclick="go()">Go</p>', "inline event handler onclick on <p>"],
    ['<a href=" JavaScript:go()">Go</a>', "unsafe URL scheme in href on <a>"],
    ['<iframe src="data:text/html,Go"></iframe>', "unsafe URL scheme in src on <iframe>"],
    ['<form action="vbscript:go()"></form>', "unsafe URL scheme in action on <form>"],
    ['<button formaction="javascript:go()">Go</button>', "unsafe URL scheme in formaction on <button>"],
    ['<script src="/js/site.js" deferZgotmplZ></script>', "value refused by Hugo in deferzgotmplz on <script>"],
    ['<i title="ZgotmplZ"></i>', "value refused by Hugo in title on <i>"],
    [
      '<img alt="" src="/plot.png" srcset="/plot.png, #ZgotmplZ">',
      "missing /posts/a/#ZgotmplZ",
      "value refused by Hugo in srcset on <img>",
    ],
    ['<p style="width: ZgotmplZ">Wide</p>', "value refused by Hugo in style on <p>"],
    ["<script>go()</script>", "inline script without src"],
    ['<script type="module">go()</script>', "inline script without src"],
    ["<style>p { color: red ! IMPORTANT }</style>", "inline <style> uses !important"],
    ['<img src="/plot.png" role="img">', "missing alt for /plot.png"],
    ["<img>", "missing alt for undefined"],
    ["<p>\\[ x</p><p>\\]</p>", "split display math delimiter"],
    ["<p>\\begin{align} x \\end{equation}</p>", "split display math delimiter"],
    ["<p>\\[ \\begin{align} \\] \\end{align}</p>", "split display math delimiter"],
    ["<p>\\[ x \\\\]</p>", "split display math delimiter"],
    ['<input type="Checkbox" aria-label=" " title=" ">', "unlabelled checkbox"],
    ['<label for="box"> </label><input type="checkbox" id="box">', "unlabelled checkbox"],
    ['<label for="other">Wrap <input type="checkbox"></label>', "unlabelled checkbox"],
    ['<label>Wrap <button>Go</button><input type="checkbox"></label>', "unlabelled checkbox"],
    ['<i id="name"></i><input type="checkbox" aria-labelledby="name other">', "unlabelled checkbox"],
    ["<dialog><button>Close</button></dialog>", "unlabelled <dialog>"],
    ['<dialog aria-label="Find"><button> </button></dialog>', "<dialog> missing labelled close button"],
    [
      '<dialog aria-label="Keys" class="Shortcuts"><button>Close</button></dialog>',
      "shortcuts <dialog> missing <kbd> hints",
    ],
  ];
  for (const [markup, ...problems] of cases) assert.deepEqual(problemsWith(markup), problems, markup);
});

test("markup that is safe, and has a name in one of the possible ways, passes", () => {
  const dataTypes = ["application/ld+json", "Application/JSON; charset=utf-8", "text/plain", "math/tex", "importmap"];
  const cases = [
    '<img alt=""><img role="none"><img role="presentation"><img aria-hidden="true">',
    '<a href="data:text/plain,Go">Go</a>',
    '<a href="/posts/a/" title="What ZgotmplZ means">ZgotmplZ</a>',
    ...[...dataTypes, "speculationrules"].map((type) => `<script type="${type}">{}</script>`),
    '<style>/* !important */ p::before { content: "!important" }</style>',
    "<p>\\[ \\begin{align*} x \\\\[2pt] y \\end{align*} \\]</p><p><code>\\[</code></p>",
    "<p>\\[ x \\\\\\]</p>",
    '<input type="checkbox" aria-label="Wrap"><input type="checkbox" title="Wrap">',
    '<label for="box">Wrap</label><input type="checkbox" id="box">',
    '<label>Wrap <input type="hidden"><input type="checkbox"></label>',
    '<i id="name">Wrap</i><input type="checkbox" aria-labelledby="other name">',
    '<b id="keys">Keys</b><dialog aria-labelledby="keys"><button aria-label="Close"></button></dialog>',
    '<dialog aria-label="Keys" id="shortcuts"><button>Close</button><kbd>?</kbd></dialog>',
  ];
  for (const markup of cases) assert.deepEqual(problemsWith(markup), [], markup);
});

test("a site can ask for a text on every image that is not hidden from a screen reader", () => {
  const message = "missing alt for /plot.png";
  for (const text of ["", 'alt=""', 'alt=" "']) {
    assert.deepEqual(problemsWith(`<img src="/plot.png" ${text}>`, SITE, "--require-alt"), [message], text);
  }
  const hidden = '<img alt="" role="none"><img alt="" role="presentation"><img alt="" aria-hidden="true">';
  assert.deepEqual(problemsWith(hidden, SITE, "--require-alt"), []);
  checkChanges("/feed.json", [['alt=\\"Plot\\"', 'alt=\\"\\"', `feed.json /posts/a/: ${message}`]], "--require-alt");
});

test("a link on the site leads to a page or a file, and its anchor to an element", () => {
  const cases: [href: string, ...problems: string[]][] = [
    ["https://[", "invalid URL https://["],
    ["/%ZZ", "unsafe URL /%ZZ"],
    ["/a%5Cb", "unsafe URL /a%5Cb"],
    ["/%2e%2e%2fa", "unsafe URL /%2e%2e%2fa"],
    ["/posts/c/", "missing /posts/c/"],
    ["c.html", "missing /posts/a/c.html"],
    ["#%ZZ", "malformed anchor #%ZZ"],
    ["#steps:~:text=Set", "missing /posts/a/#steps"],
    ["/snippets/b#steps", "missing /snippets/b#steps"],
    ["/snippets/b/index.html#steps", "missing /snippets/b/index.html#steps"],
    ["#"],
    ["?a=1#setup"],
    ["#setup:~:text=Set"],
    ["#:~:text=Set"],
    ["/snippets/b"],
    ["/snippets/b/index.html"],
    ["/posts/%61/#setup"],
    ["/plot.png#x"],
    ["//other.example/a"],
    ["http://example.org/a", "missing /a"],
    ["http://example.org/posts/a/#setup"],
    ["https://example.org:8443/a"],
    ["mailto:ada@example.org"],
  ];
  for (const [href, ...problems] of cases) assert.deepEqual(problemsWith(`<a href="${href}">Link</a>`), problems, href);
});

test("the files that a page loads, its feeds and its copy are on the site as well", () => {
  const feeds = ["application/rss+xml", "application/atom+xml", "application/feed+json", "text/x-opml"];
  const forSearch = ["data-index", "data-index-pages", "data-index-reader", "data-index-text"];
  const forPackages = ["data-write-access-packed", "data-write-access-reader", "data-write-access-src"];
  const cases = [
    ...["script", "source", "audio", "video", "iframe", "embed"].map((tag) => `<${tag} src="/b"></${tag}>`),
    '<video poster="/b"><track src="/plot.png"></video>',
    '<video poster="/plot.png"><track src="/b"></video>',
    '<object data="/b"></object>',
    '<img alt="" src="/b">',
    '<link rel="preload Stylesheet" href="/b">',
    '<link rel="Manifest" href="/b">',
    ...[...feeds, "text/markdown"].map((type) => `<link rel="alternate" type="${type}" href="/b">`),
    ...[...forSearch, ...forPackages, "data-snapper-wasm", "data-worker"].map((name) => `<p ${name}="/b"></p>`),
  ];
  for (const markup of cases) assert.deepEqual(problemsWith(markup), ["missing /b"], markup);
  const others = [
    '<link rel="icon" href="/b">',
    '<link rel="alternate" hreflang="de" href="/b">',
    '<link rel="alternate" type="text/x-opml" href="//other.example/b">',
    '<link rel="stylesheet" href="//other.example/b">',
    '<p data-index="b"></p>',
  ];
  assert.deepEqual(problemsWith(others.join("")), []);
});

test("every version of an image is on the site, and its address can have commas inside", () => {
  const files = { ...SITE, "/plot,wide.png": "" };
  for (const tag of ['<img alt=""', "<source"]) {
    const problemsOf = (srcset: string): string[] => problemsWith(`${tag} srcset="${srcset}">`, files);
    assert.deepEqual(problemsOf("/plot.png 1x, /plot,wide.png 2x"), []);
    assert.deepEqual(problemsOf(" /plot.png 320w 200h,/plot,wide.png 640w "), []);
    assert.deepEqual(problemsOf("/plot.png, /b.png 2x,/c.png"), ["missing /b.png", "missing /c.png"]);
  }
});

/** What the policy of a site keeps from its first article after this markup is added to it. */
function blockedBy(policy: string, markup: string): string[] {
  return problemsWith(markup, { ...SITE, "/_headers": `/*\n  Content-Security-Policy: ${policy}\n` });
}

test("a page only loads what the policy for all pages allows", () => {
  const policy = [
    "default-src 'self'",
    "script-src 'self' https://*.example.net",
    "img-src 'self' data: https:",
    "frame-src https://video.example",
  ].join("; ");
  const allowed = [
    '<script src="https://cdn.example.net/app.js"></script>',
    '<iframe src="https://video.example/1"></iframe><iframe src="about:blank"></iframe>',
    '<img alt="" src="data:image/png;base64,AA=="><video poster="https://tiles.example/1.png"></video>',
    '<form action="https://other.example/send"></form>',
    '<a href="https://other.example/">Other</a>',
  ];
  for (const markup of allowed) assert.deepEqual(blockedBy(policy, markup), [], markup);
  const sound = `data:audio/mpeg;base64,${"A".repeat(100)}`;
  const blocked: [markup: string, message: string][] = [
    ['<iframe src="https://talks.example/1"></iframe>', "frame-src blocks https://talks.example/1"],
    ['<iframe src="/plot.png"></iframe>', "frame-src blocks /plot.png"],
    ['<script src="https://example.net/app.js"></script>', "script-src blocks https://example.net/app.js"],
    ['<link rel="stylesheet" href="//fonts.example/a.css">', "style-src blocks //fonts.example/a.css"],
    ['<img alt="" srcset="http://tiles.example/1.png 2x">', "img-src blocks http://tiles.example/1.png"],
    ['<object data="https://a.example/b"></object>', "object-src blocks https://a.example/b"],
    ['<p data-index="https://a.example/b"></p>', "connect-src blocks https://a.example/b"],
    ['<link rel="manifest" href="https://a.example/b">', "manifest-src blocks https://a.example/b"],
    [`<audio src="${sound}"></audio>`, `media-src blocks ${sound.slice(0, 100)}…`],
  ];
  for (const [markup, message] of blocked) assert.deepEqual(blockedBy(policy, markup), [message], markup);
});

test("a policy is read as a browser reads it", () => {
  const image = '<img alt="" src="https://a.example/b.png">';
  const message = "img-src blocks https://a.example/b.png";
  const cases: [policy: string, markup: string, ...messages: string[]][] = [
    ["", image],
    ["media-src 'none'", image],
    ["img-src 'none'", image, message],
    ["img-src", image, message],
    ["img-src 'self' b.example *.a.example https://a.example.net", image, message],
    ["IMG-SRC 'none'; img-src *", image, message],
    ["img-src *; default-src 'self'", image],
    ["img-src A.example", image],
    ["img-src a.example/images/", image],
    ["img-src a.example:8443", image, message],
    ["img-src a.example:*", image],
    ["img-src http://a.example", image],
    ["img-src http:", image],
    ["img-src *", '<img alt="" src="data:,b">', "img-src blocks data:,b"],
    ["img-src *", '<img alt="" src="http://a.example/b.png">', "img-src blocks http://a.example/b.png"],
    ["media-src blob:", '<audio src="blob:https://example.org/1"></audio>'],
    ["script-src 'self' 'nonce-a'", '<script src="https://a.example/b.js"></script>'],
    ["script-src *; script-src-elem 'self'", '<script src="//a.example"></script>', "script-src blocks //a.example"],
    ["child-src 'self'; default-src *", '<iframe src="//a.example/b"></iframe>', "frame-src blocks //a.example/b"],
    ["child-src 'none'; script-src 'self'", '<p data-worker="/plot.png"></p>', "worker-src blocks /plot.png"],
    ["script-src https:; script-src-elem *", '<p data-worker="/plot.png"></p>'],
    ["script-src 'none'; script-src-elem *", '<p data-worker="/plot.png"></p>', "worker-src blocks /plot.png"],
    ["form-action 'self'", '<form action="//a.example/b"></form>', "form-action blocks //a.example/b"],
    ["form-action 'self'", '<form action="/search/"></form>'],
  ];
  for (const [policy, markup, ...messages] of cases) assert.deepEqual(blockedBy(policy, markup), messages, policy);
});

test("the policy is the one that _headers sends with every page", () => {
  const policy = "Content-Security-Policy: default-src 'self'";
  const audio = '<audio src="https://a.example/b"></audio>';
  const cases: [headers: string, ...messages: string[]][] = [
    [`/*\n  X-Frame-Options: DENY\n  # A comment\n\n  ${policy}`, "media-src blocks https://a.example/b"],
    [`/css/*\r\n  Vary: *\r\n/*\r\n\t${policy.toLowerCase()}\r\n`, "media-src blocks https://a.example/b"],
    [`/slides/*\n  ${policy}\n/*\n  X-Frame-Options: DENY\n`],
    [`/*\n  X-Frame-Options: DENY\nhttps://b.example/*\n  ${policy}\n`],
    [`/*\n  Content-Security-Policy-Report-Only: default-src 'self'\n`],
  ];
  for (const [headers, ...messages] of cases) {
    assert.deepEqual(problemsWith(audio, { ...SITE, "/_headers": headers }), messages, headers);
  }
});

test("no cache between the site and its readers may keep the service worker", () => {
  const problem = (value: string): string =>
    `_headers: a cache can keep an old service worker, since sw.js gets "Cache-Control: ${value}"`;
  const cases: [headers: string, ...problems: string[]][] = [
    ["/*.js\n  Cache-Control: public, max-age=86400\n", problem("public, max-age=86400")],
    ["/*\n  Cache-Control: max-age=0\n/:name.js\n  cache-control: s-maxage=9\n", problem("max-age=0, s-maxage=9")],
    ["/*.js\n  Cache-Control: max-age=9\n/sw.js\n  ! Cache-Control\n  Cache-Control: public, max-age=0\n"],
    ["/*.js\n  Cache-Control: max-age=9\n/sw.js\n  Cache-Control: no-cache\n"],
    ["/*\n  Cache-Control: private, max-age=9\n"],
    ["/js/*\n  Cache-Control: max-age=9\n/*/:name.js\n  Cache-Control: max-age=9\n"],
    ["/s.\n  Cache-Control: max-age=9\n/swxjs\n  Cache-Control: max-age=9\n"],
    ["https://b.example/*\n  Cache-Control: max-age=9\n"],
    [""],
  ];
  for (const [headers, ...problems] of cases) {
    const { errors } = check({ ...SITE, "/sw.js": "", "/_headers": headers });
    assert.deepEqual(errors, problems, headers);
  }
  assert.deepEqual(check({ ...SITE, "/_headers": "/*\n  Cache-Control: max-age=9\n" }).errors, []);
});

test("speculation rules JSON and Speculation-Rules HTTP headers are validated", () => {
  const validRules = {
    prefetch: [
      {
        source: "document",
        eagerness: "moderate",
        where: {
          and: [
            { href_matches: "/*" },
            { not: { href_matches: ["/search/*", "/*.pdf"] } },
            { not: { selector_matches: "[download]" } },
          ],
        },
      },
    ],
  };
  const goodHeaders =
    '/*\n  Speculation-Rules: "/speculation-rules.json"\n\n/speculation-rules.json\n  Content-Type: application/speculationrules+json; charset=utf-8\n';
  assert.deepEqual(
    check({ ...SITE, "/_headers": goodHeaders, "/speculation-rules.json": JSON.stringify(validRules) }).errors,
    [],
  );

  const missingFileHeaders = '/*\n  Speculation-Rules: "/speculation-rules.json"\n';
  assert.deepEqual(check({ ...SITE, "/_headers": missingFileHeaders }).errors, [
    "_headers: Speculation-Rules header targets missing file /speculation-rules.json",
  ]);

  const wrongTypeHeaders =
    '/*\n  Speculation-Rules: "/speculation-rules.json"\n\n/speculation-rules.json\n  Content-Type: application/json\n';
  assert.deepEqual(
    check({ ...SITE, "/_headers": wrongTypeHeaders, "/speculation-rules.json": JSON.stringify(validRules) }).errors,
    ["_headers: /speculation-rules.json needs Content-Type: application/speculationrules+json, got application/json"],
  );

  const badHeader = "/*\n  Speculation-Rules: /speculation-rules.json\n";
  assert.deepEqual(check({ ...SITE, "/_headers": badHeader }).errors, [
    "_headers: invalid Speculation-Rules structured header value /speculation-rules.json",
  ]);

  const badCases: [doc: unknown, expected: string][] = [
    [{}, "must declare at least one prefetch or prerender rule"],
    [
      { prefetch: [{ source: "document", eagerness: "reckless" }] },
      'prefetch[0] has invalid eagerness "reckless"',
    ],
    [
      { prefetch: [{ source: "document", where: { unknown: "/*" } }] },
      'prefetch[0].where has unknown predicate "unknown"',
    ],
    [
      { prefetch: [{ source: "list", urls: [] }] },
      'prefetch[0] with source "list" needs a non-empty urls array',
    ],
  ];
  for (const [doc, expected] of badCases) {
    assert.deepEqual(check({ ...SITE, "/speculation-rules.json": JSON.stringify(doc) }).errors, [
      `speculation-rules.json: ${expected}`,
    ]);
  }
});

test("the web manifest has the names of the site, and icons that are there", () => {
  const icons = [{ src: "plot.png", sizes: "192x192 512x512" }, { src: "/plot.png", sizes: "any" }];
  const manifest = { name: "Notes", short_name: "Notes", icons };
  const files = changed("/", "</title>", '</title><link rel="manifest" href="/site.webmanifest">');
  const problemsOf = (text: string): string[] => check({ ...files, "/site.webmanifest": text }).errors;
  assert.deepEqual(problemsOf(JSON.stringify(manifest)), []);
  const cases: [change: object, message: string][] = [
    [{ name: " " }, "missing name or short_name"],
    [{ short_name: undefined }, "missing name or short_name"],
    [{ display: "popup" }, 'invalid display mode "popup"'],
    [{ start_url: " " }, "empty start_url"],
    [{ start_url: "/missing/" }, "missing /missing/"],
    [{ icons: undefined }, "missing or incomplete icons"],
    [{ icons: [] }, "missing or incomplete icons"],
    [{ icons: [{ src: "/plot.png" }] }, "missing or incomplete icons"],
    [{ icons: [{ src: "/plot.png", sizes: "192" }] }, "missing or incomplete icons"],
    [{ icons: [{ src: "/plot.png", sizes: "192x192", purpose: "invalid" }] }, "missing or incomplete icons"],
    [{ icons: [{ sizes: "any" }] }, "missing or incomplete icons"],
    [{ icons: [{ src: "/b.png", sizes: "any" }] }, "missing /b.png"],
    [{ shortcuts: "bad" }, "shortcuts must be an array"],
    [{ shortcuts: [{ name: "Posts", url: "" }] }, "shortcuts[0] needs non-empty name and url"],
    [{ shortcuts: [{ name: "Missing", url: "/missing/" }] }, "missing /missing/"],
    [
      { shortcuts: [{ name: "Posts", url: "/posts/", icons: [{ src: "/plot.png", sizes: "bad" }] }] },
      "shortcuts[0] has incomplete icons",
    ],
  ];
  for (const [change, message] of cases) {
    assert.deepEqual(problemsOf(JSON.stringify({ ...manifest, ...change })), [`site.webmanifest: ${message}`]);
  }
  assert.deepEqual(
    problemsOf(
      JSON.stringify({
        ...manifest,
        id: "/",
        start_url: "/",
        scope: "/",
        display: "standalone",
        icons: [
          { src: "/plot.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/plot.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [{ name: "Posts", short_name: "Posts", url: "/posts/", icons: [{ src: "/plot.png", sizes: "192x192" }] }],
      }),
    ),
    [],
  );
  assert.deepEqual(problemsOf("{"), ["site.webmanifest: invalid JSON"]);
  assert.deepEqual(check(files).errors, ["/: missing /site.webmanifest"]);
  assert.deepEqual(check({ ...SITE, "/site.webmanifest": "{" }).errors, []);
});

test("styles have no !important, unless the site says that a file may have it", () => {
  const files = changed("/css/site.css", "black", "black !important");
  const message = "/css/site.css: CSS bundle contains !important";
  assert.deepEqual(check(files).errors, [message]);
  assert.deepEqual(check(files, "--ignore-css", "^site").errors, [message]);
  assert.deepEqual(check(files, "--ignore-css", "/site\\.css$").errors, []);
  assert.deepEqual(check(changed("/css/site.css", "}", "/* ! important */ }")).errors, []);

  const otherStyle = { ...SITE, "/css/404.css": "p { margin: 0!important }" };
  const { errors } = check(changed("/404.html", "/css/site.css", "/css/404.css", otherStyle));
  assert.deepEqual(errors, ["/css/404.css: CSS bundle contains !important"]);
});

test("the styles that MathJax has written for formulas may have !important, and have to be there", () => {
  const link = '<link id="formula-styles" rel="stylesheet" href="/css/formulas.css">';
  const files = changed("/posts/a/", "</title>", `</title>${link}`);
  assert.deepEqual(check({ ...files, "/css/formulas.css": "mjx-math { margin: 0 !important }" }).errors, []);
  assert.deepEqual(check(files).errors, ["/posts/a/: missing /css/formulas.css"]);
});

test("with strict authors, everything about an article names the same authors", () => {
  const mention = '<div class="p-comment h-cite"><a class="p-author h-card">Grace</a></div>';
  const byline = "/posts/a/: inconsistent article byline";
  const posting = "/posts/a/: wrong BlogPosting author";
  const genre = '/posts/a/: expected prism.genre "blogentry"';
  const feed = "feed.json /posts/a/: wrong feed byline";
  const rssFeed = "/index.xml /posts/a/: wrong RSS creator";
  const everywhere = [byline, posting, feed, rssFeed, "/posts/index.xml /posts/a/: wrong RSS creator"];
  const json = '{"@type":"BlogPosting","author":[{"name":"Ada"}]}';
  const changes: Change[] = [
    ['p-author">Ada', 'p-author">Emmy', ...everywhere],
    ['p-author">Ada', 'p-author">', ...everywhere],
    ['class="h-entry"', "", byline],
    ["</article>", '<p class="h-entry"></p></article>', byline],
    ["</article>", `${mention}</article>`],
    ['class="p-author"', 'class="p-author h-card"'],
    ['content="Ada"', 'content="Emmy"', byline],
    [' content="Ada"', "", byline],
    ['content="blogentry"', 'content="article"', genre],
    [' name="prism.genre"', "", genre],
    ['{"name":"Ada"}', '{"name":"Emmy"}', posting],
    ['{"name":"Ada"}', '{"name":" "}', posting],
    ['"BlogPosting"', '"Article"', posting],
    ['"BlogPosting"', "BlogPosting", posting, "/posts/a/: invalid JSON-LD"],
    [json, "null", posting],
    [json, '{"@type":["Article","BlogPosting"],"author":"Ada"}'],
    [json, '[5,{"@type":"BlogPosting","author":[" Ada "]}]'],
    [json, '{"@graph":[{"@type":"Person"},{"@type":"BlogPosting","author":{"name":"Ada"}}]}'],
  ];
  checkChanges("/posts/a/", changes, "--strict-authors");

  const authors = '"authors":[{"name":"Ada"}],';
  checkChanges("/feed.json", [[authors, '"authors":["Emmy"],', feed], [authors, "", feed]], "--strict-authors");
  const creator = "<dc:creator>Ada</dc:creator></item>";
  const otherCreators: Change[] = [
    [creator, "<dc:creator>Emmy</dc:creator></item>", rssFeed],
    [creator, "</item>", rssFeed],
  ];
  checkChanges("/index.xml", otherCreators, "--strict-authors");
});

test("otherwise the first place with names tells the authors, and a feed may leave them out", () => {
  const problemsOf = (files: Files, ...authors: string[]): string[] => {
    const feed = changed("/feed.json", '"authors":[{"name":"Ada"}]', `"authors":${JSON.stringify(authors)}`, files);
    return check(feed, "--no-rss").errors;
  };
  const wrong = ["feed.json /posts/a/: wrong feed byline"];
  let files = changed("/posts/a/", '[{"name":"Ada"}]', '"Emmy"');
  files = changed("/posts/a/", 'content="Ada"', 'content="Grace, Ada,"', files);
  assert.deepEqual(problemsOf(files, "Ada"), []);
  assert.deepEqual(problemsOf(files, "Emmy"), wrong);
  files = changed("/posts/a/", 'class="p-author"', "", files);
  assert.deepEqual(problemsOf(files, "Emmy"), []);
  assert.deepEqual(problemsOf(files, "Grace", "Ada"), wrong);
  files = changed("/posts/a/", "BlogPosting", "Article", files);
  assert.deepEqual(problemsOf(files, "Grace", "Ada"), []);
  assert.deepEqual(problemsOf(files, "Ada", "Grace"), wrong);
  files = changed("/posts/a/", 'name="author"', "", files);
  assert.deepEqual(problemsOf(files, "Anybody"), []);

  checkChanges("/feed.json", [['"authors":[{"name":"Ada"}],', ""]]);
  checkChanges("/index.xml", [
    ["<dc:creator>Ada</dc:creator></item>", "</item>"],
    ["Ada</dc:creator></item>", "Emmy</dc:creator></item>", "/index.xml /posts/a/: wrong RSS creator"],
  ]);
});

test("the archive of a series and its parts agree about their order", () => {
  const archive = "/series/letters/";
  const order = `${archive}: wrong reading order at /posts/a/`;
  const list = `/posts/a/: wrong chapter list for ${archive}`;
  const position = `<p class="series-position"><a href="${archive}">`;
  checkChanges("/posts/a/", [
    ["Part 1 of 2", "Part 1 of 3", order],
    ["Next part,", "Next,", order],
    [
      position,
      '<p class="series-position"><a href="//other.example/">',
      "/posts/a/: invalid series navigation",
      "/posts/a/: absent from null",
      order,
      list,
    ],
    [' aria-current="page"', "", `/posts/a/: invalid reading list for ${archive}`],
    ['href="/snippets/b/">Bindings', 'href="/posts/a/">Bindings', list],
    [
      `<nav class="series-index"><a href="${archive}">`,
      '<nav class="series-index"><a>',
      "/posts/a/: invalid reading list for null",
      "/posts/a/: wrong chapter list for null",
    ],
  ]);
  checkChanges("/snippets/b/", [
    ["Previous part,", "Next part,", `${archive}: wrong reading order at /snippets/b/`],
    [position, `${position}</a></p>${position}`, "/snippets/b/: invalid series navigation"],
  ]);
  checkChanges(archive, [
    [
      'class="series-part" href="/snippets/b/"',
      'class="series-part" href="/posts/a/"',
      `${archive}: duplicate series entry`,
      `${archive}: wrong code link count for /posts/a/`,
      order,
      list,
      `/snippets/b/: absent from ${archive}`,
    ],
    [
      'class="series-part" href="/snippets/b/"',
      'class="series-part" href="//other.example/"',
      `${archive}: missing or ambiguous article link`,
      `${archive}: wrong code link count for null`,
      `${archive}: wrong reading order at null`,
      order,
      list,
      `/snippets/b/: absent from ${archive}`,
    ],
  ]);
  const { errors } = check(withPages({ "/series/numbers/": page("Numbers") }));
  assert.deepEqual(errors, ["/series/numbers/: empty series"]);

  // Localized series navigation uses a direct <span> for part numbers and rel="prev"/"next" on neighbour links.
  const frA = changed(
    "/posts/a/",
    'Part 1 of 2\n<a href="/snippets/b/" aria-label="Next part, Bindings">Next</a>',
    '<span>Partie 1 sur 2</span>\n<a href="/snippets/b/" rel="next" aria-label="Partie suivante, Bindings">Suivant</a>',
  );
  const frBoth = changed(
    "/snippets/b/",
    'Part 2 of 2\n<a href="/posts/a/" aria-label="Previous part, Arrays">Previous</a>',
    '<span>Partie 2 sur 2</span>\n<a href="/posts/a/" rel="prev" aria-label="Partie précédente, Arrays">Précédent</a>',
    frA,
  );
  assert.deepEqual(check(frBoth).errors, []);
  assert.deepEqual(
    check(changed("/posts/a/", "Partie 1 sur 2", "Partie 1 sur 3", frBoth)).errors,
    [order],
  );
});

test("a list links to the code of an article exactly when the article has code", () => {
  const link = "/posts/: wrong code link for /posts/a/";
  const count = "/posts/: wrong code link count for /posts/a/";
  const noArticle = "/posts/: missing or ambiguous article link";
  checkChanges("/posts/", [
    ["/posts/a/#article-code", "/posts/a/#setup", link],
    ["/posts/a/#article-code", "//other.example/posts/a/#article-code", link],
    [' href="/posts/a/#article-code"', "", link],
    ["Code for Arrays", "Arrays", link],
    [' aria-label="Code for Arrays"', "", link],
    ["Code for Arrays", "Code pour Arrays"],
    ["Code for Arrays", "Arrays के लिए कोड"],
    ['<a class="archive-source"', '<b class="archive-source"', link],
    ["archive-source", "source", count],
    [
      "archive-title",
      "title",
      noArticle,
      "/posts/: wrong code link for undefined",
      "/posts/: wrong code link count for undefined",
    ],
    [
      'href="/posts/a/">',
      'href="//other.example/">',
      noArticle,
      "/posts/: wrong code link for null",
      "/posts/: wrong code link count for null",
    ],
    ["</p>", '<a class="archive-title" href="/posts/a/">Arrays</a></p>', noArticle],
  ]);
  checkChanges("/posts/a/", [["post-code", "code", count, "/series/letters/: wrong code link count for /posts/a/"]]);
  const part = '<b class="series-part" aria-current="page">Arrays</b>';
  const code = '<a class="series-source" href="#article-code" aria-label="Code for Arrays">Code</a>';
  assert.deepEqual(problemsWith(`<p class="series-entry">${part} ${code}</p>`), []);
});

test("the search index has every article once, with the topics on its page", () => {
  const invalid = "index.json: invalid entry /posts/a/";
  const missing = "index.json: missing /posts/a/";
  const topic = "/posts/a/: inconsistent topic /tags/cpp/ in search";
  const topics = "/posts/a/: missing topics in search";
  const term = '{"kind":"tags","title":"C++","path":"/tags/cpp/"}';
  checkChanges("/index.json", [
    ["[", "", "index.json: invalid JSON"],
    ['"link":"/posts/a/"', '"link":"/a/"', "index.json: invalid entry /a/", missing],
    ['"link":"/posts/a/"', '"link":"https://["', "index.json: invalid entry https://[", missing],
    ['"link":"/posts/a/",', "", "index.json: invalid entry /undefined", missing],
    ['"/snippets/b/"', '"/posts/a/"', invalid, "index.json: missing /snippets/b/"],
    ['"title":"Arrays"', '"title":""', invalid, missing],
    ['"section":"posts"', '"section":"a"', invalid, missing],
    [term, "", topics],
    [`[${term}]`, "null", topics],
    [term, `${term},${term}`, topic],
    ['"kind":"tags"', '"kind":"series"', topic, topics],
    ['"C++"', '"Cpp"', topic, topics],
    ['"path":"/tags/cpp/"', '"path":"/tags/c/"', "/posts/a/: inconsistent topic /tags/c/ in search", topics],
    ['"path":"/tags/cpp/"', '"path":"//b.example/"', "/posts/a/: inconsistent topic //b.example/ in search", topics],
  ]);
  checkChanges("/tags/cpp/", [["<h1>C++", "<h1>Cpp", topic, topics]]);
  checkChanges("/posts/a/", [
    [">C++<", ">Cpp<", topic, topics],
    ['href="/tags/cpp/"', 'href="//other.example/"', topic],
  ]);
  assert.deepEqual(check({ ...SITE, "/index.json": "{}" }).errors, ["index.json: expected array"]);
});

test("the JSON feed follows its format, and its items are the articles from new to old", () => {
  const invalid = "feed.json: invalid entry /posts/a/";
  const badTags = "feed.json /posts/a/: invalid JSON Feed tags";
  const singular = "deprecated JSON Feed 1.0 singular author";
  const id = `"id":"${HOST}/posts/a/"`;
  const url = `"url":"${HOST}/posts/a/"`;
  const date = '"2026-12-20T08:00:00.5+01:00"';
  const tags = '"tags":["C++"]';
  checkChanges("/feed.json", [
    ["{", "", "feed.json: invalid JSON"],
    ['"items"', '"entries"', "feed.json: expected items array"],
    ["version/1.1", "version/1", "feed.json: expected JSON Feed 1.1 version"],
    ['"title":"Notes"', '"title":" "', "feed.json: missing feed title"],
    ['"title":"Notes"', '"title":5', "feed.json: missing feed title"],
    ['"title":"Notes"', '"title":"Notes","author":{}', `feed.json: ${singular}`],
    [`"${HOST}/"`, `"${HOST}/a/"`, `feed.json: wrong home_page_url ${HOST}/a/`],
    [`,"feed_url":"${HOST}/feed.json"`, "", "feed.json: wrong feed_url undefined"],
    [id, '"id":"a"', invalid],
    [url, '"url":"https://["', "feed.json: invalid entry https://["],
    [`${id},${url}`, `"id":"${HOST}/snippets/b/","url":"${HOST}/snippets/b/"`, "feed.json: invalid entry /snippets/b/"],
    ['"title":"Arrays"', '"title":""', invalid],
    ['"content_html":"<p id', '"content_html":"","html":"<p id', invalid],
    [date, '"2026-12-22T08:00:00Z"', invalid],
    [date, '"2026-13-20T08:00:00Z"', invalid],
    [date, '"2026-12-20"', invalid],
    [tags, '"tags":"C++"', badTags],
    [tags, '"tags":["C++"," "]', badTags],
    [tags, '"tags":[5]', badTags],
    [tags, '"author":null', `feed.json /posts/a/: ${singular}`],
    [' alt=\\"Plot\\"', "", "feed.json /posts/a/: missing alt for /plot.png"],
    ["#setup", "#steps", "feed.json /posts/a/: missing /posts/a/#steps"],
    ["/plot.png", "b.png", "feed.json /posts/a/: missing /posts/a/b.png"],
  ]);
});

test("the JSON feed has as many items as the site says, or some of the articles", () => {
  const problemsOf = (items: unknown[], ...argv: string[]): string[] =>
    check({ ...SITE, "/feed.json": JSON.stringify({ ...FEED, items }) }, ...argv).errors;
  const wrongCount = "feed.json: unexpected entry count";
  assert.deepEqual(problemsOf(FEED.items.slice(1)), []);
  assert.deepEqual(problemsOf([]), [wrongCount]);
  assert.deepEqual(problemsOf([5, ...FEED.items]), [wrongCount, "feed.json: invalid entry /undefined"]);
  assert.deepEqual(problemsOf([], "--sections=notes", "--no-index"), []);
  for (const limit of ["2", "3"]) assert.deepEqual(problemsOf(FEED.items, "--feed-limit", limit), []);
  for (const limit of ["0", "1"]) assert.deepEqual(problemsOf(FEED.items, "--feed-limit", limit), [wrongCount]);
});

test("an RSS feed has a stylesheet, its own address, and items that lead to pages of the site", () => {
  const attributes = "/index.xml: invalid <?xml-stylesheet?> attributes";
  const self = (address: string): string => `<channel><atom:link href="${address}" rel="self"/>`;
  const link = `<link>${HOST}/posts/a/</link>`;
  const creator = "Ada</dc:creator></item>";
  checkChanges("/index.xml", [
    ["<?xml-stylesheet", "<?style", "/index.xml: missing <?xml-stylesheet?> processing instruction"],
    ["text/css", "text/plain", attributes],
    [' type="text/css"', "", attributes],
    ["/css/feed.css", "", attributes],
    ['type="text/css" href="/css/feed.css"', "href = '&#x2F;css/feed.css' type = 'TEXT/CSS'"],
    ["text/css", "TEXT/XSL", "/index.xml: stylesheet /css/feed.css is XSLT, which Chrome does not run"],
    ["/css/feed.css", "/a&amp;b.css", "/index.xml: missing stylesheet /a&b.css"],
    ["/css/feed.css", "//other.example/a.css", "/index.xml: missing stylesheet //other.example/a.css"],
    ["/js/feed.js", "/js/other.js", "/index.xml: missing script /js/other.js"],
    ["script", "other"],
    ["<channel>", self(`${HOST}/index.xml`)],
    ["<channel>", self(`${HOST}/posts/index.xml`), `/index.xml: wrong self link ${HOST}/posts/index.xml`],
    ["<channel>", self("https://a.example/index.xml"), "/index.xml: wrong self link https://a.example/index.xml"],
    ["<channel>", self(""), "/index.xml: wrong self link "],
    ["<channel>", '<channel><atom:link href="https://hub.example/" rel="hub"/>'],
    [link, "", "/index.xml: missing item link"],
    [link, "<link>https://[</link>", "/index.xml: invalid item link"],
    [link, "<link>/posts/a/</link>", "/index.xml: invalid item link"],
    [link, `<link>${HOST}/%ZZ</link>`, "/index.xml: invalid item link"],
    [link, "<link>https://other.example/</link>", "/index.xml: off-origin or invalid item link https://other.example/"],
    [link, `<link>${HOST}/about/</link>`, `/index.xml: invalid item ${HOST}/about/`],
    [link, `<link>${HOST}/feeds/</link>`],
    [link, `<link>${HOST}/plot.png</link>`],
    ["<category>C++", "<category> ", "/index.xml /posts/a/: empty RSS <category>"],
    ["<category>C++</category>", "", "/index.xml /posts/a/: missing RSS <category> for tagged article"],
    [creator, "<![CDATA[ Ada ]]></dc:creator></item>"],
    [creator, "&#65;d&#x61;</dc:creator></item>"],
  ]);

  const empty = { ...SITE, "/index.xml": rss() };
  assert.deepEqual(check(empty).errors, ["/index.xml: empty RSS feed"]);
  assert.deepEqual(check(empty, "--sections=notes", "--no-index", "--no-feed").errors, []);
  assert.deepEqual(check({ ...SITE, "/index.xml": "" }, "--no-rss"), { ...check(SITE), rssFeeds: 0 });
});

test("markup that an RSS item quotes says nothing about the item", () => {
  const start = `<item><link>${HOST}/posts/a/`;
  const quotes = [
    "<content:encoded><![CDATA[</item><link>/b</link><category></category>]]></content:encoded>",
    "<description><![CDATA[<dc:creator>Emmy</dc:creator>]]></description>",
    "<description><dc:creator>Emmy</dc:creator><category></category></description>",
    '<description><atom:link href="https://a.example/index.xml" rel="self"/></description>',
  ];
  checkChanges("/posts/index.xml", quotes.map((quote) => [start, start.replace("<link>", `${quote}<link>`)]));
  const creator = "<dc:creator>Ada</dc:creator>";
  const wrong = "/posts/index.xml /posts/a/: wrong RSS creator";
  const quoted = `<description>${creator}</description>`;
  checkChanges("/posts/index.xml", [[creator, quoted, wrong]], "--strict-authors");
});

test("an OPML file has a title, and outlines with a name and web addresses", () => {
  const path = "/blogroll.opml";
  const nameless = `${path}: <outline> missing non-empty text attribute`;
  checkChanges(path, [
    ['<?xml version="1.0"?>', "", `${path}: missing XML declaration`],
    ['version="2.0"', 'version="1.0"', `${path}: expected OPML 2.0`],
    ["<title>Blogroll</title>", "", `${path}: missing <head><title>`],
    ["</body>", "", `${path}: missing <body>`],
    ["<outline", "<line", `${path}: no <outline> entries`],
    ['text="Other"', 'text=" "', nameless],
    ['text="Other"', "", nameless],
    ['xmlUrl="https:', 'xmlUrl="ftp:', `${path}: invalid xmlUrl ftp://other.example/index.xml`],
    ['htmlUrl="https://other.example/"', 'htmlUrl=""', `${path}: invalid htmlUrl `],
    ['htmlUrl="https://other.example/"', ""],
    ['version="2.0"', "version = '2.0'"],
    ['text="Other"', "text='&#79;ther'"],
  ]);
});

test("every OPML file is checked: those in the usual places, and those that a page names", () => {
  const problem = "expected OPML 2.0";
  const opml = OPML.replace('version="2.0"', "");
  for (const place of ["/index.opml", "/feeds/index.opml", "/blogroll/blogroll.opml", "/blogroll/index.opml"]) {
    const { errors, opmlFeeds } = check({ ...SITE, [place]: opml });
    assert.deepEqual([errors, opmlFeeds], [[`${place}: ${problem}`], 2]);
  }
  const link = '<link rel="alternate" type="text/x-opml" href="/a.opml">';
  const files = changed("/posts/a/", "</article>", `${link}</article>`, { ...SITE, "/a.opml": opml });
  assert.deepEqual(check(files).errors, [`/a.opml: ${problem}`]);
});

test("the page of feeds links to all of them, and the blogroll to its OPML file", () => {
  checkChanges("/feeds/", [
    ['href="/index.xml"', "", "/feeds/: missing link to /index.xml"],
    ['href="/feed.json"', "", "/feeds/: missing link to /feed.json"],
    ['href="/blogroll.opml"', "", "/feeds/: missing link to OPML feed"],
  ]);
  checkChanges("/blogroll/", [['href="/blogroll.opml"', "", "/blogroll/: missing link to OPML export"]]);

  const withoutFeeds = without("/index.xml", "/feed.json", "/blogroll.opml");
  const pages = { "/feeds/": page("Feeds"), "/blogroll/": page("Blogroll") };
  assert.deepEqual(check({ ...withoutFeeds, ...pages }).errors, []);
});

test("a site in the blogroll has a web address and a name", () => {
  const link = '<a href="https://other.example/">Other</a>';
  checkChanges("/blogroll/", [
    ["https://other", "ftp://other", "/blogroll/: unsafe external link ftp://other.example/"],
    [">Other<", "> <", "/blogroll/: unlabelled external link https://other.example/"],
    [">Other<", ' aria-label="Other"><'],
    [link, '<a href="/"></a><a></a>'],
  ]);
});

test("the page for wrong addresses has a way home, and is checked like the others", () => {
  assert.deepEqual(check(without("/404.html")).errors, []);
  assert.deepEqual(check(without("/404.html"), "--require-404").errors, ["/404.html: missing /404.html"]);
  checkChanges("/404.html", [
    ['<a href="/">', "<a>", "/404.html: missing recovery link to home"],
    ["<main>", "", "/404.html: expected one main and one named h1"],
    ["</main>", '<img></main><a href="/c/">C</a>', "/404.html: missing alt for undefined", "/404.html: missing /c/"],
  ]);
});

test("the sitemap has the home page, and only pages that are there", () => {
  const problemsOf = (xml: string): string[] => check({ ...SITE, "/sitemap.xml": xml }).errors;
  assert.deepEqual(check({}).errors, ["sitemap.xml: missing sitemap.xml"]);
  assert.deepEqual(problemsOf("<urlset></urlset>"), ["sitemap.xml: no URLs in sitemap.xml"]);
  assert.deepEqual(problemsOf("<loc>posts/</loc>"), ["sitemap.xml: invalid first URL posts/"]);
  assert.throws(() => problemsOf(sitemap("/%ZZ")), { message: `Malformed URL ${HOST}/%ZZ` });
  assert.throws(() => problemsOf(sitemap("/a%5Cb")), { message: `Unsafe URL ${HOST}/a%5Cb` });

  const withAddress = (address: string): string => `<url><loc>${address}</loc></url></urlset>`;
  checkChanges("/sitemap.xml", [
    ["</urlset>", withAddress(`${HOST}/posts/c/`), "sitemap.xml: missing file for /posts/c/"],
    ["</urlset>", withAddress("https://other.example/"), "sitemap.xml: invalid entry https://other.example/"],
    ["</urlset>", withAddress(`${HOST}/%ZZ`), `sitemap.xml: invalid entry ${HOST}/%ZZ`],
    ["</urlset>", withAddress("posts/"), "sitemap.xml: invalid entry posts/"],
    [`<url><loc>${HOST}/</loc></url>`, "", "sitemap.xml: missing home page /"],
  ]);
});

test("an article is a page below one of the sections, but not a further page of its list", () => {
  const files = withPages({ "/posts/page/2/": page("Posts"), "/notes/c/": page("Notes") });
  assert.deepEqual(check(files), { ...check(SITE), pages: 10 });
  const { articles, errors } = check(files, "--sections=/notes/, posts", "--no-index", "--no-feed");
  assert.deepEqual([articles, errors], [2, []]);
});

test("the search index and the JSON feed can be required, or left out of the check", () => {
  const missing = changed("/feeds/", 'href="/feed.json"', "", without("/index.json", "/feed.json"));
  assert.deepEqual(check(missing).errors, []);
  assert.deepEqual(check(missing, "--require-index").errors, ["index.json: missing /index.json"]);
  assert.deepEqual(check(missing, "--require-feed").errors, ["feed.json: missing /feed.json"]);

  const damaged = { ...SITE, "/index.json": "", "/feed.json": "" };
  const messages = ["index.json: invalid JSON", "feed.json: invalid JSON"];
  assert.deepEqual(check(damaged, "--require-index", "--require-feed").errors, messages);
  assert.deepEqual(check(damaged, "--no-index", "--no-feed").errors, []);

  const withoutArticles = { ...SITE, "/": page("Notes"), "/sitemap.xml": sitemap("/"), "/index.json": "[]" };
  const others = ["--no-feed", "--no-rss"];
  assert.deepEqual(check(withoutArticles, ...others).errors, []);
  const { errors } = check(withoutArticles, ...others, "--require-index");
  assert.deepEqual(errors, ["sitemap.xml: no articles in posts, snippets"]);
});

test("RSS feeds can be required where there are articles, and then every item is an article", () => {
  const files: Files = { ...SITE, "/snippets/index.xml": rss(BINDINGS) };
  assert.deepEqual(check(files, "--require-rss"), { ...check(SITE), rssFeeds: 3 });
  for (const path of ["/index.xml", "/posts/index.xml", "/snippets/index.xml"]) {
    const { [path]: _feed, ...others } = files;
    const { errors } = check(others, "--require-rss", "--sections=posts,snippets,notes");
    assert.ok(errors.includes(`${path}: missing ${path}`), errors.join("\n"));
  }
  const page = changed("/index.xml", `${HOST}/posts/a/`, `${HOST}/feeds/`, files);
  assert.deepEqual(check(page).errors, []);
  assert.deepEqual(check(page, "--require-rss").errors, [`/index.xml: invalid item ${HOST}/feeds/`]);
});

/** The site in a folder of its server, such as "/blog/". */
function inFolder(folder: string): Files {
  const move = (text: string): string =>
    text.replaceAll(`${HOST}/`, HOST + folder).replaceAll(/"\/(?!>)/g, `"${folder}`);
  return Object.fromEntries(Object.entries(SITE).map(([path, text]) => [path, move(text)]));
}

test("a site can be in a folder of its server, and its links stay in there", () => {
  const files = inFolder("/blog/");
  const options = [[], ["--base-path", "blog"], ["--base-path=/blog/"], ["--base-path= /blog "]];
  for (const argv of options) assert.deepEqual(check(files, ...argv), check(SITE), argv.join(" "));
  assert.equal(check(files, "--base-path=/").pages, 0);

  const link = '<a href="/posts/">Posts</a> <a href="/blog">Home</a>';
  const { errors } = check(changed("/posts/a/", "</article>", `${link}</article>`, files));
  assert.deepEqual(errors, ["/posts/a/: missing base path /blog/ in /posts/"]);
});

test("the base path is the innermost folder with all pages in which the first one is a file", () => {
  const cases: [files: string[], addresses: string[], folder: string][] = [
    [["/"], ["/"], "/"],
    [["/"], ["/blog/"], "/blog/"],
    [["/blog/"], ["/blog/"], "/"],
    [["/", "/blog/"], ["/blog/"], "/blog/"],
    [["/"], ["/blog/", "/posts/"], "/"],
    [["/posts/a/"], ["/a/b/posts/a/", "/a/b/posts/c/"], "/a/b/"],
    [["/"], ["/blog/", "https://other.example/", "posts/"], "/blog/"],
    [[], ["/a/b/", "/a/c/"], "/a/"],
    [["/sitemap.xml", "/en/sitemap.xml"], ["/en/sitemap.xml"], "/"],
    [["/sitemap.xml", "/en/sitemap.xml"], ["/blog/en/sitemap.xml", "/blog/de/sitemap.xml"], "/blog/"],
  ];
  for (const [files, paths, folder] of cases) {
    const addresses = paths.map((path) => (path.startsWith("/") ? HOST + path : path));
    const isIndex = paths.every((path) => path.endsWith("/sitemap.xml"));
    const exists = (path: string): boolean => files.includes(path);
    const first = new URL(addresses[0] ?? "");
    const found = detectBasePath(first, { name: "sitemap.xml", isIndex, addresses }, { exists, read: () => "" });
    assert.equal(found, folder, paths.join(" "));
  }
});

const sitemapIndex = (...paths: string[]): string =>
  `<sitemapindex>${paths.map((path) => `<sitemap><loc>${HOST}${path}</loc></sitemap>`).join("")}</sitemapindex>`;

/** The site as one language of a larger one, with all of its files in a folder such as "/en". */
function inLanguage(prefix: string): Files {
  const files = Object.entries(inFolder(`${prefix}/`));
  return Object.fromEntries(files.map(([path, text]) => [prefix + path, text]));
}

const LANGUAGES: Files = {
  ...inLanguage("/en"),
  ...inLanguage("/de"),
  "/sitemap.xml": sitemapIndex("/en/sitemap.xml", "/de/sitemap.xml"),
  "/404.html": inFolder("/en/")["/404.html"] ?? "",
};

test("every language of a site is checked, with its own search index and feeds", () => {
  const { errors, ...counts } = check(LANGUAGES, "--strict-authors", "--require-index", "--require-feed");
  assert.deepEqual(errors, []);
  assert.deepEqual(counts, {
    pages: 16,
    articles: 4,
    searchEntries: 4,
    feedItems: 4,
    rssFeeds: 4,
    atomFeeds: 0,
    opmlFeeds: 2,
    opdsFeeds: 0,
  });

  const cases: [path: string, ...change: Change][] = [
    ["/de/index.json", "[", "", "de/index.json: invalid JSON"],
    ["/de/index.json", '"/de/snippets/b/"', '"/en/snippets/b/"', "de/index.json: invalid entry /en/snippets/b/"],
    ["/de/feed.json", `"${HOST}/de/"`, `"${HOST}/en/"`, `de/feed.json: wrong home_page_url ${HOST}/en/`],
    ["/de/index.xml", " type=", " kind=", "/de/index.xml: invalid <?xml-stylesheet?> attributes"],
    ["/de/blogroll.opml", 'version="2.0"', "", "/de/blogroll.opml: expected OPML 2.0"],
    ["/de/feeds/", 'href="/de/index.xml"', "", "/de/feeds/: missing link to /de/index.xml"],
    ["/404.html", 'href="/en/"', 'href="/de/"', "/404.html: missing recovery link to home"],
  ];
  for (const [path, from, to, message] of cases) {
    const { errors } = check(changed(path, from, to, LANGUAGES));
    assert.equal(errors[0], message, `${path}: ${from} → ${to}`);
  }
});

test("the first language can be at the root of the site", () => {
  const { "/sitemap.xml": english = "", ...files } = SITE;
  const index = { "/sitemap.xml": sitemapIndex("/en/sitemap.xml", "/de/sitemap.xml"), "/en/sitemap.xml": english };
  const site = { ...files, ...inLanguage("/de"), ...index };
  assert.deepEqual(check(site), check(LANGUAGES));
  const { errors } = check(changed("/en/sitemap.xml", `<url><loc>${HOST}/</loc></url>`, "", site));
  assert.deepEqual(errors, ["/en/sitemap.xml: missing home page /"]);
});

test("an index of sitemaps names each one once, and can name further indexes", () => {
  const nested = {
    ...LANGUAGES,
    "/sitemap.xml": sitemapIndex("/en/sitemap.xml", "/more.xml"),
    "/more.xml": sitemapIndex("/de/sitemap.xml"),
  };
  assert.deepEqual(check(nested), check(LANGUAGES));

  const german = `${HOST}/de/sitemap.xml`;
  const wrong = [`${HOST}/sitemap.xml`, `${HOST}/en/sitemap.xml`, "https://other.example/sitemap.xml", "sitemap.xml"];
  for (const address of wrong) {
    const { errors } = check(changed("/more.xml", german, address, nested));
    assert.deepEqual(errors, [`/more.xml: invalid child sitemap ${address}`]);
  }
  const { errors } = check(changed("/sitemap.xml", "/de/", "/fr/", LANGUAGES));
  assert.deepEqual(errors, ["sitemap.xml: missing child sitemap /fr/sitemap.xml"]);
  const empty = check({ ...SITE, "/sitemap.xml": sitemapIndex("/en/sitemap.xml") }, "--base-path=/");
  assert.deepEqual([empty.pages, empty.errors], [0, ["sitemap.xml: missing child sitemap /en/sitemap.xml"]]);
});

test("a page is in the sitemap of one language, and each language has a home page", () => {
  const twice = `<url><loc>${HOST}/en/posts/</loc></url></urlset>`;
  const { errors } = check(changed("/de/sitemap.xml", "</urlset>", twice, LANGUAGES));
  assert.deepEqual(errors, [`/de/sitemap.xml: invalid entry ${HOST}/en/posts/`]);
  const home = `<url><loc>${HOST}/de/</loc></url>`;
  const homeless = check(changed("/de/sitemap.xml", home, "", LANGUAGES)).errors;
  assert.ok(homeless.includes("/de/sitemap.xml: missing home page /"));
});

test("each option has its usual value until it is given", () => {
  const usual = {
    folder: "public",
    sections: ["posts", "snippets"],
    basePath: undefined,
    searchIndex: "auto",
    jsonFeed: "auto",
    feedLimit: undefined,
    rss: "auto",
    atom: "auto",
    require404: false,
    requireAlt: false,
    ignoreCss: undefined,
    strictAuthors: false,
  };
  const cases: [argv: string[], changes: object][] = [
    [[], {}],
    [[""], {}],
    [["site"], { folder: "site" }],
    [["--sections", "/notes/, a/b,,notes"], { sections: ["notes", "a/b"] }],
    [["--sections="], { sections: [] }],
    [["--base-path", "blog"], { basePath: "/blog/" }],
    [["--base-path= /a/b/ "], { basePath: "/a/b/" }],
    [["--base-path=/"], { basePath: "/" }],
    [["--base-path="], { basePath: "/" }],
    [["--require-index", "--no-feed"], { searchIndex: "require", jsonFeed: "skip" }],
    [["--no-index", "--require-feed"], { searchIndex: "skip", jsonFeed: "require" }],
    [["--feed-limit", "20", "site"], { feedLimit: 20, folder: "site" }],
    [["--feed-limit=0"], { feedLimit: 0 }],
    [["--require-rss"], { rss: "require" }],
    [["--no-rss"], { rss: "skip" }],
    [["--no-rss", "--check-rss"], {}],
    [["--no-rss", "--check-rss", "--no-rss"], { rss: "skip" }],
    [["--require-atom"], { atom: "require" }],
    [["--no-atom"], { atom: "skip" }],
    [["--no-atom", "--check-atom"], {}],
    [["--no-atom", "--check-atom", "--no-atom"], { atom: "skip" }],
    [["--require-alt"], { requireAlt: true }],
    [["--require-404", "--strict-authors"], { require404: true, strictAuthors: true }],
    [["--ignore-css", "a\\.css$"], { ignoreCss: /a\.css$/ }],
    [["--ignore-css="], {}],
  ];
  for (const [argv, changes] of cases) assert.deepEqual(readOptions(argv), { ...usual, ...changes }, argv.join(" "));
  for (const flag of ["-h", "--help"]) assert.equal(readOptions(["site", flag]), undefined);
});

test("options that make no sense are refused", () => {
  const cases: [argv: string[], message: string | RegExp][] = [
    [["--require-index", "--no-index"], "Cannot combine --require-index and --no-index"],
    [["--no-feed", "--require-feed"], "Cannot combine --require-feed and --no-feed"],
    [["--require-rss", "--no-rss"], "Cannot combine --require-rss and --no-rss"],
    [["--require-atom", "--no-atom"], "Cannot combine --require-atom and --no-atom"],
    [["--feed-limit=-1"], "--feed-limit must be a whole number of at least 0"],
    [["--feed-limit", "1.5"], "--feed-limit must be a whole number of at least 0"],
    [["--feed-limit="], "--feed-limit must be a whole number of at least 0"],
    [["public", "site"], "Unexpected positional argument: site"],
    [["--sections"], /argument missing/],
    [["--no-rss=yes"], /does not take an argument/],
    [["--check-css"], /Unknown option '--check-css'/],
    [["--ignore-css=("], /Invalid regular expression/],
  ];
  for (const [argv, message] of cases) assert.throws(() => readOptions(argv), { message }, argv.join(" "));
});

/** The site on disk, where a page is the index.html in a folder. */
function onDisk(t: TestContext, files: Files): string {
  const entries = Object.entries(files).map(([path, text]) => [path.replace(/\/$/, "/index.html"), text]);
  return folderWith(t, Object.fromEntries(entries));
}

test("the command prints how much it has checked, and then what is wrong", (t) => {
  const summary =
    "Checked 9 pages, 2 articles, 2 search entries, 2 feed items, 2 RSS feeds, 0 Atom feeds, 1 OPML feeds, 0 OPDS catalogs\n";
  // The address of a page can leave out the slash at its end.
  const files = { ...SITE, "/about/": page("About"), "/sitemap.xml": sitemap(...Object.keys(PAGES), "/about") };
  const links = (...paths: string[]): string => paths.map((path) => `<a href="${path}">Link</a>`).join("");
  const siteWithLinks = (...paths: string[]): string =>
    onDisk(t, changed("/posts/a/", "</article>", `${links(...paths)}</article>`, files));

  const right = runScript("check-site.ts", siteWithLinks("/about", "/about/", "/about/index.html"));
  assert.deepEqual([right.status, right.stdout], [0, summary], right.stderr);
  const wrong = runScript("check-site.ts", siteWithLinks("/css", "/css/", "/b"), "--no-rss");
  assert.deepEqual([wrong.status, wrong.stdout], [1, summary.replace("2 RSS", "0 RSS")]);
  for (const path of ["/css", "/css/", "/b"]) assert.ok(wrong.stderr.includes(`/posts/a/: missing ${path}\n`), path);

  const folder = siteWithLinks("/..b");
  const outside = runScript("check-site.ts", folder);
  assert.deepEqual([outside.status, outside.stdout], [1, ""]);
  assert.ok(outside.stderr.includes(`Invalid site path ${join(folder, "..b")}\n`), outside.stderr);
});

test("the command shows its help, and says what is wrong with its options", () => {
  const help = runScript("check-site.ts", "--help");
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node scripts\/check-site\.ts \[publicDir\] \[options\]\n/);
  const wrong = runScript("check-site.ts", "--feed-limit=x");
  assert.deepEqual([wrong.status, wrong.stdout], [1, ""]);
  assert.match(wrong.stderr, /^--feed-limit must be a whole number of at least 0\nRun with --help for usage\.$/m);
});

test("Atom 1.0 feeds are validated when present and can be required", () => {
  const atomFeed = (selfPath: string, entries: string): string => `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">
  <title>Notes</title>
  <id>${HOST}/</id>
  <updated>2026-12-21T08:00:00Z</updated>
  <link rel="self" type="application/atom+xml" href="${HOST}${selfPath}"/>
  ${entries}
</feed>`;
  const goodEntries = `<entry>
    <title>Arrays</title>
    <id>${HOST}/posts/a/</id>
    <link rel="alternate" type="text/html" href="${HOST}/posts/a/"/>
    <published>2026-12-20T08:00:00Z</published>
    <updated>2026-12-20T08:00:00Z</updated>
    <author><name>Ada</name></author>
    <category term="C++"/>
  </entry>`;
  const withAtom: Files = {
    ...SITE,
    "/feeds/": page("Feeds", '<a href="/index.xml">RSS</a> <a href="/atom.xml">Atom</a> <a href="/feed.json">JSON</a> <a href="/blogroll.opml">OPML</a>'),
    "/atom.xml": atomFeed("/atom.xml", goodEntries),
    "/posts/atom.xml": atomFeed("/posts/atom.xml", goodEntries),
    "/snippets/atom.xml": atomFeed("/snippets/atom.xml", `<entry>
      <title>Bindings</title><id>${HOST}/snippets/b/</id>
      <link rel="alternate" type="text/html" href="${HOST}/snippets/b/"/>
      <updated>2026-12-21T08:00:00Z</updated>
      <author><name>Ada</name></author><author><name>Emmy</name></author>
    </entry>`),
  };
  const ok = check(withAtom, "--require-atom", "--strict-authors");
  assert.deepEqual([ok.atomFeeds, ok.errors], [3, []]);

  const missing = check(SITE, "--require-atom");
  assert.ok(missing.errors.includes("/atom.xml: missing /atom.xml"));
  assert.ok(missing.errors.includes("/posts/atom.xml: missing /posts/atom.xml"));

  const badAtom = check({
    ...withAtom,
    "/atom.xml": atomFeed("/wrong.xml", `<entry><title>Arrays</title><id></id><link rel="alternate" href="${HOST}/posts/a/"/><updated>bad-date</updated><author><name>Wrong</name></author></entry>`),
  });
  assert.ok(badAtom.errors.includes(`/atom.xml: wrong self link ${HOST}/wrong.xml`));
  assert.ok(badAtom.errors.includes("/atom.xml /posts/a/: missing Atom entry <id>"));
  assert.ok(badAtom.errors.includes("/atom.xml /posts/a/: invalid Atom entry <updated>"));
  assert.ok(badAtom.errors.includes("/atom.xml /posts/a/: missing Atom <category> for tagged article"));
  assert.ok(badAtom.errors.includes("/atom.xml /posts/a/: wrong Atom author"));

  /** What is wrong with the Atom feed when it has this stylesheet and this script for browsers. */
  const problemsOf = (type: string, style: string, script: string, headers = ""): string[] => {
    const shown = atomFeed("/atom.xml", `${goodEntries}<script xmlns="http://www.w3.org/1999/xhtml" src="${script}"/>`);
    const instruction = `?>\n<?xml-stylesheet type="${type}" href="${style}"?>`;
    return check({ ...withAtom, "/atom.xml": shown.replace("?>", instruction), "/_headers": headers }).errors;
  };
  assert.deepEqual(problemsOf("text/css", "/css/feed.css", "/js/feed.js"), []);
  assert.deepEqual(problemsOf("text/xsl", "/atom.xsl", "/js/feed.js"), [
    "/atom.xml: stylesheet /atom.xsl is XSLT, which Chrome does not run",
  ]);
  assert.deepEqual(problemsOf("text/css", "/css/other.css", "/js/other.js"), [
    "/atom.xml: missing stylesheet /css/other.css",
    "/atom.xml: missing script /js/other.js",
  ]);
  const sentAs = (type: string): string[] =>
    problemsOf("text/css", "/css/feed.css", "/js/feed.js", `/*.xml\n  Content-Type: ${type}\n`);
  for (const type of ["application/xml", "text/xml; charset=utf-8"]) assert.deepEqual(sentAs(type), [], type);
  const noPage = (feed: string, type: string): string =>
    `_headers: browsers show no page for ${feed} with Content-Type: ${type}, only with application/xml`;
  for (const type of ["application/atom+xml; charset=utf-8", "application/rss+xml", "application/xmlish"]) {
    const feeds = ["/index.xml", "/posts/index.xml", "/atom.xml"]; // The other Atom feeds have no stylesheet.
    assert.deepEqual(sentAs(type).sort(), feeds.map((feed) => noPage(feed, type)).sort(), type);
  }
});

test("fediverse:creator, Highwire Press citation_*, rich JSON-LD, and single LCP image are validated", () => {
  const origScript = `<script type="application/ld+json">${JSON.stringify({ "@type": "BlogPosting", author: [{ name: "Ada" }] })}</script>`;
  const richHead = `<meta name="fediverse:creator" content="@ada@mathstodon.xyz">
<meta name="citation_title" content="Arrays">
<meta name="citation_author" content="Ada">
<meta name="citation_author_orcid" content="0000-0002-2393-8056">
<meta name="citation_publication_date" content="2026/12/20">
<meta name="citation_public_url" content="${HOST}/posts/a/">
<meta name="citation_pdf_url" content="${HOST}/pdf/a-light.pdf">
<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["BlogPosting", "ScholarlyArticle"],
        author: [{ name: "Ada" }],
        timeRequired: "PT4M",
        position: 1,
        citation: [{ "@type": "CreativeWork", url: "https://doi.org/10.1000/xyz", identifier: "https://doi.org/10.1000/xyz" }],
      },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${HOST}/` }, { "@type": "ListItem", position: 2, name: "Arrays", item: `${HOST}/posts/a/` }] },
    ],
  })}</script>`;
  let okSite = changed("/posts/a/", origScript, richHead, {
    ...SITE,
    "/pdf/a-light.pdf": "%PDF-1.7",
    "/plot.png": "PNG",
  });
  okSite = changed(
    "/posts/a/",
    "</article>",
    '<img src="/plot.png" alt="Plot" fetchpriority="high" loading="eager"><img src="/plot.png" alt="Second" loading="lazy"></article>',
    okSite,
  );
  assert.deepEqual(check(okSite, "--strict-authors").errors, []);

  const brokenHead = `<meta name="fediverse:creator" content="not-a-handle">
<meta name="citation_author" content="Wrong">
<meta name="citation_author_orcid" content="https://orcid.org/0000-0002-2393-8056">
<meta name="citation_publication_date" content="Dec 20, 2026">
<meta name="citation_pdf_url" content="${HOST}/pdf/missing.pdf">
<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "BlogPosting", author: [{ name: "Ada" }], timeRequired: "4 minutes", position: 0, citation: [{ "@type": "CreativeWork", url: "not-a-url" }] },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 2, name: "Wrong", item: "/relative" }] },
    ],
  })}</script>`;
  let brokenSite = changed("/posts/a/", origScript, brokenHead, { ...SITE, "/plot.png": "PNG" });
  brokenSite = changed(
    "/posts/a/",
    "</article>",
    '<img src="/plot.png" alt="One" fetchpriority="high"><img src="/plot.png" alt="Two" fetchpriority="high"></article>',
    brokenSite,
  );
  const broken = check(brokenSite);
  for (const expected of [
    "/posts/a/: invalid fediverse:creator not-a-handle",
    "/posts/a/: wrong citation_author",
    "/posts/a/: invalid citation_author_orcid https://orcid.org/0000-0002-2393-8056",
    "/posts/a/: invalid citation_publication_date Dec 20, 2026",
    "/posts/a/: missing /pdf/missing.pdf",
    "/posts/a/: invalid JSON-LD BlogPosting timeRequired",
    "/posts/a/: invalid JSON-LD BlogPosting position",
    "/posts/a/: invalid JSON-LD BlogPosting citation",
    "/posts/a/: invalid JSON-LD BreadcrumbList",
    "/posts/a/: multiple fetchpriority=high images in main",
  ]) {
    assert.ok(broken.errors.includes(expected), `missing expected error: ${expected}\nactual: ${broken.errors.join("\n")}`);
  }
});

test("OPDS 2.0 catalogs follow the specification and link to existing books and covers", () => {
  const catalog = {
    metadata: {
      title: "Read — Notes",
      modified: "2026-12-21T08:00:00Z",
      numberOfItems: 1,
      language: "en-us",
      publisher: "Notes",
    },
    links: [
      { rel: "self", href: `${HOST}/read/opds.json`, type: "application/opds+json" },
      { rel: "start", href: `${HOST}/read/opds.json`, type: "application/opds+json" },
      { rel: "alternate", href: `${HOST}/read/`, type: "text/html" },
    ],
    publications: [
      {
        metadata: {
          "@type": "http://schema.org/Book",
          title: "Letters",
          identifier: `${HOST}/series/letters/`,
          author: [{ name: "Ada" }, { name: "Emmy" }],
          publisher: "Notes",
          language: "en-us",
          published: "2026-12-20T08:00:00Z",
          modified: "2026-12-21T08:00:00Z",
          description: "About letters.",
          subject: ["C++"],
          readingProgression: "ltr",
          accessibility: {
            accessMode: ["textual", "visual"],
            accessModeSufficient: [["textual", "visual"]],
            feature: ["displayTransformability", "readingOrder", "structuralNavigation", "tableOfContents"],
            hazard: ["none"],
            summary: "Reflowable EPUB 3 with structured headings, table of contents, and logical reading order.",
          },
        },
        links: [
          {
            rel: "http://opds-spec.org/acquisition/open-access",
            href: `${HOST}/epub/series-letters.epub`,
            type: "application/epub+zip",
          },
          { rel: "alternate", href: `${HOST}/read/?book=letters`, type: "text/html", title: "Read in browser" },
          { rel: "related", href: `${HOST}/series/letters/`, type: "text/html", title: "Series posts" },
        ],
        images: [
          { href: `${HOST}/epub/series-letters.png`, type: "image/png", width: 1600, height: 2400 },
          { href: `${HOST}/epub/series-letters.svg`, type: "image/svg+xml", width: 600, height: 900 },
        ],
      },
    ],
  };

  const withOpds: Files = withPages({
    "/": page("Notes", '<a href="/posts/">Posts</a>', '<link rel="catalog" type="application/opds+json" href="/read/opds.json">'),
    "/read/": page("Read", '<a href="/read/opds.json" type="application/opds+json">OPDS 2.0 catalog</a>'),
    "/feeds/": page(
      "Feeds",
      '<a href="/index.xml">RSS</a> <a href="/feed.json">JSON</a> <a href="/blogroll.opml">OPML</a> <a href="/read/opds.json">OPDS</a>',
    ),
  });
  withOpds["/read/opds.json"] = JSON.stringify(catalog);
  withOpds["/epub/series-letters.epub"] = "PK";
  withOpds["/epub/series-letters.png"] = "PNG";
  withOpds["/epub/series-letters.svg"] = "<svg/>";
  withOpds["/_headers"] = "/read/opds.json\n  Content-Type: application/opds+json; charset=utf-8\n";

  const ok = check(withOpds);
  assert.deepEqual([ok.opdsFeeds, ok.errors], [1, []]);

  assert.deepEqual(
    check({ ...withOpds, "/feeds/": page("Feeds", '<a href="/index.xml">RSS</a> <a href="/feed.json">JSON</a> <a href="/blogroll.opml">OPML</a>') }).errors,
    ["/feeds/: missing link to OPDS catalog"],
  );
  assert.deepEqual(
    check({ ...withOpds, "/read/": page("Read", "<p>Shelf</p>") }).errors,
    ["/read/: missing link to OPDS catalog"],
  );
  assert.deepEqual(
    check({ ...withOpds, "/_headers": "/read/opds.json\n  Content-Type: application/json\n" }).errors,
    ["_headers: /read/opds.json needs Content-Type: application/opds+json, got application/json"],
  );

  const missingEpub = { ...withOpds };
  delete missingEpub["/epub/series-letters.epub"];
  assert.deepEqual(check(missingEpub).errors, ["read/opds.json: missing /epub/series-letters.epub"]);

  const missingCover = { ...withOpds };
  delete missingCover["/epub/series-letters.png"];
  assert.deepEqual(check(missingCover).errors, ["read/opds.json: missing /epub/series-letters.png"]);

  const badCatalog = {
    metadata: { title: " ", modified: "not-a-date", numberOfItems: 2 },
    links: [{ rel: "self", href: `${HOST}/wrong.json`, type: "application/json" }],
    publications: [
      {
        metadata: {
          title: "",
          published: "2026-12-20",
          accessibility: { accessMode: [], accessModeSufficient: ["textual"] },
        },
        links: [{ rel: "alternate", href: `${HOST}/read/?book=letters`, type: "text/html" }],
        images: [],
      },
    ],
  };
  const bad = check({ ...withOpds, "/read/opds.json": JSON.stringify(badCatalog) }).errors;
  for (const expected of [
    "read/opds.json: missing metadata.title",
    "read/opds.json: invalid metadata.modified not-a-date",
    "read/opds.json: wrong self link https://example.org/wrong.json",
    "read/opds.json: metadata.numberOfItems (2) does not match publications (1)",
    "read/opds.json: publications[0] missing metadata.title",
    "read/opds.json: publications[0] invalid metadata.published 2026-12-20",
    "read/opds.json: publications[0].metadata.accessibility.accessMode must be a non-empty array of strings",
    "read/opds.json: publications[0].metadata.accessibility.accessModeSufficient must be a non-empty array of string arrays",
    "read/opds.json: publications[0] missing EPUB open-access acquisition link",
    "read/opds.json: publications[0].images must be a non-empty array when present",
  ]) {
    assert.ok(bad.includes(expected), `missing expected error: ${expected}\nactual: ${bad.join("\n")}`);
  }
});
