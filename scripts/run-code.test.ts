// Running the code of an article in the page. The browser tests do it with R itself. Here something much
// smaller stands in for it, so that a test can stop at any point.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { gzipSync } from "node:zlib";
import type { PackedFolder, RIndex } from "../assets/js/lib/r-files.ts";
import { pack } from "./lib/r-packages.ts";
import { answerFetches, answerImports } from "./test-support/network.ts";
import { click, find, openPage, press, settle, textsOf, type, until } from "./test-support/page.ts";
import { tarEntry, tarOf } from "./test-support/tar.ts";

const SITE = "https://example.com/webr/";
const LIBRARY = "/usr/lib/R/library/";

/** The packages of the site, and what each of them needs. */
const NEEDS: Record<string, string[]> = {
  always: [],
  colour: [],
  model: ["colour"],
  plot: ["colour", "tables"],
  tables: [],
  unused: [],
};

const packed = (name: string) =>
  gzipSync(pack(name, tarOf(tarEntry(`${name}/DESCRIPTION`, `Package: ${name}\n`))));

/** An entry of the index that says a megabyte for a small file, so that a test can read the progress. */
const megabyte = (file: string, length: number) => ({ file, size: 1_000_000, length });

const INDEX: RIndex = {
  r: { folder: "r/1.0", files: ["r/1.0/webr.js", "r/1.0/R.wasm"].map((file) => megabyte(file, file.length)) },
  packages: Object.fromEntries(
    Object.entries(NEEDS).map(([name, needs]) => {
      return [name, { ...megabyte(`packages/${name}.gz`, packed(name).length), needs }];
    }),
  ),
};

/** What the site has at a path below /webr/. A file of R contains its own path. */
function fileAt(path: string): Response {
  if (path === "index.json") return Response.json(INDEX);
  const name = /^packages\/(\w+)\.gz$/.exec(path)?.[1];
  return new Response(name ? packed(name) : path);
}

/** Something that waits until the test lets it go on. */
function gate(): { passed: Promise<void>; open: () => void } {
  let open = (): void => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open };
}

/** What the page has asked of R since it has started it. */
interface Session {
  options: unknown;
  /** The code that has run. */
  ran: string[];
  /** The files of the packages, each with what is in it. */
  library: Record<string, string>;
  /** The images of plots that take up memory. */
  images: Set<object>;
  isClosed: boolean;
}

/** Runs the few functions that the stand-in knows. Every other line does nothing. */
async function runLines(code: string, waited: Promise<void>, session: Session) {
  const output: { type: string; data: string }[] = [];
  const images: object[] = [];
  const plot = (): void => {
    const image: object = { width: 1344, height: 960, close: () => session.images.delete(image) };
    session.images.add(image);
    images.push(image);
  };
  for (const line of code.split("\n")) {
    const [, call, text = ""] = /^(\w+)\("?([^"]*)"?\)$/.exec(line) ?? [];
    if (call === "wait") await waited;
    if (call === "plot") plot();
    if (call === "print") output.push({ type: "stdout", data: text });
    if (call === "message") output.push({ type: "stderr", data: text });
    if (call === "stop") {
      // webR writes each line of an error by itself.
      for (const data of `Error: ${text}`.split("|")) output.push({ type: "stderr", data });
      break;
    }
  }
  return { output, images };
}

interface Setup {
  /** The packages that the page asks for with runCode. */
  packages?: string;
  /** Answers in the place of the site. Undefined leaves the answer to it. */
  answer?: (path: string) => Promise<Response> | Response | undefined;
  /** When R has started, and when wait() ends. */
  started?: Promise<void>;
  waited?: Promise<void>;
  /** How often webR cannot be imported before it can. */
  failures?: number;
}

/** Opens an article with these blocks of code. */
async function openArticle(t: TestContext, codes: string[], setup: Setup = {}) {
  const { packages = "", answer, started = Promise.resolve(), waited = new Promise(() => {}) } = setup;
  let { failures = 0 } = setup;
  const page = openPage(
    t,
    `${codes.map(blockOf).join("")}<script data-webr="/webr/" data-packages="${packages}"></script>`,
    "https://example.com/posts/ice/",
  );
  Object.defineProperty(document, "currentScript", { value: find("script"), configurable: true });

  const sessions: Session[] = [];
  function WebR(options: unknown) {
    const session: Session = { options, ran: [], library: {}, images: new Set(), isClosed: false };
    sessions.push(session);
    const captureR = (code: string) => {
      session.ran.push(code);
      return runLines(code, waited, session);
    };
    return {
      init: () => started,
      close: () => {
        session.isClosed = true;
      },
      FS: {
        mkdir: async () => {},
        mount: async (_type: string, { packages: [folder] }: { packages: [PackedFolder] }, path: string) => {
          for (const { filename, start, end } of folder.metadata.files) {
            session.library[path + filename] = new TextDecoder().decode(folder.blob.subarray(start, end));
          }
        },
      },
      // Its constructor returns a promise, as that of webR does.
      Shelter: function () {
        return Promise.resolve({ captureR, purge: async () => {} });
      },
    };
  }
  const requests = answerFetches(t, ({ href }) => {
    const path = href.replace(SITE, "");
    return answer?.(path) ?? fileAt(path);
  });
  const imports = answerImports(() => {
    if (failures > 0) throw new Error(`Import fails ${failures--} more times`);
    return { WebR, ChannelType: { PostMessage: 3 } };
  });
  await page.run("run-code.ts");
  return { page, requests, imports, sessions };
}

function blockOf(code: string): string {
  const lines = code.split("\n").map((line, index) => {
    const text = line.replaceAll("<", "&lt;");
    return `<span class="line"><span class="ln">${index + 1}</span><span class="cl">${text}\n</span></span>`;
  });
  return `<div class="highlight-wrapper code-block" data-run="r">
    <div class="code-block__header"><span class="code-block__lang">r</span></div>
    <div class="highlight"><pre tabindex="0" class="chroma"><code>${lines.join("")}</code></pre></div></div>`;
}

const blockAt = (number: number): Element =>
  document.querySelectorAll(".code-block")[number - 1] ?? assert.fail(`There is no block ${number}`);

const button = (action: string, number: number) =>
  find<HTMLButtonElement>(`[aria-label="${action} block ${number}"]`);

const buttonsOf = (number: number): string[] => textsOf(".code-block__header button", blockAt(number));

/** What is below a block. Each part has its kind and its text. */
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

const editor = () => find<HTMLTextAreaElement>("textarea");
const message = () => find('[role="status"]').textContent;

test("nothing is loaded before the first press on Run, and then only from the site", async (t) => {
  const { requests, imports, sessions } = await openArticle(t, ['print("a")', 'print("b")']);
  await settle();
  assert.deepEqual(buttonsOf(1), ["Run", "Edit"]);
  assert.deepEqual([requests, imports, sessions], [[], [], []]);

  await runBlock(1);
  assert.deepEqual(resultOf(1), [["output", "a"]]);
  assert.deepEqual(
    requests.map(({ url }) => url),
    ["index.json", "r/1.0/webr.js", "r/1.0/R.wasm"].map((path) => SITE + path),
  );
  assert.deepEqual(imports, [`${SITE}r/1.0/webr.js`]);
  assert.deepEqual(sessions[0]?.options, { baseUrl: `${SITE}r/1.0/`, channelType: 3, interactive: false });

  await runBlock(2);
  assert.equal(requests.length, 3);
  assert.equal(sessions.length, 1);
});

test("the blocks above a block run before it, each of them once", async (t) => {
  const { sessions } = await openArticle(t, ["a <- 1", "b <- a", 'print("c")', 'print("d")']);
  await runBlock(3);
  assert.deepEqual(sessions[0]?.ran, ["a <- 1", "b <- a", 'print("c")']);
  assert.deepEqual(resultOf(3), [
    ["note", "Ran the 2 blocks above first."],
    ["output", "c"],
  ]);
  assert.deepEqual(resultOf(1), []);

  await runBlock(4);
  await runBlock(3);
  assert.deepEqual(sessions[0]?.ran.slice(3), ['print("d")', 'print("c")']);
  assert.deepEqual([resultOf(3), resultOf(4)], [[["output", "c"]], [["output", "d"]]]);
});

test("a changed block runs again before those below it, and so do the ones between them", async (t) => {
  const { sessions } = await openArticle(t, ["a <- 1", "b <- 1", "c <- b", 'print("d")']);
  await runBlock(4);
  click(button("Edit", 2));
  type(editor(), "b <- 2");
  await runBlock(4);
  assert.deepEqual(sessions[0]?.ran.slice(4), ["b <- 2", "c <- b", 'print("d")']);
  assert.deepEqual(resultOf(4)[0], ["note", "Ran the 2 blocks above first."]);

  click(button("Reset", 2));
  await runBlock(2);
  await runBlock(3);
  assert.deepEqual(sessions[0]?.ran.slice(7), ["b <- 1", "c <- b"]);
});

test("the result has the output, the messages and the plots, up to the first error", async (t) => {
  const code = 'print("a")\nprint("b")\nmessage("c")\nprint("d")\nplot()\nplot()\nstop("e|more of it")\nprint("f")';
  await openArticle(t, [code, "a <- 1"]);
  await runBlock(1);
  assert.deepEqual(resultOf(1), [
    ["output", "a\nb"],
    ["message", "c"],
    ["output", "d"],
    ["error", "Error: e\nmore of it"],
    ["plot", "Plot 1 of block 1"],
    ["plot", "Plot 2 of block 1"],
  ]);
  const [plot] = document.querySelectorAll("canvas");
  assert.deepEqual([plot?.width, plot?.height], [1344, 960]);

  await runBlock(2);
  assert.deepEqual(resultOf(2), [["note", "No output."]]);
});

test("a plot takes up memory only until it is drawn, or until nobody will see it", async (t) => {
  const { sessions } = await openArticle(t, ["plot()", "plot()\nplot()"]);
  await runBlock(2);
  assert.equal(document.querySelectorAll("canvas").length, 2);
  assert.equal(sessions[0]?.images.size, 0);
});

test("an error in a block above does not keep the others from running, and the note tells of it", async (t) => {
  const { sessions } = await openArticle(t, ['stop("a")', 'print("b")', 'print("c")']);
  await runBlock(2);
  assert.deepEqual(resultOf(2), [
    ["note", "Ran the block above first. It ended with an error."],
    ["output", "b"],
  ]);
  click(button("Edit", 1));
  type(editor(), 'stop("still")');
  await runBlock(3);
  assert.equal(sessions[0]?.ran.length, 5);
  assert.deepEqual(resultOf(3)[0], ["note", "Ran the 2 blocks above first. 1 of them ended with an error."]);
});

test("Stop ends R, and the next run starts it again", async (t) => {
  const { sessions } = await openArticle(t, ['print("a")', "wait()", 'print("c")']);
  click(button("Run", 2));
  click(button("Run", 3));
  await until(() => sessions[0]?.ran.length === 2);
  assert.deepEqual(buttonsOf(2), ["Stop", "Edit"]);
  assert.equal(button("Edit", 2).disabled, true);

  click(button("Stop", 2));
  await isDone();
  assert.equal(sessions[0]?.isClosed, true);
  assert.equal(button("Edit", 2).disabled, false);
  assert.deepEqual(resultOf(2), [["note", "Stopped. The next run starts R again."]]);
  assert.deepEqual(resultOf(3), [], "a block that waited does not start R by itself");

  await runBlock(1);
  assert.deepEqual(sessions[1]?.ran, ['print("a")']);
  assert.deepEqual(resultOf(1), [["output", "a"]]);
});

test("a reader can also stop what has not come yet", async (t) => {
  let isSlow = true;
  const { sessions } = await openArticle(t, ['print("a")'], {
    answer: (path) => (isSlow && path === "r/1.0/R.wasm" ? new Promise(() => {}) : undefined),
  });
  click(button("Run", 1));
  await settle();
  click(button("Stop", 1));
  await isDone();
  assert.deepEqual(resultOf(1), [["note", "Stopped. The next run starts R again."]]);
  isSlow = false;
  await runBlock(1);
  assert.deepEqual(resultOf(1), [["output", "a"]]);
  assert.equal(sessions.length, 1);
});

test("other blocks wait for the one that runs, and Stop takes one out", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const waiting = gate();
  const { sessions } = await openArticle(t, ["wait()", 'print("b")', 'print("c")'], { waited: waiting.passed });
  for (const number of [1, 2, 3]) click(button("Run", number));
  await until(() => sessions[0]?.ran.length === 1);
  t.mock.timers.tick(200);
  assert.deepEqual(resultOf(1), [["progress", "Running"]]);
  assert.deepEqual(resultOf(2), [["progress", "Waiting for the block that runs now"]]);

  click(button("Stop", 2));
  assert.deepEqual(buttonsOf(2), ["Run", "Edit"]);
  assert.deepEqual(resultOf(2), []);
  waiting.open();
  await isDone();
  assert.equal(sessions[0]?.isClosed, false);
  assert.deepEqual(sessions[0]?.ran, ["wait()", 'print("b")', 'print("c")']);
  assert.deepEqual([resultOf(1), resultOf(2)], [[["note", "No output."]], []]);
  assert.deepEqual(resultOf(3).at(-1), ["output", "c"]);
});

test("the second half of a double click stops nothing", async (t) => {
  await openArticle(t, ['print("a")']);
  click(button("Run", 1), { detail: 1 });
  click(button("Stop", 1), { detail: 2 });
  await isDone();
  assert.deepEqual(resultOf(1), [["output", "a"]]);
});

test("a reader can change the code, run it with a key, and have the old code back", async (t) => {
  await openArticle(t, ['print("a")\nprint("b")']);
  const listing = find(".highlight");
  const before = listing.innerHTML;
  click(button("Edit", 1));
  assert.equal(editor().value, 'print("a")\nprint("b")');
  assert.equal(editor().getAttribute("rows"), "3");
  assert.equal(editor().getAttribute("aria-label"), "Code of block 1");
  assert.equal(document.activeElement, editor());
  assert.equal(listing.hidden, true);
  assert.deepEqual(buttonsOf(1), ["Run", "Reset"]);

  type(editor(), 'print("c")');
  assert.equal(editor().getAttribute("rows"), "2");
  assert.equal(press(editor(), "Enter").defaultPrevented, false);
  assert.deepEqual(buttonsOf(1), ["Run", "Reset"]);
  for (const init of [{ ctrlKey: true }, { metaKey: true }]) {
    assert.equal(press(editor(), "Enter", init).defaultPrevented, true);
    assert.deepEqual(buttonsOf(1), ["Stop", "Reset"]);
    press(editor(), "Enter", init); // Keeps running.
    await isDone();
    assert.deepEqual(resultOf(1), [["output", "c"]]);
  }

  click(button("Reset", 1));
  assert.equal(document.querySelector("textarea"), null);
  assert.equal(listing.hidden, false);
  assert.equal(listing.innerHTML, before);
  assert.deepEqual(buttonsOf(1), ["Run", "Edit"]);
  assert.deepEqual(resultOf(1), []);
});

test("Copy stands after the other buttons, and copies the code as the reader has changed it", async (t) => {
  const { page } = await openArticle(t, ['print("a")']);
  await page.run("copyClipboard.ts");
  assert.deepEqual(buttonsOf(1), ["Run", "Edit", "Copy"]);
  click(button("Edit", 1));
  type(editor(), 'print("b")');
  click(find(".copy-code-button"));
  await settle();
  assert.equal(await navigator.clipboard.readText(), 'print("b")');
});

test("R gets the packages that the code names, and what those need", async (t) => {
  const codes = [
    "library(plot)\n# library(unused)\nlibrary(unknown)",
    'needed <- c("model", "stats")\ntables::print("t")',
    "require('unused')",
  ];
  const { sessions, requests } = await openArticle(t, codes, { packages: "always" });
  const names = () =>
    Object.keys(sessions[0]?.library ?? {}).map((path) => path.slice(LIBRARY.length).split("/")[0]);

  await runBlock(1);
  assert.deepEqual(names(), ["always", "plot", "colour", "tables"]);
  assert.equal(sessions[0]?.library[`${LIBRARY}plot/DESCRIPTION`], "Package: plot\n");
  const loaded = requests.length;
  await runBlock(2);
  assert.deepEqual(names().slice(4), ["model"]);
  assert.deepEqual(requests.slice(loaded).map(({ url }) => url), [`${SITE}packages/model.gz`]);
  await runBlock(3);
  assert.deepEqual(names().slice(5), ["unused"]);
});

test("a run that takes longer says what it does, and how much of it is done", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const [index, wasm, started, waited] = [gate(), gate(), gate(), gate()];
  const slow: Record<string, Promise<void>> = { "index.json": index.passed, "r/1.0/R.wasm": wasm.passed };
  await openArticle(t, ["wait()", "library(tables)", 'print("c")'], {
    answer: (path) => slow[path]?.then(() => fileAt(path)),
    started: started.passed,
    waited: waited.passed,
  });
  /** The share is -1 when the bar cannot say how much is done. */
  const says = async (text: string, share: string): Promise<void> => {
    await until(() => textsOf(".code-result__progress").join() === text);
    assert.equal(find<HTMLProgressElement>("progress").position.toFixed(2), share);
  };
  click(button("Run", 3));
  t.mock.timers.tick(199);
  assert.deepEqual(resultOf(3), [], "most runs are done by now");
  t.mock.timers.tick(1);
  await says("Loading R", "-1.00");
  index.open();
  await says("Loading R and 1 package: 2.0 of 3.0 MB", "0.67");
  wasm.open();
  await says("Starting R", "-1.00");
  started.open();
  await says("Running the blocks above: 1 of 2", "0.00");
  waited.open();
  await isDone();
  assert.deepEqual(resultOf(3), [
    ["note", "Ran the 2 blocks above first."],
    ["output", "c"],
  ]);
});

test("a failure is told, and the next run tries it again", async (t) => {
  let status = 500;
  const { imports, sessions } = await openArticle(t, ['print("a")'], {
    answer: () => (status === 200 ? undefined : new Response("", { status })),
    failures: 1,
  });
  await runBlock(1);
  assert.deepEqual(resultOf(1), [["note", "R has failed: HTTP 500. The next run starts R again."]]);
  status = 200;
  await runBlock(1);
  assert.match(String(resultOf(1)), /^note,R has failed: .+\. The next run starts R again\.$/);
  await runBlock(1);
  assert.deepEqual(resultOf(1), [["output", "a"]]);
  // Browsers remember an import that has failed, so the second one has another address.
  assert.deepEqual(imports, [`${SITE}r/1.0/webr.js`, `${SITE}r/1.0/webr.js?r=1`]);
  assert.equal(sessions.length, 1);
});

test("R that never answers is given up after two minutes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { sessions } = await openArticle(t, ['print("a")'], { started: new Promise(() => {}) });
  click(button("Run", 1));
  await until(() => sessions.length === 1);
  t.mock.timers.tick(120_000);
  await isDone();
  assert.deepEqual(resultOf(1), [["note", "R has failed: no answer in 120 seconds. The next run starts R again."]]);
  assert.equal(sessions[0]?.isClosed, true);
});

test("a screen reader hears when a block starts, and how it ends", async (t) => {
  const { sessions } = await openArticle(t, ['print("a")', 'stop("b")', "wait()"]);
  assert.equal(message(), "");
  const ends = async (number: number, text: string): Promise<void> => {
    await runBlock(number);
    await settle();
    assert.equal(message(), text);
  };
  await ends(1, "Finished block 1.");
  await ends(2, "An error ended block 2.");
  click(button("Run", 3));
  await until(() => sessions[0]?.ran.length === 3);
  await settle();
  assert.equal(message(), "Running block 3");
  click(button("Stop", 3));
  await isDone();
  await settle();
  assert.equal(message(), "Stopped. The next run starts R again.");
});

test("a browser that cannot unpack the packages gets no buttons", async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "DecompressionStream");
  assert.ok(descriptor);
  Reflect.deleteProperty(globalThis, "DecompressionStream");
  t.after(() => Object.defineProperty(globalThis, "DecompressionStream", descriptor));
  await openArticle(t, ['print("a")']);
  assert.deepEqual(buttonsOf(1), []);
});
