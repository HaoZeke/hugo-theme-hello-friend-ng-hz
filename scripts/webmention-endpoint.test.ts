// Finding out where a page takes webmentions, in its headers or in its HTML. Both can be hostile.

import assert from "node:assert/strict";
import { test } from "node:test";
import { tagsIn } from "./lib/html-tags.ts";
import { type Lookup, codedError } from "./lib/public-address.ts";
import { endpointInHeader, endpointInHtml, findEndpoint } from "./lib/webmention-endpoint.ts";

const PAGE = "https://peer.example/blog/post/";
const LINK = '<link rel="webmention" href="/wm">';

test("the endpoint in a header is that of the first link with the relation", () => {
  const headers = {
    '<https://a.example/ping>; rel="pingback", </wm>; rel="other webmention"': "https://peer.example/wm",
    "<https://a.example/wm>; rel=webmention, </wm>; rel=webmention": "https://a.example/wm",
    '<https://a.example/other>; rel="not-webmention"': undefined,
    // Quotes can have separators in them, and quotes behind a backslash.
    '<https://evil.example/wm>; title="x; rel=webmention"': undefined,
    '<https://evil.example/wm>; title="x\\"; rel=webmention"': undefined,
    '<https://a.example/wm>; title="ends\\\\"; rel="webmention"': "https://a.example/wm",
    '<https://evil.example/wm>; title="a, </fake>; rel=webmention", </wm>; REL = "WebMention"':
      "https://peer.example/wm",
    // Only the first relation of a link counts.
    '<https://evil.example/wm>; rel="alternate"; rel="webmention"': undefined,
    "<https://evil.example/wm>; rel; rel=webmention": undefined,
    '<https://a.example/wm>; rel="web\\mention"; rel=other': "https://a.example/wm",
    "<https://a.example/wm>;; hreflang=en;rel=webmention;": "https://a.example/wm",
    "</wm>": undefined,
    "": undefined,
  };
  for (const [header, endpoint] of Object.entries(headers)) {
    assert.equal(endpointInHeader(header, PAGE), endpoint, header);
  }
});

test("a link that is malformed or leads out of the web does not hide the next one", () => {
  const unusable = [
    "/a; rel=webmention",
    "</a> rel=webmention",
    '</a>; rel="webmention" x',
    "text </a>; rel=webmention",
    "<mailto:me@a.example>; rel=webmention",
    "<https://[>; rel=webmention",
    ", ,",
  ];
  for (const link of unusable) {
    assert.equal(endpointInHeader(link, PAGE), undefined, link);
    assert.equal(endpointInHeader(`${link}, </wm>; rel=webmention`, PAGE), "https://peer.example/wm", link);
  }
  for (const link of ["</a; rel=webmention", '</a>; rel="webmention']) {
    assert.equal(endpointInHeader(link, PAGE), undefined, link);
  }
});

test("the endpoint of a page is in its first link that has the relation and leads to the web", () => {
  const html = `
    <!-- <link rel="webmention" href="https://ignored.example/wm"> -->
    <html><head>
      <title><link rel="webmention" href="/in-title"></title>
      <textarea><link rel="webmention" href="/in-textarea"></textarea>
      <template><link rel="webmention" href="/in-template"></template>
      <iframe srcdoc="x"><link rel="webmention" href="/in-iframe"></iframe>
      <link rel="alternate" href="/feed.xml">
      <link rel="webmention"><link rel="webmention" href="mailto:me@peer.example">
      <area rel="webmention" href="/area">
      <link title="x > y" rel="webmention" href="/webmention/endpoint?a=1&amp;b=&amp;lt;2&amp;gt;">
    </head><body>
      <a rel="webmention" href="/later">Later</a>
    </body></html>
  `;
  assert.equal(endpointInHtml(html, PAGE), "https://peer.example/webmention/endpoint?a=1&b=&lt;2&gt;");
  const pages = {
    '<a rel="nofollow WebMention" href=" wm ">': `${PAGE}wm`,
    '<link rel="webmention" href="">': PAGE,
    "<link href=/wm rel=webmention/>": "https://peer.example/wm",
    '<base href="/sub/"><link rel="webmention" href="wm">': "https://peer.example/sub/wm",
    '<base href="https://wm.example/v2/"><base href="/"><link rel="webmention" href="wm">': "https://wm.example/v2/wm",
    '<base href="data:,"><link rel="webmention" href="wm">': `${PAGE}wm`,
    '<link rel="webmentions" href="/wm">': undefined,
  };
  for (const [page, endpoint] of Object.entries(pages)) assert.equal(endpointInHtml(page, PAGE), endpoint, page);
});

test("a page is read tag by tag, with the attributes of each", () => {
  const pages: Record<string, [string, Record<string, string>][]> = {
    "<A HREF='/a' Title=b\ndisabled>x</A >": [["a", { href: "/a", title: "b", disabled: "" }], ["/a", {}]],
    '<a title="1 > 0" data-x = "\'"title=2>': [["a", { title: "1 > 0", "data-x": "'" }]],
    // Behind an address without quotes, the slash belongs to the address.
    "<a href=https://a.example/><b class=x/><i class=x />": [
      ["a", { href: "https://a.example/" }],
      ["b", { class: "x" }],
      ["i", { class: "x" }],
    ],
    '<a / = "x" y=>': [["a", { x: "", y: "" }]],
    '<a title="&amp;lt;&#65;&#x42;&nbsp;&none;">': [["a", { title: "&lt;AB\u00A0&none;" }]],
    "1 < 2 <3> </> <x-y:z>": [["x-y:z", {}]],
    "<!-- <a> > --><!doctype html><?xml <a ?><![CDATA[<a> > ]]><b>": [["b", {}]],
    "<title><a></titles></title x><b>": [["/title", { x: "" }], ["b", {}]],
    "</template><template><a><template><a></template><a></template><b><template/><i>": [["b", {}], ["i", {}]],
    '<a title="x': [["a", { title: "x" }]],
    "<a><!-- <a>": [["a", {}]],
    "<a><script><a>": [["a", {}]],
  };
  for (const [html, expected] of Object.entries(pages)) {
    const tags = tagsIn(html).map(({ name, attributes }) => [name, Object.fromEntries(attributes)]);
    assert.deepEqual(tags, expected, html);
  }
});

test("the time for a hostile page or header grows only with its length", () => {
  const read = (text: string, find: typeof endpointInHtml) => {
    const start = performance.now();
    const endpoint = find(text, PAGE);
    // This would take minutes when every position leads to another look at all that follows.
    assert.ok(performance.now() - start < 5000, text.slice(0, 80));
    return endpoint;
  };
  const tags = ["<!--", "<script>", "<![CDATA[", "<template>", "<a ", "</a", '<a title="', "<a>", "<", "=", " "];
  for (const part of tags) {
    assert.equal(read(LINK + part.repeat(250_000), endpointInHtml), "https://peer.example/wm", part);
    assert.equal(read(`<a ${part.repeat(250_000)}`, endpointInHtml), undefined, part);
  }
  for (const part of ["<", "<>", ",", ";", '"', "\\", '"\\"', " ", "=", "a", "a=", "</a>; rel=x,"]) {
    assert.equal(read(part.repeat(100_000), endpointInHeader), undefined, part);
    assert.equal(read(`</a>; a${part.repeat(100_000)}`, endpointInHeader), undefined, part);
  }
});

const publicDns: Lookup = async () => [{ address: "93.184.216.34", family: 4 }];

/** Looks for the endpoint of a page that has this answer. */
function endpointOf(answer: () => Response, lookup = publicDns): Promise<string | undefined> {
  const timeLimit = () => AbortSignal.timeout(10_000);
  return findEndpoint(PAGE, { fetch: async () => answer(), lookup, waitFor: async () => {}, timeLimit });
}

const page = (html: string, headers: Record<string, string> = {}) =>
  new Response(new TextEncoder().encode(html), { headers });

test("a page is only read when its headers have no endpoint and it is HTML", async (t) => {
  const cancel = t.mock.fn();
  const unread = (headers: Record<string, string>) => new Response(new ReadableStream({ cancel }), { headers });
  assert.equal(await endpointOf(() => unread({ Link: "</wm>; rel=webmention" })), "https://peer.example/wm");
  assert.equal(await endpointOf(() => unread({ "Content-Type": "application/pdf" })), undefined);
  assert.equal(cancel.mock.callCount(), 2);

  assert.equal(await endpointOf(() => page(LINK, { Link: "</feed>; rel=alternate" })), "https://peer.example/wm");
  for (const type of ["", "text/html; charset=utf-8", "TEXT/HTML", "application/xhtml+xml"]) {
    assert.equal(await endpointOf(() => page(LINK, { "Content-Type": type })), "https://peer.example/wm", type);
  }
});

test("only the first megabyte of a page is read", async (t) => {
  const cancel = t.mock.fn();
  const megabyte = " ".repeat(1024 * 1024);
  const large = (...parts: string[]) => {
    const pull = (controller: ReadableStreamDefaultController) =>
      controller.enqueue(new TextEncoder().encode(parts.shift() ?? megabyte));
    return new Response(new ReadableStream({ pull, cancel }), { headers: { "Content-Length": "9999999" } });
  };
  assert.equal(await endpointOf(() => large(LINK)), "https://peer.example/wm");
  assert.equal(await endpointOf(() => large(megabyte, LINK)), undefined);
  assert.equal(cancel.mock.callCount(), 2);
});

test("an endpoint that is not public does not count", async () => {
  for (const [host, isPublic] of [["93.184.216.34", true], ["169.254.169.254", false], ["localhost", false]] as const) {
    const endpoint = `http://${host}/wm`;
    const expected = isPublic ? endpoint : undefined;
    assert.equal(await endpointOf(() => page("", { Link: `<${endpoint}>; rel="webmention"` })), expected, host);
    assert.equal(await endpointOf(() => page(`<link rel="webmention" href="${endpoint}">`)), expected, host);
  }
});

test("a page takes no webmentions when asking again would not help, and else it is asked again", async () => {
  const answerWith = (status: number, headers = {}) => () => new Response(LINK, { status, headers });
  for (const status of [400, 401, 403, 404, 410, 451]) {
    assert.equal(await endpointOf(answerWith(status)), undefined, String(status));
  }
  for (const status of [300, 408, 429, 500, 503]) {
    await assert.rejects(endpointOf(answerWith(status)), new RegExp(`status ${status}$`));
  }

  for (const location of [PAGE, "http://10.0.0.5/", "https://["]) {
    assert.equal(await endpointOf(answerWith(302, { Location: location })), undefined, location);
  }
  const failWith = (code: string) => (): never => {
    throw codedError(code, code);
  };
  assert.equal(await endpointOf(answerWith(200), async () => failWith("ENOTFOUND")()), undefined);
  await assert.rejects(endpointOf(answerWith(200), async () => failWith("EAI_AGAIN")()), { code: "EAI_AGAIN" });
  await assert.rejects(endpointOf(failWith("ECONNRESET")), { code: "ECONNRESET" });
});
