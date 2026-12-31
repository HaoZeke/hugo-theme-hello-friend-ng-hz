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
    python: "3.12.7",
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
      version: "2.2.3",
      imports: ["numpy"],
      needs: [],
    },
    scipy: {
      file: "packages/22222222/scipy-1.14.1-cp312-cp312-pyodide.whl",
      size: 1_000_000,
      length: 5,
      version: "1.14.1",
      imports: ["scipy"],
      needs: ["numpy"],
    },
    "scikit-learn": {
      file: "packages/33333333/scikit_learn-1.6.0-cp312-cp312-pyodide.whl",
      size: 1_000_000,
      length: 5,
      version: "1.6.0",
      imports: ["sklearn"],
      needs: ["scipy"],
    },
    helper: {
      file: "packages/44444444/helper-1.0.0-py3-none-any.whl",
      size: 1_000_000,
      length: 6,
      version: "1.0.0",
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
  plotFormat?: string;
  exportBar?: boolean;
  started?: Promise<void>;
  waited?: Promise<void>;
  answer?: (path: string) => Promise<Response> | Response | undefined;
}

async function openPythonArticle(t: TestContext, codes: string[], setup: Setup = {}) {
  const {
    packages = "",
    plotFormat = "",
    exportBar = false,
    started = Promise.resolve(),
    waited = new Promise(() => {}),
    answer,
  } = setup;
  const barMarkup = exportBar
    ? `<aside class="run-code-exports" data-run-export-bar data-export-slug="py-demo" data-export-title="Python Demo" data-export-url="https://example.com/posts/py/">
        <button type="button" data-run-export="py">Download .py (PEP 723)</button>
        <button type="button" data-run-export="ipynb-python">Download .ipynb</button>
      </aside>`
    : "";
  const formatAttr = plotFormat ? ` data-py-plot-format="${plotFormat}"` : "";
  const page = openPage(
    t,
    `<article><div class="post-content"><h2>Simulation</h2>${barMarkup}${codes.map(blockOf).join("")}</div></article>
     <script data-pyodide="/pyodide/" data-py-packages="${packages}"${formatAttr}></script>`,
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
        const plotTitles: string[] = [];
        const rich: { kind: "svg" | "html"; svg?: string; html?: string; title?: string }[] = [];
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
            plotTitles.push(text);
          }
          if (call === "svgplot") {
            rich.push({
              kind: "svg",
              svg: '<svg viewBox="0 0 120 80"><path d="M 0 40 L 120 10" style="stroke: #1f77b4"/></svg>',
              title: text,
            });
          }
          if (call === "table") {
            rich.push({
              kind: "html",
              html: "<table><thead><tr><th></th><th>val</th></tr></thead><tbody><tr><th>0</th><td>3.14</td></tr></tbody></table>",
              title: text,
            });
          }
        }
        if (this.session.terminated) return;
        this.dispatchEvent(
          new MessageEvent("message", { data: { id: data.id, kind: "result", output, plots, plotTitles, rich } }),
        );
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

test("Python worker SVG figures and HTML tables render sanitized outputs with sequential labels", async (t) => {
  await openPythonArticle(t, ['svgplot("Potential")\ntable("Energies")']);
  await runBlock(1);
  assert.deepEqual(resultOf(1), [
    ["figure", "Plot 1 of block 1: Potential"],
    ["table", "Table 1 of block 1: Energies"],
  ]);
  assert.ok(document.querySelector(".code-result__figure svg.code-result__plot--svg"));
  assert.equal(document.querySelector(".code-result__table td")?.textContent, "");
  assert.equal(document.querySelector(".code-result__table thead th")?.getAttribute("scope"), "col");
});

test("export bar downloads pinned PEP 723 .py and .ipynb reflecting live edits without unsolicited fetches", async (t) => {
  const { requests } = await openPythonArticle(t, ["import numpy as np\nprint(1)"], {
    packages: "helper",
    exportBar: true,
  });
  await settle();
  assert.deepEqual(requests, []);

  const blobs = new Map<string, Blob>();
  const downloads: Array<{ filename: string; text: string }> = [];
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  Object.assign(URL, {
    createObjectURL: (blob: Blob): string => {
      const href = `blob:exp-${blobs.size}`;
      blobs.set(href, blob);
      return href;
    },
    revokeObjectURL: (): void => {},
  });
  t.after(() => Object.assign(URL, { createObjectURL: origCreate, revokeObjectURL: origRevoke }));
  Object.assign(window.HTMLAnchorElement.prototype, {
    click(this: HTMLAnchorElement): void {
      const blob = blobs.get(this.href);
      if (blob) void blob.text().then((text) => downloads.push({ filename: this.download, text }));
    },
  });

  // Edit block 1 before exporting so exports prove they reflect live changes.
  click(button("Edit", 1));
  const field = find<HTMLTextAreaElement>("textarea");
  field.value = "import numpy as np\nprint(99)";
  field.dispatchEvent(new Event("input", { bubbles: true }));

  click(find('[data-run-export="py"]'));
  await until(() => downloads.length === 1);
  assert.equal(downloads[0]?.filename, "py-demo.py");
  assert.match(downloads[0]?.text ?? "", /# requires-python = ">=3\.12"/);
  assert.match(downloads[0]?.text ?? "", /"helper==1\.0\.0"/);
  assert.match(downloads[0]?.text ?? "", /"numpy==2\.2\.3"/);
  assert.match(downloads[0]?.text ?? "", /# ## Simulation/);
  assert.match(downloads[0]?.text ?? "", /print\(99\)/);
  assert.equal(requests.length, 1);

  click(find('[data-run-export="ipynb-python"]'));
  await until(() => downloads.length === 2);
  assert.equal(downloads[1]?.filename, "py-demo.ipynb");
  assert.equal(requests.length, 1, "index.json is cached across exports");
  const notebook = JSON.parse(downloads[1]?.text ?? "{}") as { nbformat: number; nbformat_minor: number; cells: { source: string[] }[] };
  assert.equal(notebook.nbformat, 4);
  assert.equal(notebook.nbformat_minor, 5);
  assert.match(notebook.cells.map((c) => c.source.join("")).join("\n"), /print\(99\)/);
});
