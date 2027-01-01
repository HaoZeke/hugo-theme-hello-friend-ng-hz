// Trusted Types named/default policies and MathJax worker URL validation.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
  type TrustedHTML,
  type TrustedScriptURL,
  type TrustedTypePolicy,
  type TrustedTypePolicyFactory,
  type TrustedTypePolicyOptions,
  initTrustedTypes,
  parseMarkup,
  trustedScriptURL,
} from "../assets/js/lib/trusted-types.ts";
import { resolveMathJaxWorkerScript } from "../assets/js/mathjax-worker.ts";
import { openPage } from "./test-support/page.ts";

interface MockFactory extends TrustedTypePolicyFactory {
  policies: Map<string, TrustedTypePolicy>;
}

function installMockTrustedTypes(t: TestContext): MockFactory {
  const previous = (globalThis as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes;
  const policies = new Map<string, TrustedTypePolicy>();
  const mock: MockFactory = {
    policies,
    defaultPolicy: null,
    createPolicy(name: string, rules: TrustedTypePolicyOptions = {}): TrustedTypePolicy {
      if (policies.has(name)) throw new TypeError(`Policy ${name} already exists`);
      const policy: TrustedTypePolicy = {
        name,
        createHTML(input: string): TrustedHTML {
          const value = rules.createHTML ? rules.createHTML(input) : input;
          return { __brand: "TrustedHTML", toString: () => value };
        },
        createScript(input: string): never {
          if (rules.createScript) rules.createScript(input);
          throw new TypeError("createScript is disallowed");
        },
        createScriptURL(input: string): TrustedScriptURL {
          const value = rules.createScriptURL ? rules.createScriptURL(input) : input;
          return { __brand: "TrustedScriptURL", toString: () => value };
        },
      };
      policies.set(name, policy);
      if (name === "default") mock.defaultPolicy = policy;
      return policy;
    },
  };
  (globalThis as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes = mock;
  t.after(() => {
    if (previous === undefined) delete (globalThis as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes;
    else (globalThis as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes = previous;
  });
  return mock;
}

test("initTrustedTypes registers named and audited default policies", (t) => {
  openPage(t, "<p>hello</p>", "https://rgoswami.me/posts/test/");
  document.documentElement.dataset.trustedScriptOrigins = "https://comments.turtletech.us https://antics-api.turtletech.us";
  const mock = installMockTrustedTypes(t);

  initTrustedTypes();
  initTrustedTypes(); // Idempotent for the same factory.

  assert.ok(mock.policies.has("hello-friend-ng-hz"));
  assert.ok(mock.defaultPolicy);

  // Default policy allows same-origin and allowlisted HTTPS script origins, rejects everything else.
  assert.equal(String(mock.defaultPolicy.createScriptURL("/mathjax/sre.js")), "/mathjax/sre.js");
  assert.equal(
    String(mock.defaultPolicy.createScriptURL("https://comments.turtletech.us/katex.min.js")),
    "https://comments.turtletech.us/katex.min.js",
  );
  assert.throws(() => mock.defaultPolicy?.createScriptURL("https://evil.example/payload.js"), TypeError);
  assert.throws(() => mock.defaultPolicy?.createScriptURL("javascript:alert(1)"), TypeError);
  assert.throws(() => mock.defaultPolicy?.createScriptURL("data:text/javascript,alert(1)"), TypeError);
  assert.throws(() => mock.defaultPolicy?.createScript("alert(1)"), TypeError);

  // Default policy HTML sanitizer strips scripts/handlers/unsafe URLs while preserving safe markup.
  assert.equal(String(mock.defaultPolicy.createHTML("")), "");
  const cleaned = String(
    mock.defaultPolicy.createHTML(
      '<p onclick="evil()">Safe <span class="katex">x</span></p>' +
        '<a href="javascript:alert(1)">bad</a>' +
        '<a href="https://rgoswami.me/">good</a>' +
        "<script>alert(1)</script><iframe src='https://evil.example'></iframe>",
    ),
  );
  assert.match(cleaned, /Safe/);
  assert.match(cleaned, /class="katex"/);
  assert.match(cleaned, /https:\/\/rgoswami\.me\//);
  assert.doesNotMatch(cleaned, /<script|<iframe|onclick|javascript:/i);
});

test("the theme and the reader share one registration across separate bundles", async (t) => {
  openPage(t, "<p>Book</p>", "https://example.org/read/");
  const mock = installMockTrustedTypes(t);
  // A URL with a query gives the second entry point its own module state.
  const url = new URL("../assets/js/lib/trusted-types.ts?reader", import.meta.url);
  const reader = (await import(url.href)) as typeof import("../assets/js/lib/trusted-types.ts");
  assert.notEqual(reader.initTrustedTypes, initTrustedTypes);
  initTrustedTypes();
  reader.initTrustedTypes();
  const chapter = '<html xmlns="http://www.w3.org/1999/xhtml"><body>Page 12</body></html>';
  const doc = reader.parseMarkup(chapter, "application/xhtml+xml");
  assert.equal(doc.documentElement.textContent, "Page 12");
  assert.equal(String(reader.trustedScriptURL("/mathjax/worker.js")), "/mathjax/worker.js");
  assert.deepEqual([...mock.policies.keys()], ["hello-friend-ng-hz", "default"]);
  assert.throws(() => mock.defaultPolicy!.createScript(""), TypeError);
  assert.throws(() => mock.defaultPolicy!.createScriptURL("https://other.example/file.js"), TypeError);
  assert.throws(() => reader.trustedScriptURL("javascript:void(0)"), TypeError);
});

test("trustedScriptURL and parseMarkup wrap values through hello-friend-ng-hz policy", (t) => {
  openPage(t, "<p>hello</p>", "https://rgoswami.me/posts/test/");
  const mock = installMockTrustedTypes(t);

  const wrapped = trustedScriptURL("/sw.js") as unknown as TrustedScriptURL;
  assert.equal(wrapped.__brand, "TrustedScriptURL");
  assert.equal(String(wrapped), "/sw.js");
  assert.equal(String(trustedScriptURL("https://cdn.example/lib.js")), "https://cdn.example/lib.js");
  assert.throws(() => trustedScriptURL("javascript:alert(1)"), TypeError);
  assert.throws(() => trustedScriptURL("http://other.example/lib.js"), TypeError);
  assert.throws(() => trustedScriptURL("//evil.example/lib.js"), TypeError);
  assert.throws(() => trustedScriptURL("https://user:pass@cdn.example/lib.js"), TypeError);

  const doc = parseMarkup("<p>Test <strong>markup</strong></p>", "text/html");
  assert.equal(doc.body.textContent, "Test markup");
  assert.ok(mock.policies.has("hello-friend-ng-hz"));
});

test("trustedScriptURL validates URLs even when browser lacks Trusted Types", (t) => {
  openPage(t, "<p>hello</p>", "https://rgoswami.me/posts/test/");
  const previous = (globalThis as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes;
  delete (globalThis as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes;
  t.after(() => {
    if (previous !== undefined) (globalThis as { trustedTypes?: TrustedTypePolicyFactory }).trustedTypes = previous;
  });

  assert.equal(trustedScriptURL("/sw.js"), "/sw.js");
  assert.throws(() => trustedScriptURL("blob:https://rgoswami.me/abc"), TypeError);
});

test("resolveMathJaxWorkerScript restricts importScripts to same-origin or HTTPS JS files", () => {
  assert.equal(
    resolveMathJaxWorkerScript("/mathjax/a11y/sre-worker.js", "https://rgoswami.me/js/mathjax-worker.js", "https://rgoswami.me"),
    "https://rgoswami.me/mathjax/a11y/sre-worker.js",
  );
  assert.equal(
    resolveMathJaxWorkerScript("https://files.example/sre/speech-worker.js", "https://rgoswami.me/js/mathjax-worker.js", "https://rgoswami.me"),
    "https://files.example/sre/speech-worker.js",
  );
  assert.throws(
    () => resolveMathJaxWorkerScript("http://evil.example/xss.js", "https://rgoswami.me/js/mathjax-worker.js", "https://rgoswami.me"),
    TypeError,
  );
  assert.throws(
    () => resolveMathJaxWorkerScript("javascript:alert(1)//.js", "https://rgoswami.me/js/mathjax-worker.js", "https://rgoswami.me"),
    TypeError,
  );
  assert.throws(
    () => resolveMathJaxWorkerScript("//evil.example/xss.js", "https://rgoswami.me/js/mathjax-worker.js", "https://rgoswami.me"),
    TypeError,
  );
  assert.throws(
    () => resolveMathJaxWorkerScript("https://user:pass@files.example/sre/speech-worker.js", "https://rgoswami.me/js/mathjax-worker.js", "https://rgoswami.me"),
    TypeError,
  );
  assert.throws(
    () => resolveMathJaxWorkerScript("/posts/not-a-script/", "https://rgoswami.me/js/mathjax-worker.js", "https://rgoswami.me"),
    TypeError,
  );
  assert.throws(
    () => resolveMathJaxWorkerScript("", "https://rgoswami.me/js/mathjax-worker.js", "https://rgoswami.me"),
    TypeError,
  );
});
