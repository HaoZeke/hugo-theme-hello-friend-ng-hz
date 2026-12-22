// The small scripts that prepare a page for the services that a site can use. No service is asked here.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type {} from "../assets/js/graphcomments-init.ts";
import type {} from "../assets/js/intensedebate-init.ts";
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

const GLOBALS = ["gc_params", "idcomments_acct", "remark_config"];

for (const [script, setting] of [
  ["graphcomments-init.ts", "graphcommentsId"],
  ["intensedebate-init.ts", "intensedebateId"],
  ["remark42-init.ts", "remark42SiteId"],
  ["remarkbox-init.ts", "remarkboxId"],
] as const) {
  test(`${script} does nothing with an ID that cannot be right`, async (t) => {
    for (const id of ["../other", "a b", "a?b=c", ""]) {
      const added = await start(t, script, {
        settings: { remark42Host: "https://comments.example", [setting]: id },
        markup: '<div id="remarkbox-div"></div>',
      });
      assert.equal(added.length + document.querySelectorAll("iframe").length, 0, id);
      assert.deepEqual(GLOBALS.filter((name) => name in window), [], id);
    }
  });
}
