// The small scripts that prepare a page for the services that a site can use. No service is asked here.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type {} from "../assets/js/antics-optout.ts";
import type {} from "../assets/js/clarity-init.ts";
import type {} from "../assets/js/clicky-init.ts";
import type {} from "../assets/js/commentbox-init.ts";
import type {} from "../assets/js/graphcomments-init.ts";
import type {} from "../assets/js/intensedebate-init.ts";
import type {} from "../assets/js/littlefoot-init.ts";
import type {} from "../assets/js/mathjax-config.ts";
import type {} from "../assets/js/plausible-init.ts";
import type {} from "../assets/js/remark42-init.ts";
import type {} from "../assets/js/remarkbox-init.ts";
import { find, openPage, settle } from "./test-support/page.ts";

const CHECKSUM = `sha384-${"A".repeat(64)}`;

interface Setup {
  /** The data attributes of the script. */
  settings?: Record<string, string>;
  markup?: string;
  address?: string;
  /** What has happened on the page before the script runs. */
  before?: () => void;
}

/** Runs a script in a page with the dark theme. Returns the scripts that it adds to the page. */
async function start(
  t: TestContext,
  script: string,
  { settings = {}, markup = "", address, before }: Setup = {},
): Promise<HTMLScriptElement[]> {
  const { run } = openPage(t, `${markup}<script></script>`, address);
  const running = find<HTMLScriptElement>("script");
  Object.assign(running.dataset, settings);
  running.nonce = "n0nce";
  Object.defineProperty(document, "currentScript", { value: running });
  document.documentElement.dataset.theme = "dark";
  const added: HTMLScriptElement[] = [];
  document.head.append = (...files) => void added.push(...(files as HTMLScriptElement[]));
  before?.();
  await run(script);
  return added;
}

/** What the browser is asked to load, as it would be written in the page. */
function attributesOf({ attributes }: Element): Record<string, string> {
  return Object.fromEntries([...attributes].map(({ name, value }) => [name, value]));
}

test("GraphComment gets the ID of the site, and its script is added", async (t) => {
  const src = "https://graphcomment.com/js/integration.js";
  const added = await start(t, "graphcomments-init.ts", { settings: { graphcommentsId: " my-site " } });
  assert.deepEqual(window.gc_params, { graphcomment_id: "my-site", fixed_header_height: 0 });
  // With "crossorigin" the browser would refuse the file, because its server does not let other sites read it.
  assert.deepEqual(added.map(attributesOf), [{ src, referrerpolicy: "no-referrer" }]);
  assert.equal(added[0]?.nonce, "n0nce");

  const checked = await start(t, "graphcomments-init.ts", {
    settings: { graphcommentsId: "my-site", graphcommentsIntegrity: CHECKSUM },
  });
  assert.deepEqual(checked.map(attributesOf), [
    { src, integrity: CHECKSUM, referrerpolicy: "no-referrer", crossorigin: "anonymous" },
  ]);
});

test("a script with a malformed checksum is not added, because the browser would not check it", async (t) => {
  for (const graphcommentsIntegrity of ["sha384-abc", "md5-abc", `${CHECKSUM} sha256-abc`]) {
    const added = await start(t, "graphcomments-init.ts", {
      settings: { graphcommentsId: "my-site", graphcommentsIntegrity },
    });
    assert.equal(added.length, 0, graphcommentsIntegrity);
  }
});

test("IntenseDebate finds the account, and the two names that it fills in itself", async (t) => {
  const settings = { intensedebateId: "abc123" };
  await start(t, "intensedebate-init.ts", { settings });
  assert.equal(window.idcomments_acct, "abc123");
  assert.deepEqual(
    ["idcomments_post_id", "idcomments_post_url"].filter((name) => !(name in window)),
    [],
  );

  const before = (): void => void (window.idcomments_post_id = "post-1");
  await start(t, "intensedebate-init.ts", { settings, before });
  assert.equal(window.idcomments_post_id, "post-1");
});

test("Remarkbox shows the comments of the page in a frame that gets their height", async (t) => {
  const fitted: Parameters<NonNullable<Window["iFrameResize"]>>[] = [];
  const setup: Setup = {
    settings: { remarkboxId: "key-1" },
    markup: '<div id="remarkbox-div"></div>',
    before: () => {
      document.title = "Q & A";
      window.iFrameResize = (...call) => void fitted.push(call);
    },
  };
  await start(t, "remarkbox-init.ts", { ...setup, address: "https://example.com/posts/a/?b=c#reply-7" });
  const frame = find<HTMLIFrameElement>("#remarkbox-div > iframe");
  const { origin, pathname, searchParams, hash } = new URL(frame.src);
  assert.equal(origin + pathname, "https://my.remarkbox.com/embed");
  assert.deepEqual(Object.fromEntries(searchParams), {
    rb_owner_key: "key-1",
    thread_title: "Q & A",
    thread_uri: "https://example.com/posts/a/?b=c#reply-7",
  });
  assert.equal(hash, "#reply-7");
  assert.equal(frame.getAttribute("sandbox"), "allow-scripts allow-forms allow-popups allow-same-origin");

  const [options, fittedFrame] = fitted[0]!;
  assert.equal(fittedFrame === frame, true);
  assert.deepEqual(options.checkOrigin, ["https://my.remarkbox.com"]);
  const anchors: string[] = [];
  const iFrameResizer = { moveToAnchor: (fragment: string) => void anchors.push(fragment) };
  options.initCallback({ iFrameResizer });
  assert.deepEqual(anchors, ["#reply-7"]);

  // An address without a fragment leads to no comment in particular.
  await start(t, "remarkbox-init.ts", setup);
  fitted[1]![0].initCallback({ iFrameResizer });
  assert.equal(anchors.length, 1);
});

test("Remarkbox keeps its frame when the script for the height is missing", async (t) => {
  await start(t, "remarkbox-init.ts", {
    settings: { remarkboxId: "key-1" },
    markup: '<div id="remarkbox-div"></div>',
  });
  assert.equal(find("#remarkbox-div > iframe").getAttribute("height"), "600");
});

test("Remark42 starts in the theme of the page and follows it", async (t) => {
  const added = await start(t, "remark42-init.ts", {
    settings: { remark42Host: "https://comments.example/base/", remark42SiteId: "blog" },
  });
  assert.deepEqual(added.map(attributesOf), [
    { src: "https://comments.example/base/web/embed.js", referrerpolicy: "no-referrer" },
  ]);
  const config = window.remark_config;
  assert.deepEqual(config, {
    host: "https://comments.example/base",
    site_id: "blog",
    components: ["embed"],
    theme: "dark",
  });

  // The reader changes the theme before the comments have started, and again after that.
  document.documentElement.dataset.theme = "light";
  await settle();
  assert.equal(window.remark_config?.theme, "light");
  const themes: string[] = [];
  window.REMARK42 = { changeTheme: (theme) => void themes.push(theme) };
  document.documentElement.dataset.theme = "dark";
  await settle();
  assert.deepEqual(themes, ["dark"]);
});

test("Remark42 is only loaded from a server on HTTPS", async (t) => {
  for (const remark42Host of ["http://comments.example", "//comments.example", "https://a:b@comments.example", ""]) {
    const added = await start(t, "remark42-init.ts", { settings: { remark42Host, remark42SiteId: "blog" } });
    assert.equal(added.length, 0, remark42Host);
    assert.equal("remark_config" in window, false, remark42Host);
  }
});

test("CommentBox and Littlefoot are started when their own scripts are there", async (t) => {
  const settings = { commentboxId: "5712-proj" };
  const started: string[] = [];
  await start(t, "commentbox-init.ts", {
    settings,
    before: () => void (window.commentBox = (project) => void started.push(project)),
  });
  await start(t, "littlefoot-init.ts", {
    before: () => void (window.littlefoot = { default: () => void started.push("littlefoot") }),
  });
  assert.deepEqual(started, ["5712-proj", "littlefoot"]);

  // Their hosts can be out of reach.
  await assert.doesNotReject(start(t, "commentbox-init.ts", { settings }));
  await assert.doesNotReject(start(t, "littlefoot-init.ts"));
});

test("calls for Clarity wait until its script has loaded", async (t) => {
  const added = await start(t, "clarity-init.ts", { settings: { clarityId: "abc123" } });
  assert.deepEqual(added.map(attributesOf), [
    { src: "https://www.clarity.ms/tag/abc123", referrerpolicy: "strict-origin-when-cross-origin" },
  ]);
  const { clarity } = window;
  assert.ok(clarity);
  clarity("set", "plan", "free");
  clarity("consent");
  assert.deepEqual(clarity.q, [["set", "plan", "free"], ["consent"]]);
});

test("the page is told when MathJax has written its formulas", async (t) => {
  await start(t, "mathjax-config.ts");
  const startup = window.MathJax?.startup;
  assert.ok(startup);
  const steps: string[] = [];
  document.addEventListener("mathjax:typeset", () => void steps.push("told"));
  startup.defaultPageReady = async () => {
    await settle();
    steps.push("written");
  };
  await startup.pageReady();
  assert.deepEqual(steps, ["written", "told"]);
});

test("MathJax takes its fonts from where the page says", async (t) => {
  const fontPath = "https://files.example/%%FONT%%-font@%%VERSION%%";
  await start(t, "mathjax-config.ts", { settings: { mathjaxFonts: fontPath } });
  assert.deepEqual(window.MathJax?.output, { fontPath });

  // A site can have a template of its own that says nothing about them. MathJax has a default.
  await start(t, "mathjax-config.ts");
  assert.deepEqual(window.MathJax?.output, {});
});

/** Where MathJax has its files for speech. */
const SPEECH = {
  path: "https://files.example/sre",
  worker: "speech-worker.js",
  maps: "https://files.example/sre/mathmaps",
};

test("the worker for speech comes from a file of the site, which gets the addresses that it needs", async (t) => {
  const addresses: string[] = [];
  class StandIn {
    onmessage: Worker["onmessage"] = null;
    constructor(address: string) {
      addresses.push(address);
    }
  }
  Object.assign(globalThis, { Worker: StandIn });
  t.after(() => Reflect.deleteProperty(globalThis, "Worker"));

  await start(t, "mathjax-config.ts", { settings: { mathjaxWorker: "/js/mathjax-worker.abc.js" } });
  const startup = window.MathJax?.startup;
  assert.ok(startup);
  startup.defaultReady = () => {
    startup.adaptor = { createWorker: () => Promise.reject(new Error("The policy forbids blob:")) };
  };
  startup.ready();
  const listener = (): void => {};
  const worker = await startup.adaptor?.createWorker(listener, SPEECH);
  assert.equal(worker?.onmessage, listener);
  const { pathname, search } = new URL(addresses[0] ?? "", "https://example.com");
  assert.equal(pathname, "/js/mathjax-worker.abc.js");

  // That file, in the worker. MathJax's own one looks for the folder with the languages as soon as it runs.
  const loaded: unknown[] = [];
  const self: { maps?: string } = {};
  Object.assign(globalThis, { self, importScripts: (address: string) => void loaded.push([address, self.maps]) });
  t.after(() => ["self", "importScripts"].forEach((name) => Reflect.deleteProperty(globalThis, name)));
  await start(t, "mathjax-worker.ts", { address: `https://example.com/js/mathjax-worker.abc.js${search}` });
  assert.deepEqual(loaded, [["https://files.example/sre/speech-worker.js", SPEECH.maps]]);
});

test("without that file, MathJax starts the worker in its own way", async (t) => {
  await start(t, "mathjax-config.ts");
  const startup = window.MathJax?.startup;
  assert.ok(startup);
  const adaptor = { createWorker: () => Promise.reject(new Error("Not asked here")) };
  startup.defaultReady = () => void (startup.adaptor = { ...adaptor });
  startup.ready();
  assert.equal(startup.adaptor?.createWorker, adaptor.createWorker);
});

test("a formula can link to a website or a mail address, and to nothing else", async (t) => {
  await start(t, "mathjax-config.ts");
  const { safeOptions } = window.MathJax?.options as {
    safeOptions: { allow: Record<string, string>; safeProtocols: Record<string, boolean> };
  };
  assert.deepEqual(new Set(Object.values(safeOptions.allow)), new Set(["safe"]));
  const protocols = Object.entries(safeOptions.safeProtocols);
  assert.deepEqual(
    protocols.filter(([, isAllowed]) => isAllowed).map(([name]) => name),
    ["http", "https", "mailto"],
  );
});

test("dynamic font load failures do not leak unhandled rejections, recover on retry, and stay quiet on unload", async (t) => {
  await start(t, "mathjax-config.ts");
  const mjx = window.MathJax;
  assert.ok(mjx);
  const { startup } = mjx;

  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown): void => void unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  t.after(() => process.off("unhandledRejection", onUnhandled));

  const packages = new Map<string, { hasFailed?: boolean }>();
  let failLoad = true;
  let setups = 0;
  const entry: { file: string; failed?: boolean; promise?: Promise<unknown>; setup(): void } = {
    file: "script",
    setup: () => {
      setups += 1;
    },
  };
  const asyncLoad = (file: string): Promise<void> => {
    if (failLoad) {
      packages.set(file, { hasFailed: true });
      return Promise.reject(new Error(`failed to fetch ${file}`));
    }
    packages.set(file, { hasFailed: false });
    return Promise.resolve();
  };

  const internals = {
    mathjax: { mathjax: { asyncLoad } },
    components: { package: { Package: { packages, resolvePath: (name: string) => name } } },
  };
  const font = {
    dynamicFileName: (data: { file: string }) => `[font]/chtml/dynamic/${data.file}.js`,
    loadDynamicFile(data: typeof entry): Promise<unknown> {
      if (data.failed) return Promise.reject(new Error(`dynamic file '${data.file}' failed to load`));
      data.promise ??= Promise.resolve(internals.mathjax.mathjax.asyncLoad(this.dynamicFileName(data))).catch(() => {
        data.failed = true;
      });
      return data.promise.then(() => data.setup());
    },
  };
  startup.defaultReady = () => {
    mjx._ = internals;
    startup.output = { font };
  };
  startup.ready();

  // First load fails transiently: marks entry.failed without surfacing an unhandled rejection on retry.
  await font.loadDynamicFile(entry);
  assert.equal(entry.failed, true);
  const retryPromise = font.loadDynamicFile(entry);
  // Wait a tick without attaching a caller handler first, matching MathJax's retryAfter() throw path.
  await settle();
  assert.deepEqual(unhandled, []);
  await assert.rejects(retryPromise, /dynamic file 'script' failed to load/);

  // Recovery clears failed state and failed Package cache entries, then reloads and runs setup.
  failLoad = false;
  const beforeRecover = setups;
  await startup.recoverDynamicFiles?.();
  assert.equal(entry.failed, false);
  assert.equal(setups, beforeRecover + 1);
  assert.equal(packages.get("[font]/chtml/dynamic/script.js")?.hasFailed, false);

  // During page unload, in-flight or new dynamic loads stay pending instead of rejecting into page teardown.
  failLoad = true;
  let settledDuringUnload = false;
  window.dispatchEvent(new window.Event("pagehide"));
  void internals.mathjax.mathjax.asyncLoad("[font]/chtml/dynamic/calligraphic.js").then(
    () => void (settledDuringUnload = true),
    () => void (settledDuringUnload = true),
  );
  void font.loadDynamicFile({ file: "calligraphic", failed: true, setup: () => {} }).then(
    () => void (settledDuringUnload = true),
    () => void (settledDuringUnload = true),
  );
  await settle();
  assert.equal(settledDuringUnload, false);
  assert.deepEqual(unhandled, []);
  window.dispatchEvent(new window.Event("pageshow"));
});

test("chapter counts distinguish a change of format from a new article", async (t) => {
  const seen: string[] = [];
  await start(t, "antics-chapters.ts", {
    markup: '<article><div class="chapter-meta"><a href="/posts/a/">Open</a></div></article>',
    address: "https://example.org/read/?book=one&chapter=other#private",
    settings: { chapterPaths: "/posts/a/ /posts/b/" },
    before() {
      Object.defineProperty(document, "referrer", { value: "https://example.org/posts/a/?q=private" });
      window.antics = { event: (name, props) => seen.push(name + " " + JSON.stringify(props)) };
    },
  });
  const open = (href: string): void => {
    find<HTMLAnchorElement>("article a").href = href;
    find("article").dispatchEvent(new window.Event("reader:chapter", { bubbles: true }));
  };
  assert.equal(seen.length, 0);
  open("/posts/a/");
  open("/posts/a/?q=private#paragraph");
  open("https://other.example/posts/b/");
  open("/other/");
  open("/posts/b/#reading-place");
  open("/posts/a/");
  window.__anticsOptOut = true;
  open("/posts/b/");
  assert.deepEqual(seen, [
    'Switch /posts/a/ {"post":"/posts/a/"}',
    'Book /posts/b/ {"post":"/posts/b/"}',
    'Book /posts/a/ {"post":"/posts/a/"}',
  ]);
});

test("a link back to the post of the open chapter is a return", async (t) => {
  const seen: string[] = [];
  await start(t, "antics-chapters.ts", {
    markup: '<a class="series-position__reader" href="/read/?book=one&amp;chapter=a">Read</a>',
    address: "https://example.org/posts/a/",
    settings: { seriesPost: "/posts/a/" },
    before() {
      Object.defineProperty(document, "referrer", { value: "https://example.org/read/?chapter=a&book=one#notes" });
      window.antics = { event: (name) => seen.push(name) };
    },
  });
  assert.deepEqual(seen, ["Return /posts/a/"]);
});

test("an unrelated chapter does not discount an article", async (t) => {
  const seen: string[] = [];
  await start(t, "antics-chapters.ts", {
    markup: '<a class="series-position__reader" href="/read/?book=one&amp;chapter=a">Read</a>',
    address: "https://example.org/posts/a/",
    settings: { seriesPost: "/posts/a/" },
    before() {
      Object.defineProperty(document, "referrer", { value: "https://example.org/read/?book=one&chapter=b" });
      window.antics = { event: (name) => seen.push(name) };
    },
  });
  assert.equal(seen.length, 0);
});

test("Antics finds the opt-out when it loads", async (t) => {
  await start(t, "antics-optout.ts");
  assert.equal(window.__anticsOptOut, true);
});

test("events for Plausible wait until its script has loaded", async (t) => {
  await start(t, "plausible-init.ts");
  const { plausible } = window;
  assert.ok(plausible);
  plausible("signup", { props: { plan: "free" } });
  plausible("download");
  assert.deepEqual(plausible.q, [["signup", { props: { plan: "free" } }], ["download"]]);

  await start(t, "plausible-init.ts", { before: () => void (window.plausible = plausible) });
  assert.equal(window.plausible, plausible);
});

test("Clicky is loaded once its script can find the ID of the site, which is a number", async (t) => {
  const file = { src: "https://static.getclicky.com/js", referrerpolicy: "strict-origin-when-cross-origin" };
  const added = await start(t, "clicky-init.ts", { settings: { clickyId: " 100123 " } });
  assert.deepEqual(window.clicky_site_ids, [100123]);
  assert.deepEqual(added.map(attributesOf), [file]);

  const settings = { clickyId: "100123", clickyIntegrity: CHECKSUM };
  const checked = await start(t, "clicky-init.ts", { settings });
  assert.deepEqual(checked.map(attributesOf), [{ ...file, integrity: CHECKSUM, crossorigin: "anonymous" }]);

  for (const clickyId of ["100123x", ""]) {
    assert.equal((await start(t, "clicky-init.ts", { settings: { clickyId } })).length, 0, clickyId);
    assert.equal("clicky_site_ids" in window, false, clickyId);
  }
});

const GLOBALS = ["clarity", "gc_params", "idcomments_acct", "remark_config"];

for (const [script, setting] of [
  ["clarity-init.ts", "clarityId"],
  ["commentbox-init.ts", "commentboxId"],
  ["graphcomments-init.ts", "graphcommentsId"],
  ["intensedebate-init.ts", "intensedebateId"],
  ["remark42-init.ts", "remark42SiteId"],
  ["remarkbox-init.ts", "remarkboxId"],
] as const) {
  test(`${script} does nothing with an ID that cannot be right`, async (t) => {
    const calls: string[] = [];
    for (const id of ["../other", "a b", "a?b=c", ""]) {
      const added = await start(t, script, {
        settings: { remark42Host: "https://comments.example", [setting]: id },
        markup: '<div id="remarkbox-div"></div>',
        before: () => void (window.commentBox = (project) => void calls.push(project)),
      });
      assert.equal(added.length + calls.length + document.querySelectorAll("iframe").length, 0, id);
      assert.deepEqual(GLOBALS.filter((name) => name in window), [], id);
    }
  });
}
