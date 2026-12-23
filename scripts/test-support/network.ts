// Answers what a script under test fetches and imports. Nothing here uses the network.

import { registerHooks } from "node:module";
import type { TestContext } from "node:test";

export interface Fetched {
  url: string;
  init: RequestInit;
}

/** Answers every fetch of a test. Returns the requests, which fill up as they are made. */
export function answerFetches(
  t: TestContext,
  answer: (url: URL, init: RequestInit) => Response | Promise<Response>,
): Fetched[] {
  const requests: Fetched[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit = {}) => {
    requests.push({ url: String(input), init });
    init.signal?.throwIfAborted();
    return answer(new URL(input), init);
  });
  return requests;
}

type Answer = (url: string) => Record<string, unknown>;

let answerImport: Answer = () => {
  throw new Error("This test does not expect an import");
};
let generation = 0;
const served = new Map<string, Record<string, unknown>>();
Object.assign(globalThis, { servedModules: served });

// Node cannot import over HTTP, so this answers in its place.
registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith("https://")) return next(specifier, context);
    // Node keeps a module for as long as it runs. The number keeps one test from getting
    // the module of another.
    return { url: `${specifier}#${generation}`, format: "module", shortCircuit: true };
  },
  load(url, context, next) {
    if (!url.startsWith("https://")) return next(url, context);
    const module = answerImport(url.slice(0, url.lastIndexOf("#")));
    served.set(url, module);
    const address = JSON.stringify(url);
    const source = Object.keys(module)
      // The name can be "default", which no variable can have.
      .map((name, index) => `const v${index} = servedModules.get(${address}).${name}; export { v${index} as ${name} };`)
      .join("\n");
    return { format: "module", source, shortCircuit: true };
  },
});

/** Answers every import of an https: address with an object of exports. Returns the addresses. */
export function answerImports(answer: Answer): string[] {
  const requests: string[] = [];
  generation += 1;
  answerImport = (url) => {
    requests.push(url);
    return answer(url);
  };
  return requests;
}
