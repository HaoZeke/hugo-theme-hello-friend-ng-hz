// Inline cross-reference popovers (#ref, #fig, #tbl, #eq) in the book reader.

import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyCrossref } from "../assets/js/lib/reader/crossref.ts";
import type { TestChapter } from "./test-support/epub.ts";
import { click, expectElement, find, openPage, press, settle, textsOf } from "./test-support/page.ts";
import { openReader, point } from "./test-support/reader.ts";

const CHAPTERS: TestChapter[] = [
  {
    post: "https://example.com/posts/heat/",
    title: "Heat",
    body: `
      <p>See <a id="link-ref" href="#ref-doe2025">Doe (2025)</a>,
      <a id="link-fig" href="#fig-curve">Figure 1</a>,
      <a id="link-tbl" href="#tbl-values">Table 1</a>,
      <a id="link-eq" href="#eq-energy">Eq. (1)</a>,
      <a id="link-other" href="ch02.xhtml#fig-spectrum">Figure 2</a>,
      and <a id="link-sec" href="#summary">Summary</a>.</p>
      <h2 id="summary">Summary</h2>
      <p>Ordinary section text.</p>
      <figure id="fig-curve"><img alt="Cooling curve" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" /><figcaption>Figure 1: Cooling curve.</figcaption></figure>
      <table id="tbl-values"><caption>Table 1: Measured temperatures</caption><thead><tr><th>Trial</th><th>K</th></tr></thead><tbody><tr><td>1</td><td>373</td></tr></tbody></table>
      <p id="eq-energy">$$E = mc^2$$</p>
      <div id="refs" class="references csl-bib-body">
        <div id="ref-doe2025" class="csl-entry">Doe, J. (2025). Thermal dynamics. <a href="#link-ref" class="citation-backref">back</a></div>
      </div>
    `,
  },
  {
    post: "https://example.com/posts/light/",
    title: "Light",
    body: `
      <p>Light travels in waves.</p>
      <figure id="fig-spectrum"><img alt="Spectrum" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" /><figcaption>Figure 2: Visible spectrum.</figcaption></figure>
    `,
  },
];

test("classifyCrossref identifies bibliography entries, figures, tables, equations, theorems, and skips headings", (t) => {
  openPage(
    t,
    `
      <div id="refs" class="references"><div id="ref-a" class="csl-entry">Alpha (2024).</div></div>
      <figure id="fig-1"><figcaption>Plot</figcaption></figure>
      <table id="tbl-1"><tr><td>42</td></tr></table>
      <span id="eq-anchor"></span><p class="math-block"><span class="reader-tex" data-tex="$$a+b$$">$$a+b$$</span></p>
      <mjx-container id="mjx-box" display="true"><mjx-math><mjx-mtd id="mjx-eqn:2">(2)</mjx-mtd></mjx-math></mjx-container>
      <div id="thm-1" class="theorem"><p>Conservation holds.</p></div>
      <p><a id="thm--ox"></a></p><blockquote class="alert"><p>Key lemma.</p></blockquote>
      <h2 id="intro">Introduction</h2>
    `,
  );
  assert.equal(classifyCrossref("refs", find("#refs")), null);
  assert.equal(classifyCrossref("ref-a", find("#ref-a"))?.kind, "reference");
  assert.equal(classifyCrossref("fig-1", find("#fig-1"))?.kind, "figure");
  assert.equal(classifyCrossref("tbl-1", find("#tbl-1"))?.kind, "table");
  const eq = classifyCrossref("eq-anchor", find("#eq-anchor"));
  assert.equal(eq?.kind, "equation");
  assert.equal(eq?.source.className, "math-block");
  const mjx = classifyCrossref("mjx-eqn:2", find("#mjx-eqn\\:2"));
  assert.equal(mjx?.kind, "equation");
  assert.equal(mjx?.source.id, "mjx-box");
  assert.equal(classifyCrossref("thm-1", find("#thm-1"))?.kind, "theorem");
  const oxThm = classifyCrossref("thm--ox", find("#thm--ox"));
  assert.equal(oxThm?.kind, "theorem");
  assert.equal(oxThm?.source.className, "alert");
  assert.equal(classifyCrossref("intro", find("#intro")), null);
});

test("cross-reference links open inline popovers without altering chapter text or ordinary heading links", async (t) => {
  const { popover } = await openReader(t, CHAPTERS);
  const refLink = find<HTMLAnchorElement>("#link-ref");
  const figLink = find<HTMLAnchorElement>("#link-fig");
  const tblLink = find<HTMLAnchorElement>("#link-tbl");
  const eqLink = find<HTMLAnchorElement>("#link-eq");
  const otherLink = find<HTMLAnchorElement>("#link-other");
  const secLink = find<HTMLAnchorElement>("#link-sec");

  // Qualifying links stay <a> elements with reader-crossref metadata; ordinary heading links stay untouched.
  assert.equal(refLink.dataset.readerCrossref, "reference");
  assert.equal(figLink.dataset.readerCrossref, "figure");
  assert.equal(tblLink.dataset.readerCrossref, "table");
  assert.equal(eqLink.dataset.readerCrossref, "equation");
  assert.equal(otherLink.dataset.readerCrossref, "figure");
  assert.equal(secLink.dataset.readerCrossref, undefined);

  // Backlinks inside #refs are never converted into cross-reference triggers.
  assert.equal(find("#refs a.citation-backref").dataset.readerCrossref, undefined);

  // Click opens and pins the reference popover, stripping backlinks and duplicate IDs.
  click(refLink);
  await settle();
  const refPop = popover();
  assert.ok(refPop);
  assert.equal(refPop.classList.contains("reader-crossref-popover"), true);
  assert.equal(refPop.dataset.kind, "reference");
  assert.equal(refLink.getAttribute("aria-expanded"), "true");
  expectElement(document.activeElement, refPop);
  assert.match(find(".reader-crossref-popover__body", refPop).textContent ?? "", /Thermal dynamics/);
  assert.equal(refPop.querySelector(".citation-backref"), null);
  assert.equal(document.querySelectorAll("#ref-doe2025").length, 1);

  // Escape closes the pinned popover and returns focus to the triggering link.
  press(refPop, "Escape");
  await settle();
  expectElement(popover(), undefined);
  assert.equal(refLink.getAttribute("aria-expanded"), "false");
  expectElement(document.activeElement, refLink);

  // Mouse hover opens figure preview after delay and closes after leave delay.
  point("pointerenter", figLink, "mouse");
  t.mock.timers.tick(219);
  expectElement(popover(), undefined);
  t.mock.timers.tick(1);
  await settle();
  const figPop = popover();
  assert.ok(figPop);
  assert.equal(figPop.dataset.kind, "figure");
  assert.match(find(".reader-crossref-popover__body", figPop).textContent ?? "", /Cooling curve/);
  point("pointerleave", figLink, "mouse");
  t.mock.timers.tick(280);
  expectElement(popover(), undefined);

  // Table and equation popovers show their respective cloned content.
  click(tblLink);
  await settle();
  const tblPop = popover();
  assert.ok(tblPop);
  assert.equal(tblPop.dataset.kind, "table");
  assert.match(find(".reader-crossref-popover__body", tblPop).textContent ?? "", /Measured temperatures/);

  click(eqLink);
  await settle();
  const eqPop = popover();
  assert.ok(eqPop);
  assert.equal(eqPop.dataset.kind, "equation");
  assert.match(find(".reader-crossref-popover__body", eqPop).textContent ?? "", /E = mc\^2/);

  // Close button dismisses and returns focus to the link.
  const closeBtn = find<HTMLButtonElement>(".reader-crossref-popover__close", eqPop);
  closeBtn.focus();
  click(closeBtn);
  await settle();
  expectElement(popover(), undefined);
  expectElement(document.activeElement, eqLink);
});

test("cross-chapter cross-reference popover previews and jumps with jump-back chip active", async (t) => {
  const { popover } = await openReader(t, CHAPTERS);
  const otherLink = find<HTMLAnchorElement>("#link-other");

  click(otherLink);
  await settle();
  const pop = popover();
  assert.ok(pop);
  assert.equal(pop.dataset.kind, "figure");
  assert.match(find(".reader-crossref-popover__body", pop).textContent ?? "", /Visible spectrum/);

  // Clicking Jump navigates to the second chapter and activates jump-back.
  const jumpBtn = find<HTMLButtonElement>(".reader-crossref-popover__jump", pop);
  click(jumpBtn);
  await settle();
  expectElement(popover(), undefined);
  assert.equal(find("[data-reader-chapter]").textContent, "Light");
  assert.equal(find("[data-reader-jump-back]").hidden, false);
  assert.deepEqual(textsOf("[data-reader-text] h1"), ["Light"]);
});
