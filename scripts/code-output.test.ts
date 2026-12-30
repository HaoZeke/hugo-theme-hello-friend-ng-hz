// Strict sanitization and rendering for rich runnable-code outputs (SVG figures & HTML tables).

import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeHtmlOutput, sanitizeSvg } from "../assets/js/lib/code-output.ts";
import { codeResult } from "../assets/js/lib/code-result.ts";
import { openPage } from "./test-support/page.ts";

test("sanitizeSvg preserves Matplotlib geometry/styles, strips scripts/styles, and namespaces IDs", (t) => {
  openPage(t, "<div id='root'></div>");
  const raw = `<?xml version="1.0" encoding="utf-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="460.8pt" height="345.6pt" viewBox="0 0 460.8 345.6" onload="alert(1)">
  <defs>
    <style type="text/css">*{stroke-linejoin: round; stroke-linecap: butt}</style>
    <clipPath id="p1"><rect x="10" y="10" width="400" height="300"/></clipPath>
    <path id="m1" d="M 0 0 L 2 2"/>
  </defs>
  <script>alert("xss")</script>
  <foreignObject><div>bad</div></foreignObject>
  <g id="axes_1" clip-path="url(#p1)">
    <path d="M 10 20 L 300 100" style="fill: none; stroke: #1f77b4; stroke-width: 1.5; background: url(https://evil.example/a.png)" onclick="evil()"/>
    <use xlink:href="#m1" x="20" y="30"/>
    <use href="https://evil.example/sprite.svg#x"/>
    <image href="data:image/png;base64,iVBORw0KGgo=" width="10" height="10"/>
    <image href="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" width="10" height="10"/>
    <text x="50" y="50" style="font-size: 10px; text-anchor: middle">Energy (eV)</text>
  </g>
</svg>`;

  const first = sanitizeSvg(raw, "fig-1");
  const second = sanitizeSvg(raw, "fig-2");
  assert.ok(first);
  assert.ok(second);

  // Responsive viewBox preserved; fixed pt dimensions and dangerous tags stripped.
  assert.equal(first.getAttribute("viewBox"), "0 0 460.8 345.6");
  assert.equal(first.getAttribute("width"), null);
  assert.equal(first.getAttribute("height"), null);
  assert.equal(first.getAttribute("onload"), null);
  assert.equal(first.querySelector("script"), null);
  assert.equal(first.querySelector("style"), null);
  assert.equal(first.querySelector("foreignObject"), null);

  // IDs and references are namespaced per figure so multiple SVGs on one page never collide.
  assert.equal(first.querySelector("clipPath")?.getAttribute("id"), "fig-1-p1");
  assert.equal(second.querySelector("clipPath")?.getAttribute("id"), "fig-2-p1");
  assert.equal(first.querySelector("g")?.getAttribute("clip-path"), "url(#fig-1-p1)");
  assert.equal(second.querySelector("g")?.getAttribute("clip-path"), "url(#fig-2-p1)");

  const uses = [...first.querySelectorAll("use")];
  assert.equal(uses[0]?.getAttribute("href"), "#fig-1-m1");
  assert.equal(uses[1]?.getAttribute("href"), null);

  // Safe SVG styles remain while disallowed properties and event handlers are removed.
  const line = first.querySelector("g > path");
  assert.equal(line?.getAttribute("onclick"), null);
  const lineStyle = line?.getAttribute("style") ?? "";
  assert.match(lineStyle, /stroke:\s*#1f77b4/);
  assert.doesNotMatch(lineStyle, /evil\.example/);

  // Only safe raster data: images survive; data:image/svg+xml is dropped.
  const images = [...first.querySelectorAll("image")];
  assert.equal(images[0]?.getAttribute("href"), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(images[1]?.getAttribute("href"), null);
  assert.equal(first.querySelector("text")?.textContent, "Energy (eV)");
});

test("sanitizeSvg synthesizes viewBox from numeric dimensions and rejects invalid markup", (t) => {
  openPage(t, "");
  const minimal = sanitizeSvg('<svg width="200" height="100"><rect x="0" y="0" width="200" height="100"/></svg>', "s1");
  assert.ok(minimal);
  assert.equal(minimal.getAttribute("viewBox"), "0 0 200 100");
  assert.equal(sanitizeSvg("<div>not svg</div>", "s2"), null);
  assert.equal(sanitizeSvg("", "s3"), null);
});

test("sanitizeHtmlOutput strips pandas scoped styles/scripts and upgrades tables for WCAG 2.2 AA", (t) => {
  openPage(t, "<div id='host'></div>");
  const raw = `
<div>
  <style scoped>.dataframe tbody tr th:only-of-type { vertical-align: middle; }</style>
  <script>alert("xss")</script>
  <table border="1" class="dataframe" onclick="evil()" style="color: red">
    <thead>
      <tr><th></th><th>barrier_ev</th><th>method</th></tr>
    </thead>
    <tbody>
      <tr><th>0</th><td>0.42</td><td><a href="https://example.org/neb">NEB</a></td></tr>
      <tr><th>1</th><td>0.51</td><td><a href="javascript:alert(1)">bad</a></td></tr>
    </tbody>
  </table>
  <form><input type="text"><button>Go</button></form>
</div>`;

  const fragment = sanitizeHtmlOutput(raw);
  assert.ok(fragment);
  const host = document.getElementById("host");
  assert.ok(host);
  host.append(fragment);

  assert.equal(host.querySelector("style"), null);
  assert.equal(host.querySelector("script"), null);
  assert.equal(host.querySelector("form"), null);
  assert.doesNotMatch(host.textContent ?? "", /vertical-align/);

  const table = host.querySelector("table");
  assert.ok(table);
  assert.equal(table.className, "code-result__data-table");
  assert.equal(table.getAttribute("onclick"), null);
  assert.equal(table.getAttribute("style"), null);

  // Empty top-left <th> is replaced with <td>; remaining header cells receive explicit scope.
  const headCells = [...table.querySelectorAll("thead tr > *")];
  assert.deepEqual(
    headCells.map((el) => [el.tagName.toLowerCase(), el.getAttribute("scope"), el.textContent]),
    [
      ["td", null, ""],
      ["th", "col", "barrier_ev"],
      ["th", "col", "method"],
    ],
  );
  const rowHeader = table.querySelector("tbody th");
  assert.equal(rowHeader?.getAttribute("scope"), "row");

  // Safe https links get rel/target; javascript: href is stripped.
  const links = [...table.querySelectorAll("a")];
  assert.equal(links[0]?.getAttribute("href"), "https://example.org/neb");
  assert.equal(links[0]?.getAttribute("rel"), "noopener noreferrer");
  assert.equal(links[1]?.getAttribute("href"), null);
});

test("codeResult numbers PNG and SVG plots sequentially and wraps HTML tables in focusable regions", (t) => {
  openPage(t, "<div id='wrap'></div>");
  const wrap = document.getElementById("wrap");
  assert.ok(wrap);
  const result = codeResult(wrap, "block 1");
  let closed = false;
  const fakeBitmap = {
    width: 320,
    height: 240,
    close: () => {
      closed = true;
    },
  } as unknown as ImageBitmap;

  result.show("", [
    { kind: "plot", image: fakeBitmap },
    { kind: "svg", svg: '<svg viewBox="0 0 100 50"><circle cx="25" cy="25" r="10"/></svg>', title: "Force curve" },
    { kind: "html", html: "<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>", title: "Summary" },
  ]);

  assert.equal(closed, true);
  const items = [...wrap.querySelectorAll(".code-result__content > *")];
  assert.deepEqual(
    items.map((el) => [el.className, el.getAttribute("aria-label")]),
    [
      ["code-result__plot", "Plot 1 of block 1"],
      ["code-result__figure", "Plot 2 of block 1: Force curve"],
      ["code-result__table", "Table 1 of block 1: Summary"],
    ],
  );

  const svg = wrap.querySelector("svg.code-result__plot--svg");
  assert.ok(svg);
  assert.equal(svg.getAttribute("role"), "img");
  assert.equal(svg.getAttribute("aria-label"), "Plot 2 of block 1: Force curve");
  assert.equal(wrap.querySelector(".code-result__figure figcaption")?.textContent, "Force curve");

  const scroller = wrap.querySelector(".code-result__table-scroll");
  assert.equal(scroller?.getAttribute("tabindex"), "0");
  assert.equal(scroller?.getAttribute("role"), "region");
  assert.equal(scroller?.getAttribute("aria-label"), "Table 1 of block 1: Summary");
  assert.equal(wrap.querySelector(".code-result__table figcaption")?.textContent, "Summary");
});
