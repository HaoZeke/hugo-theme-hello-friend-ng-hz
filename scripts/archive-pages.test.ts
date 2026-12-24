// Copies in the Internet Archive, from the sitemap of a built site to the requests for them.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { archivePages, readOptions, report, run } from "./archive-pages.ts";
import type { Lookup } from "./lib/public-address.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { answerFetches } from "./test-support/network.ts";

const SITE = "https://example.org/blog";
const NOW = Date.UTC(2026, 11, 23, 12);
const KEYS = { ARCHIVE_ORG_ACCESS_KEY: " access ", ARCHIVE_ORG_SECRET_KEY: "secret" };

test("the options have defaults, and the environment names the site and has the keys", () => {
  assert.deepEqual(readOptions([], { SITE_URL: ` ${SITE}/ `, ...KEYS }), {
    publicDir: "public",
    siteUrl: SITE,
    sections: [],
    maxPages: 20,
    hostDelayMs: 10_000,
    maxDurationMs: 600_000,
    timeoutMs: 60_000,
    accessKey: "access",
    secretKey: "secret",
  });
  const site = "--public-dir=dist --site-url https://ice.example/ --sections=/posts/,notes";
  const limits = "--max-pages 1 --delay-ms=0 --max-duration-ms 5000 --timeout-ms=100";
  assert.deepEqual(readOptions(`${site} ${limits}`.split(" "), { SITE_URL: SITE }), {
    publicDir: "dist",
    siteUrl: "https://ice.example",
    sections: ["posts", "notes"],
    maxPages: 1,
    hostDelayMs: 0,
    maxDurationMs: 5000,
    timeoutMs: 100,
    accessKey: "",
    secretKey: "",
  });
});

test("an option that is unknown or has an unusable value is refused", () => {
  const refusals = {
    "--site-url=example.org": /^Error: Invalid --site-url: example\.org$/,
    "--site-url= ": /--site-url \(or SITE_URL\) is required\.$/,
    "--public-dir= ": /--public-dir must not be empty$/,
    "--max-pages=0": /--max-pages must be a whole number of at least 1$/,
    "--delay-ms=-1": /--delay-ms must be a whole number of at least 0$/,
    "--max-duration-ms=0": /--max-duration-ms must be a whole number of at least 1$/,
    "--timeout-ms=99": /--timeout-ms must be a whole number of at least 100$/,
    "--secret-key=abc": /Unknown option/,
  };
  for (const [option, reason] of Object.entries(refusals)) {
    assert.throws(() => readOptions([option], { SITE_URL: SITE }), reason, option);
  }
});

const publicDns: Lookup = async () => [{ address: "93.184.216.34", family: 4 }];

/** A sitemap with these pages, each with the day of its last change. */
function sitemapOf(pages: Record<string, string>): string {
  const entries = Object.entries(pages).map(([path, day]) => {
    const lastmod = day && `<lastmod>${day}T08:00:00+00:00</lastmod>`;
    return `<url><loc>${SITE}/${path}</loc>${lastmod}</url>`;
  });
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join("\n")}</urlset>`;
}

type Answer = (path: string, form: Record<string, string>) => Response;

/** Takes every page, and has its copy as soon as somebody asks. */
const willing: Answer = (path, { url, job_ids = "" }) => {
  if (path === "/save") return Response.json({ url, job_id: `job-${url?.split("/").at(-2)}` });
  return Response.json(job_ids.split(",").map((job_id) => ({ job_id, status: "success" })));
};

/** A site with these files, and an archive with these copies, which has `answer` for the requests for more. */
function siteWith(t: TestContext, files: Record<string, string>, copies: string[], answer: Answer = willing) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const folder = folderWith(t, files);
  const times: number[] = [];
  const requests = answerFetches(t, ({ pathname }, { body }) => {
    times.push((Date.now() - NOW) / 1000);
    if (pathname === "/cdx/search/cdx") return new Response(copies.map((line) => `${line}\n`).join(""));
    return answer(pathname, Object.fromEntries(new URLSearchParams(String(body))));
  });
  const services = { fetch, lookup: publicDns, delay: async (ms: number) => t.mock.timers.tick(ms) };
  return {
    requests,
    /** When the archive was asked, in seconds since the start. */
    times,
    /** What was in the forms that were sent to a path. */
    formsTo: (path: string) =>
      requests
        .filter(({ url }) => url === `https://web.archive.org/${path}`)
        .map(({ init }) => Object.fromEntries(new URLSearchParams(String(init.body)))),
    archive: (...options: string[]) => {
      const all = readOptions(["--public-dir", folder, "--site-url", SITE, ...options], KEYS) ?? assert.fail();
      return archivePages(all, services);
    },
  };
}

/** The end of the addresses of the pages that somebody asked for. */
const pathsIn = (forms: Record<string, string>[]) => forms.map(({ url }) => url?.slice(SITE.length + 1));

test("pages without a copy come first, and then those that have changed, the latest ones first", async (t) => {
  const pages = {
    "posts/old/": "2026-12-01",
    "posts/same/": "2026-12-01",
    "posts/newer/": "2026-12-22",
    "posts/none/": "2026-12-02",
    "about/": "",
    "posts/moved/": "2026-12-03",
    "colophon/": "",
  };
  const { archive, formsTo, requests } = siteWith(t, { "sitemap.xml": sitemapOf(pages) }, [
    `20261130235959 ${SITE}/posts/old/`,
    `20250101000000 ${SITE}/posts/same/`,
    `20261201080000 ${SITE}/posts/same`,
    `20251201080000 ${SITE}/posts/same/`,
    "20261220000000 http://www.example.org:80/blog/posts/newer/",
    `20261220000000 ${SITE}/posts/none/?from=feed`,
    `20200101000000 ${SITE}/about/`,
    "not a copy",
  ]);
  const counts = { pages: 7, missing: 3, outdated: 2, asked: 5, archived: 5, atWork: 0, waiting: 0, problems: [] };
  assert.deepEqual(await archive(), counts);
  const forms = formsTo("save");
  assert.deepEqual(pathsIn(forms), ["posts/none/", "posts/moved/", "colophon/", "posts/newer/", "posts/old/"]);
  // Only a copy that is younger than the change will do.
  const seconds = (NOW - Date.UTC(2026, 11, 2, 8)) / 1000;
  const first = { url: `${SITE}/posts/none/`, if_not_archived_within: String(seconds), skip_first_archive: "1" };
  assert.deepEqual(forms[0], first);

  const [list, save, status, ...others] = requests.filter(({ url }, index) => url !== requests[index - 1]?.url);
  const query = { url: `${SITE}/`, matchType: "prefix", fl: "timestamp,original", filter: "statuscode:(200|-)" };
  assert.deepEqual(Object.fromEntries(new URL(list?.url ?? "").searchParams), query);
  assert.deepEqual([save?.init.method, status?.init.method, others.length], ["POST", "POST", 0]);
  assert.equal(new Headers(save?.init.headers).get("authorization"), "LOW access:secret");
});

test("only the pages in these sections count, and not the lists of them", async (t) => {
  const paths = ["", "posts/", "posts/ice/", "postscript/", "notes/snow/", "tags/ice/"];
  const sitemap = sitemapOf(Object.fromEntries(paths.map((path) => [path, "2026-12-01"])));
  const { archive, formsTo } = siteWith(t, { "sitemap.xml": sitemap }, []);
  assert.equal((await archive("--sections", "posts,notes")).pages, 2);
  assert.deepEqual(pathsIn(formsTo("save")), ["posts/ice/", "notes/snow/"]);
});

test("a site with several languages has the pages of all of them", async (t) => {
  const index = ["en", "de"].map((language) => `<sitemap><loc>${SITE}/${language}/sitemap.xml</loc></sitemap>`);
  const files = {
    "sitemap.xml": `<sitemapindex>${index.join("")}</sitemapindex>`,
    "en/sitemap.xml": sitemapOf({ "en/posts/ice/": "" }),
    "de/sitemap.xml": sitemapOf({ "de/posts/eis/": "", "de/notes/schnee/": "" }),
  };
  const { archive, formsTo } = siteWith(t, files, []);
  await archive("--sections=en/posts,de/posts");
  assert.deepEqual(pathsIn(formsTo("save")), ["en/posts/ice/", "de/posts/eis/"]);
});

test("the archive is asked about its jobs until all are done", async (t) => {
  const [a, b, c] = [{ job_id: "job-a" }, { job_id: "job-b" }, { job_id: "job-c" }];
  const rounds = [
    [{ ...a, status: "pending" }, { ...b, status: "success" }, { ...c, status: "pending" }],
    [{ ...a, status: "error", message: "The page did not answer." }, { ...b, status: "error" }],
    [{ ...c, status: "success" }, null],
  ];
  const pages = sitemapOf({ "a/": "", "b/": "", "c/": "" });
  const { archive, formsTo } = siteWith(t, { "sitemap.xml": pages }, [], (path, form) =>
    path === "/save" ? willing(path, form) : Response.json(rounds.shift()),
  );
  const { archived, atWork, problems } = await archive();
  assert.deepEqual([archived, atWork, problems], [2, 0, [`No copy of ${SITE}/a/: The page did not answer.`]]);
  assert.deepEqual(formsTo("save/status").map(({ job_ids }) => job_ids), ["job-a,job-b,job-c", "job-a,job-c", "job-c"]);
});

test("a page that the archive does not take leaves room for the next one", async (t) => {
  const pages = sitemapOf({ "a/": "", "b/": "", "c/": "" });
  const { archive, formsTo } = siteWith(t, { "sitemap.xml": pages }, [], (path, form) =>
    form.url?.endsWith("/a/") ? Response.json({ message: "This URL is blocked." }) : willing(path, form),
  );
  const { asked, archived, waiting, problems } = await archive("--max-pages", "2");
  assert.deepEqual([asked, archived, waiting], [2, 1, 1]);
  assert.deepEqual(problems, [`No copy of ${SITE}/a/: This URL is blocked.`]);
  assert.deepEqual(pathsIn(formsTo("save")), ["a/", "b/"]);
});

test("a run ends when the archive refuses to work, and says why", async (t) => {
  const answers = [
    Response.json({ message: "You need to be logged in." }, { status: 401 }),
    new Response("<h1>Busy</h1>", { status: 503 }),
    new Response("<h1>Welcome</h1>"),
  ];
  const pages = sitemapOf({ "a/": "", "b/": "" });
  const { archive } = siteWith(t, { "sitemap.xml": pages }, [], () => answers.shift() ?? assert.fail());
  for (const reason of [/ returned HTTP 401: You need to be logged in\.$/, / returned HTTP 503$/, /JSON/]) {
    const { asked, waiting, problems } = await archive();
    assert.deepEqual([asked, waiting, problems.length], [0, 2, 1]);
    assert.match(problems[0] ?? "", /^The run ended early: /);
    assert.match(problems[0] ?? "", reason);
  }
});

test("there is time between two requests, and a run ends at its deadline", async (t) => {
  const pages = sitemapOf({ "a/": "", "b/": "", "c/": "", "d/": "" });
  const { archive, times } = siteWith(t, { "sitemap.xml": pages }, [], (path, form) =>
    path === "/save" ? willing(path, form) : Response.json([]),
  );
  const { asked, atWork, waiting, problems } = await archive("--max-duration-ms", "35000");
  assert.deepEqual([asked, atWork, waiting, problems], [3, 3, 1, []]);
  assert.deepEqual(times.splice(0), [0, 10, 20, 30]);

  assert.equal((await archive("--max-pages=1", "--max-duration-ms=35000")).atWork, 1);
  // The list, the page, and then twice the question whether the page is done.
  assert.deepEqual(times.map((time) => time - 30), [0, 10, 20, 30]);
});

test("the report has the counts and the problems", () => {
  const counts = { pages: 9, missing: 2, outdated: 5, asked: 4, archived: 2, atWork: 1, waiting: 3 };
  assert.equal(
    report({ ...counts, problems: ["No copy of a: Too slow"] }),
    "Internet Archive: 9 page(s), 2 without a copy and 5 with an old one. " +
      "Asked for 4, got 2, 1 still at work; 3 wait for the next run.\nNo copy of a: Too slow",
  );
});

test("the command shows its help, and asks nobody without the keys", async (t) => {
  const { status, stdout } = runScript("archive-pages.ts", "--help");
  assert.equal(status, 0);
  assert.match(stdout, /^Usage: node scripts\/archive-pages\.ts \[options\]\n/);

  const requests = answerFetches(t, () => assert.fail("Nobody should be asked"));
  const warn = t.mock.method(console, "warn", () => {});
  assert.equal(await run(["--site-url", SITE], { ARCHIVE_ORG_ACCESS_KEY: "access", ARCHIVE_ORG_SECRET_KEY: " " }), 0);
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /^ARCHIVE_ORG_ACCESS_KEY and .* are required\. Skipping/);
  assert.deepEqual(requests, []);
});
