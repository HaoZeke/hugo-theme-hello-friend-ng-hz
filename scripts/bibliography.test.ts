// Per-post bibliography drawer: BibTeX & CSL parsing, all 6 citation formatters,
// OokCite enrichment merging, and progressive-enhancement drawer interactions.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatApa,
  formatBiblatex,
  formatBibtex,
  formatCslJson,
  formatEntries,
  formatIeee,
  formatRis,
  mergeBibtexRecords,
  mountBibliographyDrawer,
  normalizeDoi,
  parseBibtex,
  parseCslEntry,
  parseProseAuthors,
  parseRawEntries,
} from "../assets/js/lib/bibliography.ts";
import { click, find, openPage, settle, until } from "./test-support/page.ts";

test("normalizeDoi strips protocol prefixes and trailing punctuation while rejecting invalid values", () => {
  assert.equal(normalizeDoi("https://doi.org/10.1063/5.0304911."), "10.1063/5.0304911");
  assert.equal(normalizeDoi("http://dx.doi.org/10.1021/acs.jctc.1c00462)."), "10.1021/acs.jctc.1c00462");
  assert.equal(normalizeDoi("doi: 10.1002/jcc.23910;"), "10.1002/jcc.23910");
  assert.equal(normalizeDoi("10.1000/foo(bar)"), "10.1000/foo(bar)");
  assert.equal(normalizeDoi("https://example.com/not-a-doi"), "");
});

test("parseBibtex handles nested braces, quoted values, accents, corporate authors, and directives", () => {
  const raw = `
@preamble{"ignored"}
@comment{skip me}
@article{asgeirsson2021neb,
  author = {{\\'A}sgeirsson, Vilhj{\\'a}lmur and J{\\'o}nsson, Hannes and others},
  title = {{Nudged Elastic Band} Method for {Molecular} Reactions},
  journal = "Journal of Chemical Theory and Computation",
  year = 2021,
  volume = {17},
  number = {8},
  pages = {4929--4945},
  doi = {https://doi.org/10.1021/acs.jctc.1c00462}
}
@software{numpy2026,
  author = {{NumPy Developers}},
  title = {NumPy: Fundamental package for scientific computing},
  date = {2026-01-15},
  url = {https://numpy.org/}
}
`;
  const parsed = parseBibtex(raw);
  assert.equal(parsed.length, 2);

  const first = parsed[0];
  assert.ok(first);
  assert.equal(first.key, "asgeirsson2021neb");
  assert.equal(first.type, "article-journal");
  assert.equal(first.title, "Nudged Elastic Band Method for Molecular Reactions");
  assert.equal(first.containerTitle, "Journal of Chemical Theory and Computation");
  assert.equal(first.year, "2021");
  assert.equal(first.volume, "17");
  assert.equal(first.issue, "8");
  assert.equal(first.pages, "4929-4945");
  assert.equal(first.doi, "10.1021/acs.jctc.1c00462");
  assert.equal(first.etAl, true);
  assert.deepEqual(first.authors, [
    { family: "Ásgeirsson", given: "Vilhjálmur" },
    { family: "Jónsson", given: "Hannes" },
  ]);

  const second = parsed[1];
  assert.ok(second);
  assert.equal(second.type, "software");
  assert.equal(second.year, "2026");
  assert.deepEqual(second.authors, [{ literal: "NumPy Developers" }]);
});

test("parseProseAuthors distinguishes Chicago, APA, et al., and non-inverted author lists", () => {
  assert.deepEqual(parseProseAuthors("Goswami, Rohit, Miha Gunde, and Hannes Jónsson"), {
    authors: [
      { family: "Goswami", given: "Rohit" },
      { family: "Gunde", given: "Miha" },
      { family: "Jónsson", given: "Hannes" },
    ],
    etAl: false,
  });
  assert.deepEqual(parseProseAuthors("Bigi, Filippo, Joseph W. Abbott, et al."), {
    authors: [
      { family: "Bigi", given: "Filippo" },
      { family: "Abbott", given: "Joseph W." },
    ],
    etAl: true,
  });
  assert.deepEqual(parseProseAuthors("Doe, J., & Rivera, A."), {
    authors: [
      { family: "Doe", given: "J." },
      { family: "Rivera", given: "A." },
    ],
    etAl: false,
  });
  assert.deepEqual(parseProseAuthors("Jane Doe, Alex Rivera"), {
    authors: [
      { family: "Doe", given: "Jane" },
      { family: "Rivera", given: "Alex" },
    ],
    etAl: false,
  });
});

test("parseRawEntries parses Pandoc Chicago entries, repeat-author dashes, books, APA, CSL-JSON, and bare DOIs", () => {
  const entries = parseRawEntries([
    {
      id: "ref-goswami2026a",
      key: "goswami2026a",
      doi: "10.1016/j.mex.2026.103899",
      italic: "MethodsX",
      text: 'Goswami, Rohit. 2026a. “Reproducible Orchestration of Best Practices.” MethodsX 16: 103899. https://doi.org/10.1016/j.mex.2026.103899.',
    },
    {
      id: "ref-goswami2026b",
      key: "goswami2026b",
      doi: "10.1016/j.mex.2026.103851",
      italic: "MethodsX",
      text: '———. 2026b. “Two-Dimensional RMSD Projections.” MethodsX 16 (March): 103851. https://doi.org/10.1016/j.mex.2026.103851.',
    },
    {
      id: "ref-hastie2009",
      key: "hastie2009",
      italic: "The Elements of Statistical Learning",
      text: "Hastie, Trevor, Robert Tibshirani, and Jerome Friedman. 2009. The Elements of Statistical Learning. Springer.",
    },
    {
      id: "ref-apa",
      key: "apa2024",
      italic: "Journal of Open Tooling",
      text: "Doe, J., & Rivera, A. (2024). Deterministic pipelines. Journal of Open Tooling, 9(2), 10-25.",
    },
    {
      id: "ref-local",
      key: "local2025",
      csl: {
        id: "local2025",
        type: "paper-conference",
        title: "Fast Graph Indexing",
        author: [{ family: "Lee", given: "Min" }],
        issued: { "date-parts": [[2025]] },
        "container-title": "Proceedings of SciPy",
        DOI: "10.25080/scipy-2025",
      },
    },
    {
      key: "doi-only",
      doi: "10.5281/zenodo.0000001",
      text: "https://doi.org/10.5281/zenodo.0000001",
    },
  ]);

  assert.equal(entries.length, 6);

  // First Chicago entry
  assert.deepEqual(entries[0]?.authors, [{ family: "Goswami", given: "Rohit" }]);
  assert.equal(entries[0]?.year, "2026");
  assert.equal(entries[0]?.title, "Reproducible Orchestration of Best Practices");
  assert.equal(entries[0]?.containerTitle, "MethodsX");
  assert.equal(entries[0]?.volume, "16");
  assert.equal(entries[0]?.pages, "103899");

  // Repeat-author ———. inherits Goswami, Rohit and parses (March) as month
  assert.deepEqual(entries[1]?.authors, [{ family: "Goswami", given: "Rohit" }]);
  assert.equal(entries[1]?.year, "2026");
  assert.equal(entries[1]?.month, "March");
  assert.equal(entries[1]?.pages, "103851");

  // Book entry
  assert.equal(entries[2]?.type, "book");
  assert.equal(entries[2]?.title, "The Elements of Statistical Learning");
  assert.equal(entries[2]?.publisher, "Springer");

  // APA entry
  assert.equal(entries[3]?.type, "article-journal");
  assert.equal(entries[3]?.title, "Deterministic pipelines");
  assert.equal(entries[3]?.containerTitle, "Journal of Open Tooling");
  assert.equal(entries[3]?.volume, "9");
  assert.equal(entries[3]?.issue, "2");
  assert.equal(entries[3]?.pages, "10-25");

  // Local CSL-JSON entry
  assert.equal(entries[4]?.type, "paper-conference");
  assert.equal(entries[4]?.containerTitle, "Proceedings of SciPy");
  assert.equal(entries[4]?.doi, "10.25080/scipy-2025");

  // Standalone DOI fallback
  assert.equal(entries[5]?.type, "webpage");
  assert.equal(entries[5]?.doi, "10.5281/zenodo.0000001");
  assert.equal(entries[5]?.url, "https://doi.org/10.5281/zenodo.0000001");
});

test("all 6 formatters emit valid BibTeX, BibLaTeX, CSL-JSON, RIS, APA, and IEEE", () => {
  const entries = parseRawEntries([
    {
      key: "doe2026",
      doi: "10.5281/zenodo.0000001",
      italic: "Journal of Open & Reproducible Tooling",
      text: 'Doe, Jane, and Alex Rivera. 2026. "Workflows & 100% Benchmarks." Journal of Open & Reproducible Tooling 12 (3): 45–62. https://doi.org/10.5281/zenodo.0000001.',
    },
    {
      key: "verbatim2025",
      bibtex: "@article{verbatim2025,\n  title = {Exact Verbatim Entry},\n  author = {Smith, Ada},\n  year = {2025},\n  journal = {Science}\n}",
    },
  ]);

  const bibtex = formatBibtex(entries);
  assert.match(bibtex, /@article\{doe2026,/);
  assert.match(bibtex, /title = \{Workflows \\& 100\\% Benchmarks\}/);
  assert.match(bibtex, /journal = \{Journal of Open \\& Reproducible Tooling\}/);
  assert.match(bibtex, /pages = \{45--62\}/);
  assert.match(bibtex, /@article\{verbatim2025,\n {2}title = \{Exact Verbatim Entry\}/);

  const biblatex = formatBiblatex(entries);
  assert.match(biblatex, /journaltitle = \{Journal of Open \\& Reproducible Tooling\}/);
  assert.match(biblatex, /date = \{2026\}/);
  assert.match(biblatex, /journaltitle = \{Science\}/);

  const csl = JSON.parse(formatCslJson(entries)) as Record<string, unknown>[];
  assert.equal(csl.length, 2);
  assert.equal(csl[0]?.id, "doe2026");
  assert.equal(csl[0]?.DOI, "10.5281/zenodo.0000001");
  assert.deepEqual(csl[0]?.issued, { "date-parts": [[2026]] });

  const ris = formatRis(entries);
  assert.ok(ris.includes("\r\n"));
  assert.match(ris, /^TY {2}- JOUR\r\n/m);
  assert.match(ris, /^AU {2}- Doe, Jane\r\nAU {2}- Rivera, Alex\r\n/m);
  assert.match(ris, /^SP {2}- 45\r\nEP {2}- 62\r\n/m);
  assert.match(ris, /^DO {2}- 10\.5281\/zenodo\.0000001\r\n/m);
  assert.match(ris, /^ER {2}- \r\n/m);

  const apa = formatApa(entries);
  assert.match(apa, /Doe, J\., & Rivera, A\. \(2026\)\. Workflows & 100% Benchmarks\. Journal of Open & Reproducible Tooling, 12\(3\), 45-62\. https:\/\/doi\.org\/10\.5281\/zenodo\.0000001/);

  const ieee = formatIeee(entries);
  assert.match(ieee, /^\[1\] J\. Doe and A\. Rivera, "Workflows & 100% Benchmarks," Journal of Open & Reproducible Tooling, vol\. 12, no\. 3, pp\. 45-62, 2026\. doi: 10\.5281\/zenodo\.0000001\./m);
  assert.match(ieee, /^\[2\] A\. Smith, "Exact Verbatim Entry," Science, 2025\./m);
});

test("mergeBibtexRecords replaces entries by DOI or key while skipping ambiguous DOIs", () => {
  const initial = [
    parseCslEntry({ id: "ref-a", key: "a2026", doi: "10.1000/unique", text: "Bare A" }),
    parseCslEntry({ id: "ref-b", key: "b2025", doi: "10.1000/dup", text: "Bare B" }),
    parseCslEntry({ id: "ref-c", key: "bykey", text: "Bare C" }),
  ];

  const remote = `
@article{ookA,
  title = {Enriched A},
  author = {Author, First},
  year = {2026},
  doi = {10.1000/unique}
}
@article{dup1, title = {Dup 1}, doi = {10.1000/dup}, year = {2025} }
@article{dup2, title = {Dup 2}, doi = {10.1000/dup}, year = {2025} }
@book{bykey, title = {Enriched By Key}, author = {Writer, Key}, year = {2024}, publisher = {Press} }
`;

  const result = mergeBibtexRecords(initial, remote);
  assert.equal(result.matched, 2);
  assert.equal(result.entries[0]?.title, "Enriched A");
  assert.equal(result.entries[0]?.id, "ref-a");
  assert.equal(result.entries[0]?.text, "Bare A");
  // Ambiguous DOI skipped
  assert.equal(result.entries[1]?.title, "DOI 10.1000/dup");
  // Key match succeeded
  assert.equal(result.entries[2]?.title, "Enriched By Key");
  assert.equal(result.entries[2]?.type, "book");
});

test("mountBibliographyDrawer reveals controls, switches formats, copies, downloads, and enriches on demand", async (ctx) => {
  const payload = {
    slug: "neb-visualizations",
    entries: [
      {
        id: "ref-one",
        key: "doe2026",
        doi: "10.5281/zenodo.0000001",
        italic: "Journal of Open Tooling",
        text: 'Doe, Jane, and Alex Rivera. 2026. "Reproducible Workflows." Journal of Open Tooling 12 (3): 45–62. https://doi.org/10.5281/zenodo.0000001.',
      },
      {
        id: "ref-two",
        key: "doe2026b",
        italic: "Notes on Pipelines",
        text: "———. 2026b. Notes on Pipelines. Open Science Press.",
      },
    ],
  };

  openPage(
    ctx,
    `<details class="bib-drawer" data-bib-drawer data-bib-slug="neb-visualizations" data-bib-enrich-url="https://ookcite.example/api/v1/shared/tok/export.bib" open>
      <summary>References</summary>
      <div class="bib-drawer__body">
        <div class="bib-drawer__controls" data-bib-controls hidden>
          <div role="group">
            <button type="button" data-bib-format="bibtex" aria-pressed="true">BibTeX</button>
            <button type="button" data-bib-format="biblatex" aria-pressed="false">BibLaTeX</button>
            <button type="button" data-bib-format="csl-json" aria-pressed="false">CSL-JSON</button>
            <button type="button" data-bib-format="ris" aria-pressed="false">RIS</button>
            <button type="button" data-bib-format="apa" aria-pressed="false">APA</button>
            <button type="button" data-bib-format="ieee" aria-pressed="false">IEEE</button>
          </div>
          <div>
            <button type="button" data-bib-copy>Copy all</button>
            <button type="button" data-bib-download>Download</button>
            <button type="button" data-bib-enrich>Enrich from OokCite</button>
            <span role="status" data-bib-status></span>
          </div>
          <pre data-bib-preview><code></code></pre>
        </div>
        <ol data-bib-list>
          <li><button type="button" data-bib-entry-copy="0" hidden>Copy entry</button></li>
          <li><button type="button" data-bib-entry-copy="1" hidden>Copy entry</button></li>
        </ol>
      </div>
      <script type="application/json" data-bib-data>${JSON.stringify(payload)}</script>
    </details>`,
  );

  const copied: string[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string): Promise<void> => {
        copied.push(text);
      },
    },
  });

  const blobs = new Map<string, Blob>();
  const downloads: Array<{ filename: string; blob: Blob }> = [];
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  Object.assign(URL, {
    createObjectURL: (blob: Blob): string => {
      const href = `blob:bib-${blobs.size}`;
      blobs.set(href, blob);
      return href;
    },
    revokeObjectURL: (): void => {},
  });
  ctx.after(() => Object.assign(URL, { createObjectURL: origCreate, revokeObjectURL: origRevoke }));
  Object.assign(window.HTMLAnchorElement.prototype, {
    click(this: HTMLAnchorElement): void {
      downloads.push({ filename: this.download, blob: blobs.get(this.href) ?? new Blob() });
    },
  });

  const fetchCalls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL): Promise<Response> => {
    fetchCalls.push(String(input));
    return new Response(
      "@article{doe2026enriched,\n  author = {Doe, Jane and Rivera, Alex},\n  title = {Enriched Reproducible Workflows},\n  journal = {Journal of Open Tooling},\n  year = {2026},\n  doi = {10.5281/zenodo.0000001}\n}\n",
      { status: 200 },
    );
  }) as typeof fetch;

  const drawer = find<HTMLElement>("[data-bib-drawer]");
  mountBibliographyDrawer(drawer, { fetchImpl });

  // Zero unsolicited network calls on mount.
  assert.deepEqual(fetchCalls, []);
  assert.equal(find("[data-bib-controls]").hidden, false);
  assert.equal(find('[data-bib-entry-copy="0"]').hidden, false);
  assert.equal(find('[data-bib-entry-copy="0"]').getAttribute("aria-label"), "Copy entry 1 as BibTeX");

  // Default preview is BibTeX with both entries (second inherited authors).
  const code = find("[data-bib-preview] code");
  assert.match(code.textContent ?? "", /@article\{doe2026,/);
  assert.match(code.textContent ?? "", /@book\{doe2026b,/);
  assert.match(code.textContent ?? "", /author = \{Doe, Jane and Rivera, Alex\}/);

  // Switch through CSL-JSON and verify preview, aria-pressed, aria-label, and download.
  click(find('[data-bib-format="csl-json"]'));
  await settle();
  assert.equal(find('[data-bib-format="csl-json"]').getAttribute("aria-pressed"), "true");
  assert.equal(find('[data-bib-format="bibtex"]').getAttribute("aria-pressed"), "false");
  assert.equal(find('[data-bib-entry-copy="0"]').getAttribute("aria-label"), "Copy entry 1 as CSL-JSON");
  const parsedPreview = JSON.parse(code.textContent ?? "") as Record<string, unknown>[];
  assert.equal(parsedPreview.length, 2);

  // Copy all and per-entry copy
  click(find("[data-bib-copy]"));
  await settle();
  assert.equal(copied.length, 1);
  assert.equal(copied[0], formatEntries(parseRawEntries(payload.entries), "csl-json"));

  click(find('[data-bib-entry-copy="1"]'));
  await settle();
  assert.equal(copied.length, 2);
  const singleCopied = JSON.parse(copied[1] ?? "") as Record<string, unknown>[];
  assert.equal(singleCopied.length, 1);
  assert.equal(singleCopied[0]?.id, "doe2026b");

  // Download CSL-JSON
  click(find("[data-bib-download]"));
  await settle();
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0]?.filename, "neb-visualizations-references.json");

  // Switch back to BibTeX and trigger on-demand OokCite enrichment
  click(find('[data-bib-format="bibtex"]'));
  await settle();
  click(find("[data-bib-enrich]"));
  await until(() => find("[data-bib-status]").textContent === "Enriched 1 reference from OokCite");
  assert.deepEqual(fetchCalls, ["https://ookcite.example/api/v1/shared/tok/export.bib"]);
  assert.match(code.textContent ?? "", /@article\{doe2026enriched,/);
  assert.equal(find("[data-bib-enrich]").hidden, true);
});
