// The catalog of packages, with the markup of packages-catalog.html.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { organizationsFromJson } from "../assets/js/lib/write-access.ts";
import { fetchPackedWriteAccess } from "../assets/js/site-data-reader.ts";
import { encodeWriteAccess } from "./lib/site-data.ts";
import { answerFetches, answerImports } from "./test-support/network.ts";
import {
  choose,
  click,
  comeBack,
  expectElement,
  find,
  openPage,
  press,
  settle,
  textsOf,
  type,
  until,
} from "./test-support/page.ts";

const CATALOG = `
  <section data-packages-catalog>
    <nav>
      <a class="packages-dist__row" href="#pkg-eco-conda">Conda 2</a>
      <a class="packages-dist__row" href="#pkg-eco-crates">Crates 1</a>
    </nav>
    <input type="search" data-pkg-filter>
    <p data-pkg-filter-status></p>
    <nav>
      <a class="packages-toc__link" href="#pkg-eco-conda">Conda</a>
      <a class="packages-toc__link" href="#pkg-eco-crates">Crates</a>
      <a class="packages-toc__link" href="#pkg-eco-new">New</a>
      <a class="packages-toc__link" href="#pkg-eco-upstream">Write access</a>
      <a class="packages-toc__link" href="#pkg-eco-retired">Retired</a>
    </nav>
    <div data-pkg-filter-empty hidden>
      <p data-pkg-filter-empty-msg></p>
      <button data-pkg-filter-clear>Clear filter</button>
    </div>
    <section class="packages-eco" id="pkg-eco-conda" data-ecosystem="conda">
      <article class="pkg-row" data-name="arrays" data-summary="numbers in rows" data-ecosystem="conda conda-forge"
        data-role="owner"><h3>arrays</h3></article>
      <article class="pkg-row" data-name="plots" data-summary="figures" data-ecosystem="conda conda-forge"
        data-notes="needs a Fortran compiler"><h3><a href="https://conda.example/plots">plots</a></h3></article>
    </section>
    <section class="packages-eco" id="pkg-eco-crates" data-ecosystem="crates">
      <article class="pkg-row" data-name="bridge" data-summary="calls Fortran" data-ecosystem="crates crates.io"
        ><h3><a href="https://crates.example/bridge">bridge</a></h3></article>
    </section>
    <section class="packages-eco" id="pkg-eco-new" data-ecosystem="new"><p>Nothing yet</p></section>
    <section class="packages-eco" id="pkg-eco-upstream" data-ecosystem="upstream">
      <details data-write-access data-write-access-src="/data/write-access.json">
        <summary>Write access</summary>
        <div data-wa-forges>
          <button data-forge="all" class="is-active" aria-pressed="true">All</button>
          <button data-forge="github" aria-pressed="false">GitHub</button>
          <button data-forge="gitlab" aria-pressed="false">GitLab</button>
        </div>
        <div data-wa-notables>
          <div data-forge="github"><a href="https://github.com/lab/arrays">lab/arrays</a></div>
        </div>
        <input type="search" data-wa-org-filter>
        <select data-wa-org-sort>
          <option value="count" selected>Most repos</option>
          <option value="alpha">A–Z</option>
        </select>
        <p data-wa-status hidden></p>
        <div data-wa-org-empty hidden>
          <p data-wa-org-empty-msg></p>
          <button data-wa-org-clear>Clear filter</button>
        </div>
        <div data-wa-orgs></div>
        <div data-wa-repos id="pkg-wa-repos" hidden>
          <h3 data-wa-repos-title tabindex="-1">Repositories</h3>
          <span data-wa-repos-meta></span>
          <div data-wa-repos-list></div>
        </div>
      </details>
    </section>
    <section class="packages-eco" id="pkg-eco-retired" data-ecosystem="retired">
      <details class="retired-wa">
        <summary>Retired</summary>
        <div class="retired-reg-wrap">
          <details class="retired-reg" id="pkg-retired-npm">
            <summary>npm</summary>
            <article class="pkg-row" data-name="plots-js" data-summary="figures npm" data-ecosystem="retired npm npm"
              ><h4><a href="https://npm.example/plots-js">plots-js</a></h4></article>
          </details>
        </div>
        <div class="retired-reg-wrap">
          <details class="retired-reg" id="pkg-retired-gems">
            <summary>RubyGems</summary>
            <article class="pkg-row" data-name="tables" data-summary="rows" data-ecosystem="retired gems rubygems"
              ><h4>tables</h4></article>
          </details>
        </div>
      </details>
    </section>
  </section>`;

const WRITE_ACCESS = {
  forges: [
    {
      id: "github",
      host: "github.com",
      orgs: [
        {
          org: "lab",
          count: 6, // One of the public ones is not listed.
          private_count: 2,
          url: "https://github.com/lab",
          repos: [
            { name: "arrays", full_name: "lab/arrays", access: "admin", url: "https://github.com/lab/arrays" },
            { name: "plots", full_name: "lab/plots", access: "write", url: "https://github.com/lab/plots" },
            { name: "notes", full_name: "lab/notes", access: "maintain", url: "https://github.com/lab/notes" },
          ],
        },
        { org: "Atoms", count: 1, private_count: 1, url: "https://github.com/Atoms", repos: [] },
      ],
    },
    {
      id: "gitlab",
      host: "gitlab.com",
      orgs: [
        {
          org: "tools",
          count: 1,
          private_count: 0,
          url: "https://gitlab.com/tools",
          repos: [{ name: "hammer", full_name: "tools/hammer", access: "write", url: "https://gitlab.com/tools/hammer" }],
        },
      ],
    },
  ],
};

interface Opened {
  /** What follows the path in the address. */
  at?: string;
  markup?: string;
  /** Answers the requests for the list of organizations, in turn. */
  answers?: (() => Response | Promise<Response>)[];
}

/** Opens the catalog. The timers stand still until a test moves them. */
async function openCatalog(t: TestContext, { at = "", markup = CATALOG, answers = [] }: Opened = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const requests = answerFetches(t, () => answers[requests.length - 1]?.() ?? Response.json(WRITE_ACCESS));
  await openPage(t, markup, `https://example.com/packages/${at}`).run("packages-catalog.ts");
  await settle();
  const [catalog] = document.querySelectorAll("[data-packages-catalog]");
  const part = <Kind extends HTMLElement>(selector: string): Kind =>
    catalog?.querySelector<Kind>(selector) ?? assert.fail(selector);
  return {
    requests,
    part,
    filter: part<HTMLInputElement>("[data-pkg-filter]"),
    status: part("[data-pkg-filter-status]"),
    /** The names of the packages that match. */
    matching: () => textsOf(".pkg-row:not([hidden]) :is(h3, h4)", catalog),
    /** The parts that are shown, and the links to them. */
    sections: () => [...document.querySelectorAll(".packages-eco:not([hidden])")].map(({ id }) => id.slice(8)),
    links: () => textsOf("nav a:not([hidden])", catalog),
    openGroups: () => [...document.querySelectorAll("details[open]")].map(({ id, className }) => id || className),
    writeAccess: part<HTMLDetailsElement>("[data-write-access]"),
    organizations: () => textsOf("[data-wa-orgs] button:not([hidden]) .wa__org-name", catalog),
    organization: (name: string) =>
      [...document.querySelectorAll<HTMLElement>("[data-wa-orgs] button")].find((button) =>
        button.textContent?.startsWith(name),
      ) ?? assert.fail(name),
  };
}

test("a package has to match every word, and its ecosystem and links stay with it", async (t) => {
  const { filter, status, matching, sections, links } = await openCatalog(t, { at: "?q=conda%20FORTRAN" });
  assert.equal(filter.value, "conda FORTRAN");
  assert.deepEqual(matching(), ["plots"]);
  assert.deepEqual(sections(), ["conda", "upstream"]);
  assert.deepEqual(links(), ["Conda 2", "Conda", "Write access"]);
  assert.equal(status.textContent, "1 match");

  type(filter, "fortran");
  assert.deepEqual(matching(), ["plots", "bridge"]);
  t.mock.timers.tick(250);
  assert.equal(status.textContent, "2 matches across 2 ecosystems");
  assert.equal(location.search, "?q=fortran");
  type(filter, "owner");
  assert.deepEqual(matching(), ["arrays"]);
});

test("nothing is hidden without a query, not even an ecosystem without packages", async (t) => {
  const { filter, status, matching, sections, links } = await openCatalog(t);
  const all = ["conda", "crates", "new", "upstream", "retired"];
  assert.deepEqual(sections(), all);
  assert.equal(links().length, 7);
  assert.equal(status.textContent, "");

  type(filter, "bridge");
  assert.deepEqual(sections(), ["crates", "upstream"]);
  assert.equal(press(filter, "Escape").defaultPrevented, true);
  assert.deepEqual(sections(), all);
  assert.equal(matching().length, 5);
  assert.equal(location.search, "");
});

test("a query without a match offers a button that clears it", async (t) => {
  const { filter, status, part } = await openCatalog(t);
  const empty = part("[data-pkg-filter-empty]");
  assert.equal(empty.hidden, true);
  type(filter, "cobol");
  assert.equal(empty.hidden, false);
  assert.equal(part("[data-pkg-filter-empty-msg]").textContent, "No packages match “cobol”.");
  t.mock.timers.tick(250);
  assert.equal(status.textContent, "No matching packages");

  click(part("[data-pkg-filter-clear]"));
  assert.equal(filter.value, "");
  expectElement(document.activeElement, filter);
  assert.equal(empty.hidden, true);
  assert.equal(location.search, "");
});

test("the number of matches is told when the reader pauses, and also that all packages are back", async (t) => {
  const { filter, status } = await openCatalog(t);
  type(filter, "f");
  t.mock.timers.tick(249);
  type(filter, "figures");
  t.mock.timers.tick(249);
  assert.equal(status.textContent, "");
  t.mock.timers.tick(1);
  assert.equal(status.textContent, "2 matches across 2 ecosystems");
  press(filter, "Escape");
  t.mock.timers.tick(250);
  assert.equal(status.textContent, "Showing all packages");
});

test("the down arrow leads to the first link of a package that matches", async (t) => {
  const { filter } = await openCatalog(t);
  type(filter, "conda"); // The first package has no link.
  assert.equal(press(filter, "ArrowDown").defaultPrevented, true);
  assert.equal(document.activeElement?.textContent, "plots");
  type(filter, "owner");
  assert.equal(press(filter, "ArrowDown").defaultPrevented, false);
});

test("retired packages are shown while they match, and folded again after that", async (t) => {
  const { filter, matching, openGroups, part } = await openCatalog(t);
  const npm = part<HTMLDetailsElement>("#pkg-retired-npm");
  const gems = part<HTMLDetailsElement>("#pkg-retired-gems");
  gems.open = true;
  type(filter, "figures");
  assert.deepEqual(matching(), ["plots", "plots-js"]);
  assert.deepEqual(openGroups(), ["retired-wa", "pkg-retired-npm"]);
  assert.equal(npm.parentElement?.hidden, false);
  assert.equal(gems.parentElement?.hidden, true);

  type(filter, "bridge");
  assert.deepEqual(openGroups(), []);
  type(filter, "");
  assert.deepEqual(openGroups(), ["pkg-retired-gems"]);
  assert.equal(gems.parentElement?.hidden, false);
});

test("a page that comes back shows what its address says, even when the browser emptied the field", async (t) => {
  const { filter, matching } = await openCatalog(t, { at: "?q=bridge" });
  filter.value = "";
  comeBack();
  assert.equal(filter.value, "bridge");
  assert.deepEqual(matching(), ["bridge"]);
});

test("two catalogs on a page each filter their own packages, and leave the address alone", async (t) => {
  const other = CATALOG.replace(/(id="|href="#)pkg-/g, "$1oss-");
  const { filter, matching, links } = await openCatalog(t, { at: "?q=bridge", markup: CATALOG + other });
  assert.equal(filter.value, "");
  const [, second] = document.querySelectorAll<HTMLElement>("[data-packages-catalog]");
  type(find("[data-pkg-filter]", second), "owner");
  assert.deepEqual(textsOf(".pkg-row:not([hidden]) h3", second), ["arrays"]);
  assert.deepEqual(textsOf("nav a:not([hidden])", second), ["Conda 2", "Conda", "Write access"]);
  assert.equal(matching().length, 5);
  assert.equal(links().length, 7);
  assert.equal(location.search, "?q=bridge");
});

test("a link opens the part it leads to, and everything around that", async (t) => {
  const { openGroups, part } = await openCatalog(t, { at: "#pkg-retired-npm" });
  assert.deepEqual(openGroups(), ["retired-wa", "pkg-retired-npm"]);

  // The address stays the same with this link, so there is no event about it.
  const retired = part<HTMLDetailsElement>(".retired-wa");
  location.hash = "#pkg-eco-retired";
  retired.open = false;
  click(part('.packages-toc__link[href="#pkg-eco-retired"]'));
  assert.equal(retired.open, true);

  retired.open = false;
  location.hash = "#pkg-retired-gems";
  await until(() => retired.open);
  assert.equal(part<HTMLDetailsElement>("#pkg-retired-gems").open, true);
});

test("the organizations are downloaded once, when the reader opens them", async (t) => {
  const { requests, part, writeAccess, organizations } = await openCatalog(t);
  const status = part("[data-wa-status]");
  assert.equal(requests.length, 0);
  click(part('.packages-toc__link[href="#pkg-eco-upstream"]'));
  assert.equal(writeAccess.open, true);
  assert.equal(status.textContent, "Loading…");
  await settle();
  assert.equal(status.textContent, "3 organizations");
  assert.deepEqual(organizations(), ["lab", "Atoms", "tools"]);

  writeAccess.open = false;
  writeAccess.open = true;
  await settle();
  assert.deepEqual(requests.map(({ url }) => url), ["https://example.com/data/write-access.json"]);
});

test("organizations are filtered and sorted, and the meters compare them", async (t) => {
  const { part, organizations, organization } = await openCatalog(t, { at: "#pkg-eco-upstream" });
  const filter = part<HTMLInputElement>("[data-wa-org-filter]");
  const sort = part<HTMLSelectElement>("[data-wa-org-sort]");
  const status = part("[data-wa-status]");
  const empty = part("[data-wa-org-empty]");
  const meter = organization("Atoms").querySelector("progress");
  assert.equal(meter?.value, 1);
  assert.equal(meter?.max, 6);

  choose(sort, "alpha");
  assert.deepEqual(organizations(), ["Atoms", "lab", "tools"]);
  type(filter, "LA");
  assert.deepEqual(organizations(), ["lab"]);
  assert.equal(status.textContent, "3 organizations");
  t.mock.timers.tick(250);
  assert.equal(status.textContent, "1 of 3 organizations");
  assert.equal(press(filter, "ArrowDown").defaultPrevented, true);
  expectElement(document.activeElement, organization("lab"));

  type(filter, "zzz");
  assert.equal(empty.hidden, false);
  assert.equal(part("[data-wa-org-empty-msg]").textContent, "No organizations match “zzz”.");
  t.mock.timers.tick(250);
  assert.equal(status.textContent, "No matching organizations");
  click(part("[data-wa-org-clear]"));
  expectElement(document.activeElement, filter);
  assert.equal(empty.hidden, true);
  assert.deepEqual(organizations(), ["Atoms", "lab", "tools"]);
  t.mock.timers.tick(250);
  assert.equal(status.textContent, "3 organizations");
});

test("an organization shows its public repositories, and how many are private", async (t) => {
  const { part, organization } = await openCatalog(t, { at: "#pkg-eco-upstream" });
  const panel = part("[data-wa-repos]");
  const title = part("[data-wa-repos-title]");
  const meta = part("[data-wa-repos-meta]");
  const list = part("[data-wa-repos-list]");
  assert.equal(panel.hidden, true);

  click(organization("lab"));
  assert.equal(panel.hidden, false);
  assert.equal(organization("lab").getAttribute("aria-controls"), panel.id);
  assert.equal(organization("lab").getAttribute("aria-pressed"), "true");
  assert.equal(title.textContent, "lab");
  expectElement(document.activeElement, title);
  assert.equal(meta.textContent, "github github.com/lab · 6 repos · 4 public · 2 private (not listed)");
  assert.deepEqual(textsOf("[role=listitem]", list), ["arraysadmin", "plotswrite", "notesmaintain"]);
  for (const link of panel.querySelectorAll("a")) {
    assert.equal(link.target, "_blank");
    assert.equal(link.rel, "noopener noreferrer");
  }
  assert.equal(list.querySelector("a")?.href, "https://github.com/lab/arrays");

  click(organization("Atoms"));
  assert.equal(organization("lab").getAttribute("aria-pressed"), "false");
  assert.equal(meta.textContent, "github github.com/Atoms · 1 repo · 0 public · 1 private (not listed)");
  assert.equal(list.hidden, true);
  assert.equal(list.nextElementSibling?.textContent, "1 private repository (names not listed).");
  click(organization("tools"));
  assert.equal(meta.textContent, "gitlab gitlab.com/tools · 1 repo");
  assert.equal(list.hidden, false);
  assert.equal((list.nextElementSibling as HTMLElement).hidden, true);
});

test("a name without an address that can be used is not a link", async (t) => {
  const url = "javascript:alert(1)";
  const forges = [{ id: "attic", orgs: [{ org: "old", url, repos: [{ name: "relic", url }] }] }];
  const { part, organization } = await openCatalog(t, {
    at: "#pkg-eco-upstream",
    answers: [() => Response.json({ forges })],
  });
  click(organization("old"));
  assert.equal(part("[data-wa-repos-meta]").textContent, "attic · 1 repo");
  assert.deepEqual(textsOf("[role=listitem]", part("[data-wa-repos-list]")), ["relicwrite"]);
  expectElement(part("[data-wa-repos]").querySelector("a"), null);
});

test("a forge narrows down the highlights and the organizations, also before those have arrived", async (t) => {
  const { part, writeAccess, organizations, organization } = await openCatalog(t);
  const highlight = part("[data-wa-notables] [data-forge]");
  const note = part("[data-wa-notables] + p");
  const tab = (forge: string) => part(`[data-wa-forges] [data-forge=${forge}]`);
  click(tab("gitlab"));
  assert.equal(tab("gitlab").getAttribute("aria-pressed"), "true");
  assert.equal(tab("all").getAttribute("aria-pressed"), "false");
  assert.equal(highlight.hidden, true);
  assert.equal(note.hidden, false);

  writeAccess.open = true;
  await settle();
  assert.deepEqual(organizations(), ["tools"]);
  assert.equal(part("[data-wa-status]").textContent, "1 organization");
  assert.equal(organization("tools").querySelector("progress")?.max, 1);

  click(organization("tools"));
  click(tab("all"));
  assert.equal(part("[data-wa-repos]").hidden, true);
  assert.equal(organization("tools").getAttribute("aria-pressed"), "false");
  assert.equal(highlight.hidden, false);
  assert.equal(note.hidden, true);
  assert.deepEqual(organizations(), ["lab", "Atoms", "tools"]);
});

test("a list that did not load says why, and is loaded again when it is opened again", async (t) => {
  const { requests, part, writeAccess, organizations } = await openCatalog(t, {
    at: "#pkg-eco-upstream",
    answers: [() => new Response("", { status: 503 })],
  });
  assert.equal(part("[data-wa-status]").textContent, "Could not load list (HTTP 503).");
  writeAccess.open = false;
  writeAccess.open = true;
  await settle();
  assert.deepEqual(requests.map(({ init }) => init.cache), ["default", "reload"]);
  assert.equal(organizations().length, 3);
});

test("a list that takes too long can be asked for again", async (t) => {
  const { part, writeAccess, organizations } = await openCatalog(t, {
    at: "#pkg-eco-upstream",
    answers: [() => new Promise(() => {})],
  });
  assert.equal(part("[data-wa-status]").textContent, "Loading…");
  t.mock.timers.tick(30_000);
  await settle();
  assert.equal(part("[data-wa-status]").textContent, "Could not load list (no answer in 30 seconds).");
  writeAccess.open = false;
  writeAccess.open = true;
  await settle();
  assert.equal(organizations().length, 3);
});

test("a page that comes back filters its organizations, or loads them when it could not before", async (t) => {
  const { part, organizations } = await openCatalog(t, {
    at: "#pkg-eco-upstream",
    answers: [
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  });
  part<HTMLInputElement>("[data-wa-org-filter]").value = "atoms";
  comeBack();
  await settle();
  assert.deepEqual(organizations(), ["Atoms"]);
  part<HTMLInputElement>("[data-wa-org-filter]").value = "";
  comeBack();
  assert.deepEqual(organizations(), ["lab", "Atoms", "tools"]);
});

test("a copy of the catalog from version 2.0.0 shows its organizations", async (t) => {
  const markup = CATALOG.replace(/<select data-wa-org-sort>[^]*?<\/select>/, "").replace(
    /<div data-wa-org-empty hidden>[^]*?<\/div>/,
    "",
  );
  const { part, organizations } = await openCatalog(t, { at: "#pkg-eco-upstream", markup });
  assert.deepEqual(organizations(), ["lab", "Atoms", "tools"]);
  type(part<HTMLInputElement>("[data-wa-org-filter]"), "zzz");
  t.mock.timers.tick(250);
  assert.equal(part("[data-wa-status]").textContent, "No matching organizations");
});

test("a packed list says whether its script or the file did not load, and both are loaded again", async (t) => {
  const packed = `<details data-write-access-reader="/js/reader.js" data-write-access-packed="/data/write-access.capnp.gz"`;
  let isDown = true;
  const imports = answerImports(() => {
    if (isDown) throw new Error("Failed to fetch dynamically imported module: https://example.com/js/reader.js");
    return { fetchPackedWriteAccess };
  });
  const bytes = encodeWriteAccess(organizationsFromJson(WRITE_ACCESS));
  const { requests, part, writeAccess, organizations } = await openCatalog(t, {
    at: "#pkg-eco-upstream",
    markup: CATALOG.replace("<details", packed),
    answers: [() => new Response(null, { status: 404 }), () => new Response(new Uint8Array(bytes))],
  });
  const openAgain = (): void => {
    writeAccess.open = false;
    writeAccess.open = true;
  };
  await until(() => part("[data-wa-status]").textContent === "Could not load list (its script did not load).");

  isDown = false;
  openAgain();
  await until(() => part("[data-wa-status]").textContent === "Could not load list (HTTP 404).");
  openAgain();
  await until(() => organizations().length === 3);
  const reader = "https://example.com/js/reader.js";
  assert.deepEqual(imports, [reader, `${reader}?r=1`, `${reader}?r=2`]);
  assert.deepEqual([...new Set(requests.map(({ url }) => url))], ["https://example.com/data/write-access.capnp.gz"]);
  assert.deepEqual(requests.map(({ init }) => init.cache), ["reload", "reload"]);
});

test("a catalog without organizations still has its filter and its highlights", async (t) => {
  const withoutSource = CATALOG.replace(' data-write-access-src="/data/write-access.json"', "").replace(
    /<input type="search" data-wa-org-filter>[^]*?(?=<\/details>)/,
    "",
  );
  const { requests, part, filter, matching } = await openCatalog(t, { at: "#pkg-eco-upstream", markup: withoutSource });
  assert.equal(requests.length, 0);
  click(part("[data-wa-forges] [data-forge=gitlab]"));
  assert.equal(part("[data-wa-notables] [data-forge]").hidden, true);
  type(filter, "bridge");
  assert.deepEqual(matching(), ["bridge"]);
});

test("the list of organizations may leave fields out, or be in its first form", () => {
  const repos = [
    { full_name: "lab/arrays" },
    { full_name: "lab/plots", url: "javascript:alert(1)", access: "admin" },
    { full_name: "lab/secret", private: true },
  ];
  const [lab] = organizationsFromJson({ orgs: [{ org: "lab", private_count: 4, repos }] });
  assert.deepEqual(lab, {
    name: "lab",
    forge: "github",
    host: "github.com",
    url: "https://github.com/lab",
    count: 6,
    privateCount: 4,
    repositories: [
      { name: "lab/arrays", access: "write", url: "https://github.com/lab/arrays" },
      { name: "lab/plots", access: "admin", url: "https://github.com/lab/plots" },
    ],
  });

  const onForge = (forge: object, org: object = {}) =>
    organizationsFromJson({ forges: [{ id: "forge", ...forge, orgs: [{ org: "lab", repos, ...org }] }] })[0];
  assert.equal(onForge({ host: "https://git.example/" })?.url, "https://git.example/lab");
  assert.equal(onForge({}, { url: "https://git.example/groups/lab" })?.host, "git.example");
  assert.equal(onForge({})?.url, "");
  assert.equal(onForge({})?.repositories[0]?.url, "");
  assert.deepEqual(organizationsFromJson({}), []);
  assert.throws(() => organizationsFromJson("a page"), /not a list/);
});
