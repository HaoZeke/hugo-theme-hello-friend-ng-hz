// Articles on their way from a built site into an archive. The archive here keeps the rules of InvenioRDM
// that matter for this.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type { Fields } from "./lib/invenio.ts";
import { readOptions, run } from "./register-dois.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { answerFetches } from "./test-support/network.ts";

const SERVICE = "https://archive.example";
const ENV = { INVENIO_TOKEN: " secret " };
const BY_NC_SA = "https://creativecommons.org/licenses/by-nc-sa/4.0/";

test("the command needs an archive, a kind of text, a token and a page", () => {
  const needed = ["--service=https://archive.example/", "--type", " text ", "/posts/ice/", "posts/ice", "posts/snow"];
  const wanted = {
    service: SERVICE,
    type: "text",
    publicDir: "public",
    publish: false,
    timeoutMs: 60_000,
    token: "secret",
    pages: ["posts/ice", "posts/snow"],
  };
  assert.deepEqual(readOptions(needed, ENV), wanted);
  const others = ["--public-dir=dist", "--publish", "--timeout-ms", "100"];
  assert.deepEqual(readOptions([...needed, ...others], ENV), {
    ...wanted,
    publicDir: "dist",
    publish: true,
    timeoutMs: 100,
  });
  const refusals = {
    "--service=http://archive.example": /--service must be an address with https:\/\/$/,
    "--service=https://archive.example/?q=1": /Invalid --service/,
    "--type= ": /--type is required\.$/,
    "--public-dir= ": /--public-dir must not be empty$/,
    "--timeout-ms=99": /of at least 100$/,
    "--token=secret": /Unknown option/,
  };
  for (const [option, reason] of Object.entries(refusals)) {
    assert.throws(() => readOptions([...needed, option], ENV), reason, option);
  }
  assert.throws(() => readOptions(needed, {}), /INVENIO_TOKEN is required\.$/);
  assert.throws(() => readOptions([...needed.slice(0, 3), "/"], ENV), /Name at least one page\.$/);
});

test("the command shows its help", () => {
  const { status, stdout } = runScript("register-dois.ts", "--help");
  assert.equal(status, 0);
  assert.match(stdout, /^Usage: node scripts\/register-dois\.ts \[options\] <page>\.\.\.\n/);
  assert.equal(readOptions(["-h"], {}), undefined);
});

/** The files of an article. `facts` are what its JSON-LD has in another way than that of the others. */
function filesOf(name: string, facts: Fields = {}): Record<string, string> {
  const posting = {
    "@type": "BlogPosting",
    headline: `About ${name}`,
    url: `https://ice.example/posts/${name}/`,
    datePublished: "2026-01-02T03:04:05Z",
    inLanguage: "en-us",
    license: BY_NC_SA,
    author: [{ "@type": "Person", name: "Jane Doe" }],
    ...facts,
  };
  const graph = JSON.stringify({ "@graph": [posting, { "@type": "Person", name: "Jane Doe" }] });
  return {
    [`posts/${name}/index.html`]: `<!doctype html><title>${name}</title><meta property="og:site_name" content="Ice">
      <script type="application/ld+json">${graph}</script>`,
    [`posts/${name}/index.md`]: `# About ${name}`,
  };
}

interface Stored extends Fields {
  id: string;
  is_published: boolean;
  metadata: Fields;
  files: { default_preview?: string };
  copies: Map<string, string>;
}

/** The archive, and a site with these files whose articles go there. */
function archiveFor(t: TestContext, files: Record<string, string>) {
  const folder = folderWith(t, files);
  const printed: Record<"log" | "error", string[]> = { log: [], error: [] };
  for (const method of ["log", "error"] as const) {
    t.mock.method(console, method, (line: string) => void printed[method].push(line));
  }

  const stored = new Map<string, Stored>();
  /** A record as the archive shows it. A draft can have mistakes in it. */
  const shown = ({ copies, ...record }: Stored, status = 200) => {
    const { default_preview: preview } = record.files;
    const mistakes = [
      ...(record.metadata.title ? [] : [{ field: "metadata.title", messages: ["Missing data.", "Too short."] }]),
      ...(!preview || copies.has(preview) ? [] : [{ field: "files.default_preview", messages: ["No such file."] }]),
    ];
    const links = { self_html: `${SERVICE}/${record.is_published ? "records" : "uploads"}/${record.id}` };
    return Response.json({ ...record, links, ...(mistakes.length && { errors: mistakes }) }, { status });
  };
  const refusal = (status: number, message: string) => Response.json({ status, message }, { status });
  const contentOf = async ({ body }: RequestInit) => new Response(body).text();

  const requests = answerFetches(t, async ({ pathname, searchParams }, init) => {
    if (new Headers(init.headers).get("authorization") !== "Bearer secret") return refusal(403, "Permission denied.");
    const [, , kind, id = "", , part, name = "", step] = pathname.split("/");
    const query = searchParams.get("q") ?? "";
    if (kind === "vocabularies") {
      const hits = query === "id:en OR props.alpha_2:en" ? [{ id: "eng", props: { alpha_2: "en" } }] : [];
      return Response.json({ hits: { hits } });
    }
    if (kind === "user") {
      const addresses: string[] = query.match(/https:[^"]*/g) ?? [];
      const found = [...stored.values()].filter(({ metadata }) =>
        (metadata.identifiers as Fields[]).some(({ identifier }) => addresses.includes(String(identifier))),
      );
      return Response.json({ hits: { hits: await Promise.all(found.map((record) => shown(record).json())) } });
    }
    if (!id) {
      const record = { ...JSON.parse(await contentOf(init)), id: `r${stored.size + 1}`, is_published: false };
      stored.set(record.id, { ...record, copies: new Map() });
      return shown({ ...record, copies: new Map() }, 201);
    }
    const record = stored.get(id);
    if (!record || record.is_published) return refusal(404, "The draft does not exist.");
    const { copies } = record;
    if (part === "files" && !name) {
      for (const { key } of JSON.parse(await contentOf(init))) copies.set(key, "pending");
      return Response.json({ entries: [] }, { status: 201 });
    }
    if (part === "files") {
      const key = decodeURIComponent(name);
      if (step === "content") copies.set(key, `uploaded ${await contentOf(init)}`);
      else copies.set(key, copies.get(key)?.replace("uploaded ", "") ?? "");
      return Response.json({ key });
    }
    if (part === "actions") {
      const isMissing = [...copies.values()].some((copy) => /^(?:pending$|uploaded )/.test(copy));
      if (isMissing) return refusal(400, "Files are missing.");
      Object.assign(record, { is_published: true, pids: { doi: { identifier: `10.1234/${id}` } } });
      return shown(record, 202);
    }
    if (init.method === "DELETE") {
      stored.delete(id);
      return new Response(null, { status: 204 });
    }
    Object.assign(record, JSON.parse(await contentOf(init)));
    return shown(record);
  });

  return {
    printed,
    stored,
    /** Runs the command, and returns its exit code. */
    register: (...options: string[]) =>
      run(["--service", SERVICE, "--type=text", "--public-dir", folder, ...options], ENV),
    /** The requests since the last time, each with its method and its path. */
    asked: () => requests.splice(0).map(({ url, init }) => `${init.method} ${new URL(url).pathname.slice(5)}`),
  };
}

test("a draft has the copies of an article and what its page says about it", async (t) => {
  const jane = {
    "@type": "Person",
    name: "Jane van Doe",
    identifier: "https://orcid.org/0000-0002-1825-0097",
    affiliation: [
      { "@type": "Organization", name: "First", "@id": "https://ror.org/01db6h964" },
      { "@type": "Organization", name: "Second" },
    ],
  };
  const files = filesOf("ice", { author: [jane, { "@type": "Person", name: "Cher" }] });
  const page = "posts/ice/index.html";
  files[page] += `<meta property="og:title" content="All about &quot;ice&quot;">
    <meta property="og:description" content="Why a &lt; b &amp; c.">
    <meta property="article:tag" content="ice"><meta property="article:tag" content="snow &amp; rain">
    <div class="pdf-export pdf-export--title" data-pdf-slug="about-ice"></div>`;
  files["pdf/about-ice-light.pdf"] = "%PDF";
  const { asked, printed, register, stored } = archiveFor(t, files);
  assert.equal(await register("posts/ice"), 0);
  assert.deepEqual(printed, { log: [`posts/ice: draft at ${SERVICE}/uploads/r1`], error: [] });
  assert.deepEqual([...stored.values()], [
    {
      id: "r1",
      is_published: false,
      access: { record: "public", files: "public" },
      files: { enabled: true, default_preview: "ice.pdf" },
      metadata: {
        resource_type: { id: "text" },
        title: 'All about "ice"',
        creators: [
          {
            person_or_org: {
              type: "personal",
              family_name: "Doe",
              given_name: "Jane van",
              identifiers: [{ scheme: "orcid", identifier: "0000-0002-1825-0097" }],
            },
            affiliations: [{ id: "01db6h964", name: "First" }, { name: "Second" }],
          },
          { person_or_org: { type: "personal", family_name: "Cher", identifiers: [] }, affiliations: [] },
        ],
        publication_date: "2026-01-02",
        publisher: "Ice",
        description: "<p>Why a &lt; b &amp; c.</p>",
        subjects: [{ subject: "ice" }, { subject: "snow & rain" }],
        identifiers: [{ scheme: "url", identifier: "https://ice.example/posts/ice/" }],
        rights: [{ id: "cc-by-nc-sa-4.0" }],
        languages: [{ id: "eng" }],
      },
      copies: new Map([["ice.pdf", "%PDF"], ["ice.md", "# About ice"]]),
    },
  ]);
  assert.deepEqual(asked(), [
    "GET user/records",
    "GET vocabularies/languages",
    "POST records",
    "POST records/r1/draft/files",
    "PUT records/r1/draft/files/ice.pdf/content",
    "POST records/r1/draft/files/ice.pdf/commit",
    "PUT records/r1/draft/files/ice.md/content",
    "POST records/r1/draft/files/ice.md/commit",
    "PUT records/r1/draft",
  ]);
});

test("an article is published once", async (t) => {
  const { asked, printed, register, stored } = archiveFor(t, { ...filesOf("ice"), ...filesOf("snow") });
  assert.equal(await register("--publish", "posts/ice", "/posts/snow/index.html"), 0);
  assert.deepEqual(printed.log.splice(0), [
    "posts/ice: published as 10.1234/r1",
    "posts/snow/index.html: published as 10.1234/r2",
  ]);
  assert.deepEqual([...stored.values()].map(({ copies }) => [...copies.keys()]), [["ice.md"], ["snow.md"]]);
  asked();

  // Somebody has written the address in another way.
  stored.get("r1")!.metadata.identifiers = [{ scheme: "url", identifier: "https://ice.example/posts/ice" }];
  for (const options of [[], ["--publish"]]) {
    assert.equal(await register(...options, "posts/ice"), 0);
    assert.deepEqual(printed.log.splice(0), ["posts/ice: published already, as 10.1234/r1"]);
    assert.deepEqual(asked(), ["GET user/records"]);
  }
});

test("a draft is published as it is, with what somebody has changed in it", async (t) => {
  const { asked, printed, register, stored } = archiveFor(t, filesOf("ice"));
  for (let run = 1; run <= 2; run += 1) {
    assert.equal(await register("posts/ice"), 0);
    assert.deepEqual(printed.log.splice(0), [`posts/ice: draft at ${SERVICE}/uploads/r1`]);
  }
  stored.get("r1")!.metadata.title = "Better";
  asked();
  assert.equal(await register("--publish", "posts/ice"), 0);
  assert.deepEqual(printed.log, ["posts/ice: published as 10.1234/r1"]);
  assert.deepEqual(asked(), ["GET user/records", "POST records/r1/draft/actions/publish"]);
  assert.equal(stored.get("r1")?.metadata.title, "Better");
});

test("the archive is not asked about an article that has a DOI", async (t) => {
  const identifier = { "@type": "PropertyValue", value: "doi:10.59350/abcde-12345" };
  const { asked, printed, register } = archiveFor(t, filesOf("ice", { identifier }));
  assert.equal(await register("--publish", "posts/ice"), 0);
  assert.deepEqual(printed, { log: ["posts/ice: has the DOI 10.59350/abcde-12345 already"], error: [] });
  assert.deepEqual(asked(), []);
});

test("facts that a page does not have are left out", async (t) => {
  const files = filesOf("ice", { inLanguage: "tlh", license: "https://creativecommons.org/publicdomain/zero/1.0/" });
  files["posts/ice/index.html"] = files["posts/ice/index.html"]!.replace(/<meta [^>]*>/, "");
  const { register, stored } = archiveFor(t, { ...files, ...filesOf("snow", { inLanguage: undefined }) });
  assert.equal(await register("posts/ice", "posts/snow"), 0);
  const [ice, snow] = [...stored.values()].map(({ metadata }) => metadata);
  assert.deepEqual(ice, {
    resource_type: { id: "text" },
    title: "About ice",
    creators: [
      {
        person_or_org: { type: "personal", family_name: "Doe", given_name: "Jane", identifiers: [] },
        affiliations: [],
      },
    ],
    publication_date: "2026-01-02",
    subjects: [],
    identifiers: [{ scheme: "url", identifier: "https://ice.example/posts/ice/" }],
    rights: [{ id: "cc0-1.0" }],
    languages: [],
  });
  assert.deepEqual(snow?.languages, []);
});

test("a sentence that the theme has cut off stays out of the description", async (t) => {
  const descriptions = {
    "One. Two (or \u201cthree\u201d). Four \u2026": "One. Two (or \u201cthree\u201d).",
    "One! Two, e.g. three \u2026": "One!",
    "One. Two. \u2026": "One. Two.",
    "Only one, e.g. this \u2026": "Only one, e.g. this \u2026",
    "One. And what else\u2026": "One. And what else\u2026",
  };
  const files = Object.keys(descriptions).map((description, index) => filesOf(`p${index}`, { description }));
  const { register, stored } = archiveFor(t, Object.assign({}, ...files));
  assert.equal(await register(...files.map((_, index) => `posts/p${index}`)), 0);
  assert.deepEqual(
    [...stored.values()].map(({ metadata }) => metadata.description),
    Object.values(descriptions).map((description) => `<p>${description}</p>`),
  );
});

test("a page that cannot go in stops the command before the archive gets anything", async (t) => {
  const bare = filesOf("bare");
  delete bare["posts/bare/index.md"];
  const { asked, printed, register } = archiveFor(t, {
    ...filesOf("ice"),
    ...filesOf("list", { "@type": "CollectionPage" }),
    ...filesOf("own", { license: "https://ice.example/terms/" }),
    ...filesOf("closed", { license: undefined }),
    ...bare,
    "posts/broken/index.html": '<script type="application/ld+json">{</script>',
  });
  const reasons = {
    "posts/none": /^posts\/none: ENOENT: .*none/,
    "posts/list": /^posts\/list: it is no article$/,
    "posts/own": /^posts\/own: its license is not one of Creative Commons$/,
    "posts/closed": /^posts\/closed: its license is not one of Creative Commons$/,
    "posts/bare": /^posts\/bare: it has neither a PDF nor a copy in Markdown$/,
    "posts/broken": /^posts\/broken: its JSON-LD is invalid$/,
  };
  for (const [page, reason] of Object.entries(reasons)) {
    assert.equal(await register("posts/ice", page), 1);
    assert.match(printed.error.pop() ?? "", reason);
  }
  assert.deepEqual([printed.log, asked()], [[], []]);
});

test("a draft that the archive does not accept is removed, and the articles after it wait", async (t) => {
  const { printed, register, stored } = archiveFor(t, {
    ...filesOf("ice"),
    ...filesOf("snow", { headline: "" }),
    ...filesOf("rain"),
  });
  assert.equal(await register("posts/ice", "posts/snow", "posts/rain"), 1);
  assert.deepEqual(printed, {
    log: [`posts/ice: draft at ${SERVICE}/uploads/r1`],
    error: ["posts/snow: archive.example does not accept it: metadata.title: Missing data. Too short."],
  });
  assert.deepEqual([...stored.keys()], ["r1"]);
});

test("when a request fails, the command says why", async (t) => {
  const { printed, register } = archiveFor(t, filesOf("ice"));
  const failures: [string, Response, string][] = [
    ["GET", Response.json({ message: "Too tired." }, { status: 503 }), "returned HTTP 503: Too tired."],
    ["GET", new Response("<html>", { status: 502 }), "returned HTTP 502"],
    [
      "POST",
      Response.json({ message: "Invalid", errors: [{ field: "files", messages: ["Too many."] }] }, { status: 400 }),
      "returned HTTP 400: files: Too many.",
    ],
  ];
  for (const [failing, answer, reason] of failures) {
    answerFetches(t, (_, { method }) => (method === failing ? answer : Response.json({ hits: { hits: [] } })));
    assert.equal(await register("posts/ice"), 1);
    assert.deepEqual(printed.error.splice(0), [`posts/ice: archive.example ${reason}`]);
  }

  // The draft is there, but neither its files nor its end get through.
  const links = { self_html: `${SERVICE}/uploads/r1` };
  answerFetches(t, ({ pathname }, { method }) => {
    if (method === "GET") return Response.json({ hits: { hits: [] } });
    return pathname === "/api/records" ? Response.json({ id: "r1", links }) : new Response("", { status: 500 });
  });
  assert.equal(await register("posts/ice"), 1);
  assert.deepEqual(printed.error, [
    `A part of it stays at ${SERVICE}/uploads/r1`,
    "posts/ice: archive.example returned HTTP 500",
  ]);
});

test("when the archive has had too many requests, the command waits as long as it says", async (t) => {
  const { printed, register } = archiveFor(t, filesOf("ice"));
  const waits: number[] = [];
  t.mock.method(globalThis, "setTimeout", (resume: () => void, ms: number) => {
    waits.push(ms);
    resume();
  });
  const published = { is_published: true, pids: { doi: { identifier: "10.1234/r1" } } };
  const answers = (...seconds: string[]) => {
    answerFetches(t, () => {
      const wait = seconds.shift();
      if (wait === undefined) return Response.json({ hits: { hits: [published] } });
      return new Response("", { status: 429, headers: wait ? { "Retry-After": wait } : {} });
    });
  };
  answers("7");
  assert.equal(await register("posts/ice"), 0);
  assert.deepEqual([printed.log, waits.splice(0)], [["posts/ice: published already, as 10.1234/r1"], [7000]]);

  // It does not wait twice, nor for an hour, nor without knowing how long.
  for (const [seconds, wanted] of [[["1", "1"], [1000]], [["3600"], []], [[""], []]] as [string[], number[]][]) {
    answers(...seconds);
    assert.equal(await register("posts/ice"), 1);
    assert.deepEqual(printed.error.splice(0), ["posts/ice: archive.example returned HTTP 429"]);
    assert.deepEqual(waits.splice(0), wanted);
  }
});
