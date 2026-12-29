// Running Python code blocks in the page via a same-origin Pyodide Web Worker.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { pyImportsIn } from "../assets/js/lib/py-engine.ts";
import type { PyIndex } from "../assets/js/lib/py-files.ts";
import { answerFetches } from "./test-support/network.ts";
import { click, find, openPage, settle, textsOf, until } from "./test-support/page.ts";

const SITE = "https://example.com/pyodide/";

const INDEX: PyIndex = {
  py: {
    folder: "py/0.27.5",
    worker: "py/0.27.5/pyodide-worker.js",
    files: [
      { file: "py/0.27.5/pyodide-worker.js", size: 1_000_000, length: 6 },
      { file: "py/0.27.5/pyodide.asm.wasm", size: 1_000_000, length: 4 },
    ],
  },
  packages: {
    numpy: {
      file: "packages/11111111/numpy-2.2.3-cp312-cp312-pyodide.whl",
      size: 1_000_000,
      length: 5,
      imports: ["numpy"],
      needs: [],
    },
    scipy: {
      file: "packages/22222222/scipy-1.14.1-cp312-cp312-pyodide.whl",
      size: 1_000_000,
      length: 5,
      imports: ["scipy"],
      needs: ["numpy"],
    },
    "scikit-learn": {
      file: "packages/33333333/scikit_learn-1.6.0-cp312-cp312-pyodide.whl",
      size: 1_000_000,
      length: 5,
      imports: ["sklearn"],
      needs: ["scipy"],
    },
    helper: {
      file: "packages/44444444/helper-1.0.0-py3-none-any.whl",
      size: 1_000_000,
      length: 6,
      imports: ["helper"],
      needs: [],
    },
  },
};

interface WorkerSession {
  url: string;
  options: WorkerOptions | undefined;
  indexUrl: string;
  loadedUrls: string[];
  ran: string[];
  images: Set<object>;
  terminated: boolean;
}

function gate(): { passed: Promise<void>; open: () => void } {
  let open = (): void => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open };
}

interface Setup {
  packages?: string;
  started?: Promise<void>;
  waited?: Promise<void>;
  answer?: (path: string) => Promise<Response> | Response | undefined;
}

async function openPythonArticle(t: TestContext, codes: string[], setup: Setup = {}) {
  const { packages = "", started = Promise.resolve(), waited = new Promise(() => {}), answer } = setup;
  const page = openPage(
    t,
    `${codes.map(blockOf).join("")}<script data-pyodide="/pyodide/" data-py-packages="${packages}"></script>`,
    "https://example.com/posts/py/",
  );
  Object.defineProperty(document, "currentScript", { value: find("script"), configurable: true });

  const sessions: WorkerSession[] = [];
  class FakeWorker extends EventTarget {
    session: WorkerSession;
    constructor(url: string | URL, options?: WorkerOptions) {
      super();
      this.session = {
        url: String(url),
        options,
        indexUrl: "",
        loadedUrls: [],
        ran: [],
        images: new Set(),
        terminated: false,
      };
      sessions.push(this.session);
    }
    postMessage(data: { id: number; kind: string; indexUrl?: string; urls?: string[]; code?: string }): void {
      void this.handle(data);
    }
    private async handle(data: {
      id: number;
      kind: string;
      indexUrl?: string;
      urls?: string[];
      code?: string;
    }): Promise<void> {
      if (data.kind === "init") {
        this.session.indexUrl = data.indexUrl ?? "";
        await started;
        if (this.session.terminated) return;
        this.dispatchEvent(new MessageEvent("message", { data: { id: data.id, kind: "ok" } }));
        return;
      }
      if (data.kind === "load") {
        this.session.loadedUrls.push(...(data.urls ?? []));
        this.dispatchEvent(new MessageEvent("message", { data: { id: data.id, kind: "ok" } }));
        return;
      }
      if (data.kind === "run") {
        const code = data.code ?? "";
        this.session.ran.push(code);
        const output: { kind: "output" | "message" | "error"; text: string }[] = [];
        const plots: object[] = [];
        for (const line of code.split("\n")) {
          const [, call, text = ""] = /^(\w+)\("?([^"]*)"?\)$/.exec(line.trim()) ?? [];
          if (call === "wait") await waited;
          if (call === "print") output.push({ kind: "output", text });
          if (call === "warn") output.push({ kind: "message", text });
          if (call === "raise") {
            output.push({ kind: "error", text: `ValueError: ${text}` });
            break;
          }
          if (call === "plot") {
            const image: object = { width: 640, height: 480, close: () => this.session.images.delete(image) };
            this.session.images.add(image);
            plots.push(image);
          }
        }
        if (this.session.terminated) return;
        this.dispatchEvent(new MessageEvent("message", { data: { id: data.id, kind: "result", output, plots } }));
      }
    }
    terminate(): void {
      this.session.terminated = true;
    }
  }

  const prevWorker = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  Object.defineProperty(globalThis, "Worker", { value: FakeWorker, configurable: true, writable: true });
  t.after(() => {
    if (prevWorker) Object.defineProperty(globalThis, "Worker", prevWorker);
    else Reflect.deleteProperty(globalThis, "Worker");
  });

  const requests = answerFetches(t, ({ href }) => {
    const path = href.replace(SITE, "");
    const custom = answer?.(path);
    if (custom) return custom;
    if (path === "index.json") return Response.json(INDEX);
    return new Response(path);
  });

  await page.run("run-code.ts");
  return { page, requests, sessions };
}

function blockOf(code: string): string {
  const lines = code.split("\n").map((line, index) => {
    const text = line.replaceAll("<", "&lt;");
    return `<span class="line"><span class="ln">${index + 1}</span><span class="cl">${text}\n</span></span>`;
  });
  return `<div class="highlight-wrapper code-block" data-run="python">
    <div class="code-block__header"><span class="code-block__lang">python</span></div>
    <div class="highlight"><pre tabindex="0" class="chroma"><code>${lines.join("")}</code></pre></div></div>`;
}

const blockAt = (number: number): Element =>
  document.querySelectorAll(".code-block")[number - 1] ?? assert.fail(`There is no block ${number}`);

const button = (action: string, number: number) =>
  find<HTMLButtonElement>(`[aria-label="${action} block ${number}"]`);

function resultOf(number: number): (string | null)[][] {
  const parts = blockAt(number).querySelectorAll(".code-result__progress, .code-result__content > *");
  return [...parts].map((part) => [
    part.className.replace(/.*(?:--|__)/, ""),
    part.getAttribute("aria-label") ?? part.textContent,
  ]);
}

const isDone = (): Promise<void> => until(() => !document.querySelector('[aria-label^="Stop "]'));

async function runBlock(number: number): Promise<void> {
  click(button("Run", number));
  await isDone();
}

test("pyImportsIn finds top-level modules from import and from-import statements and skips comments", () => {
  const code = `
# import ignored_mod
import numpy as np, scipy.optimize as opt
from sklearn.linear_model import Ridge
import os; import matplotlib.pyplot as plt  # from fake import x
`;
  assert.deepEqual(pyImportsIn(code).sort(), ["matplotlib", "numpy", "os", "scipy", "sklearn"]);
});

test("Python stays idle until Run, loads only locked same-origin wheels and dependencies, and renders plots", async (t) => {
  const { requests, sessions } = await openPythonArticle(
    t,
    ['from sklearn.linear_model import Ridge\nprint("fit")\nplot()', 'print("done")'],
    { packages: "helper" },
  );
  await settle();
  assert.deepEqual(textsOf(".code-block__header button", blockAt(1)), ["Run", "Edit"]);
  assert.deepEqual([requests, sessions], [[], []]);

  await runBlock(1);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0]?.url, `${SITE}py/0.27.5/pyodide-worker.js`);
  assert.deepEqual(sessions[0]?.options, { type: "module" });
  assert.equal(sessions[0]?.indexUrl, `${SITE}py/0.27.5/`);
  assert.deepEqual(sessions[0]?.loadedUrls, [
    `${SITE}packages/44444444/helper-1.0.0-py3-none-any.whl`,
    `${SITE}packages/11111111/numpy-2.2.3-cp312-cp312-pyodide.whl`,
    `${SITE}packages/22222222/scipy-1.14.1-cp312-cp312-pyodide.whl`,
    `${SITE}packages/33333333/scikit_learn-1.6.0-cp312-cp312-pyodide.whl`,
  ]);
  assert.deepEqual(resultOf(1), [
    ["output", "fit"],
    ["plot", "Plot 1 of block 1"],
  ]);
  assert.equal(sessions[0]?.images.size, 0);

  await runBlock(2);
  assert.equal(sessions.length, 1);
  assert.deepEqual(resultOf(2), [["output", "done"]]);
});

test("Stop terminates the Python worker and restarts Python cleanly on the next run", async (t) => {
  const waiting = gate();
  const { sessions } = await openPythonArticle(t, ["wait()", 'print("after")'], { waited: waiting.passed });
  click(button("Run", 1));
  await until(() => sessions[0]?.ran.length === 1);
  click(button("Stop", 1));
  await isDone();
  assert.equal(sessions[0]?.terminated, true);
  assert.deepEqual(resultOf(1), [["note", "Stopped. The next run starts Python again."]]);

  waiting.open();
  await runBlock(2);
  assert.equal(sessions.length, 2);
  assert.deepEqual(resultOf(2), [
    ["note", "Ran the block above first."],
    ["output", "after"],
  ]);
});

test("Python errors and HTTP failures report Python-specific status messages", async (t) => {
  let fail = true;
  await openPythonArticle(t, ['raise("bad shape")'], {
    answer: () => (fail ? new Response("", { status: 503 }) : undefined),
  });
  await runBlock(1);
  assert.deepEqual(resultOf(1), [["note", "Python has failed: HTTP 503. The next run starts Python again."]]);

  fail = false;
  await runBlock(1);
  assert.deepEqual(resultOf(1), [["error", "ValueError: bad shape"]]);
});
