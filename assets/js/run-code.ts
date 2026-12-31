// Runs the code of an article in the page (R via webR, Python via Pyodide). The reader can also
// change it first. Nothing is loaded before the first press on Run. Blocks of the same language
// share their session state, so earlier blocks of that language run before a later one unless they
// have already run unchanged.

import {
  type ExportBlock,
  buildNotebook,
  buildPep723Script,
  buildRScript,
  exportSlugOf,
} from "./lib/code-export.ts";
import { type CodeResult, codeResult } from "./lib/code-result.ts";
import { append } from "./lib/dom.ts";
import { download } from "./lib/download.ts";
import { t, tn } from "./lib/i18n.ts";
import { codeIn, textOf } from "./lib/listing.ts";
import { once } from "./lib/once.ts";
import { type PyPlotFormat, fetchPyIndex, pyEngine } from "./lib/py-engine.ts";
import type { PyIndex } from "./lib/py-files.ts";
import { rEngine } from "./lib/r-engine.ts";
import { type Engine, type Piece, type StartEngine, StoppedError } from "./lib/run-engine.ts";
import { addStatus, announce } from "./lib/status.ts";
import { requireSameOriginUrl } from "./lib/urls.ts";

type Language = "r" | "python";

interface Block {
  /** What labels and messages call it, such as "block 3". */
  name: string;
  code: Element;
  runButton: HTMLButtonElement;
  editButton: HTMLButtonElement;
  result: CodeResult;
}

interface Runtime {
  kind: Language;
  startEngine: StartEngine;
  blocks: Block[];
  /** The blocks that the reader has asked for. The first one is at work, and the others wait. */
  queue: Block[];
  /** The code of the blocks that have run, from the first one on. Each has found what those before it have left. */
  ran: string[];
  engine: Engine | undefined;
}

const settings: DOMStringMap = document.currentScript?.dataset ?? {};
const status = addStatus(document.body);
status.dataset.runCodeStatus = "";
let totalBlocks = 0;

const splitPackages = (value: string | undefined): string[] =>
  value && value.trim() ? value.trim().split(/\s+/) : [];

const rAlways = splitPackages(settings.packages);
const pyAlways = splitPackages(settings.pyPackages);
const pyFolder = settings.pyodide ? requireSameOriginUrl(settings.pyodide) : undefined;
const loadPyIndex = pyFolder ? once(() => fetchPyIndex(pyFolder)) : undefined;

const plotFormatOf = (raw: string | undefined): PyPlotFormat =>
  raw === "svg" || raw === "png" || raw === "auto" ? raw : "auto";

function createRuntime(kind: Language, startEngine: StartEngine): Runtime {
  return { kind, startEngine, blocks: [], queue: [], ran: [], engine: undefined };
}

// Every browser since 2023 has DecompressionStream and Worker. The reader can have turned off WebAssembly.
if ("WebAssembly" in globalThis) {
  if (settings.webr && "DecompressionStream" in globalThis) {
    const runtime = createRuntime("r", rEngine(requireSameOriginUrl(settings.webr), rAlways));
    document.querySelectorAll<HTMLElement>('.code-block[data-run="r"]').forEach((wrapper) => mount(wrapper, runtime));
  }
  if (pyFolder && "Worker" in globalThis) {
    const runtime = createRuntime(
      "python",
      pyEngine(pyFolder, pyAlways, {
        plotFormat: plotFormatOf(settings.pyPlotFormat),
        ...(loadPyIndex ? { loadIndex: loadPyIndex } : {}),
      }),
    );
    document
      .querySelectorAll<HTMLElement>('.code-block[data-run="python"]')
      .forEach((wrapper) => mount(wrapper, runtime));
  }
}

const exportBar = document.querySelector<HTMLElement>("[data-run-export-bar]");
if (exportBar) mountExports(exportBar);

function mount(wrapper: HTMLElement, runtime: Runtime): void {
  const header = wrapper.querySelector(".code-block__header");
  const code = codeIn(wrapper);
  if (!header || !code) return;
  totalBlocks += 1;
  const name = t("codeBlockName", "block {number}", { number: totalBlocks });
  const addButton = (action: string): HTMLButtonElement => {
    const button = append(header, "button", "code-block__button");
    button.type = "button";
    label(button, action, name);
    return button;
  };
  const [runButton, editButton] = [addButton(t("runCodeAction", "Run")), addButton(t("editCodeAction", "Edit"))];
  const block: Block = { name, code, runButton, editButton, result: codeResult(wrapper, name) };
  runtime.blocks.push(block);
  runButton.addEventListener("click", ({ detail }) => {
    if (detail > 1) return; // The second half of a double click would stop what the first has started.
    if (runtime.queue.includes(block)) stop(runtime, block);
    else ask(runtime, block);
  });
  mountEditor(runtime, block, wrapper);
}

/** Binds static reproducible export controls (.py PEP 723, .R, and .ipynb) with zero layout shift. */
function mountExports(bar: HTMLElement): void {
  const buttons = bar.querySelectorAll<HTMLButtonElement>("[data-run-export]");
  for (const button of buttons) {
    button.addEventListener("click", () => {
      void handleExport(bar, button.dataset.runExport ?? "");
    });
  }
}

async function handleExport(bar: HTMLElement, format: string): Promise<void> {
  const title =
    bar.dataset.exportTitle?.trim() ||
    document.querySelector("h1")?.textContent?.trim() ||
    document.title.trim() ||
    "Article";
  const url = bar.dataset.exportUrl?.trim() || location.href;
  const slug = bar.dataset.exportSlug?.trim() || exportSlugOf(location.pathname, title);

  if (format === "py" || format === "ipynb-python") {
    const blocks = collectExportBlocks("python");
    if (!blocks.length) return;
    let pyIndex: PyIndex | undefined;
    if (loadPyIndex) {
      try {
        pyIndex = await loadPyIndex();
      } catch {
        pyIndex = undefined;
      }
    }
    const meta = { title, url, slug, alwaysPackages: pyAlways, ...(pyIndex ? { pyIndex } : {}) };
    const filename = format === "py" ? `${slug}.py` : `${slug}.ipynb`;
    const body = format === "py" ? buildPep723Script(blocks, meta) : buildNotebook("python", blocks, meta);
    download(new Blob([body]), filename);
    announce(status, t("codeExportDownloaded", "Downloaded {name}", { name: filename }));
    return;
  }

  if (format === "r" || format === "ipynb-r") {
    const blocks = collectExportBlocks("r");
    if (!blocks.length) return;
    const meta = { title, url, slug, alwaysPackages: rAlways };
    const filename = format === "r" ? `${slug}.R` : `${slug}.ipynb`;
    const body = format === "r" ? buildRScript(blocks, meta) : buildNotebook("r", blocks, meta);
    download(new Blob([body]), filename);
    announce(status, t("codeExportDownloaded", "Downloaded {name}", { name: filename }));
  }
}

function collectExportBlocks(language: Language): ExportBlock[] {
  const blocks: ExportBlock[] = [];
  for (const wrapper of document.querySelectorAll<HTMLElement>(`.code-block[data-run="${language}"]`)) {
    const code = codeIn(wrapper);
    if (!code) continue;
    const title = wrapper.querySelector(".code-block__title")?.textContent?.trim();
    const heading = headingBefore(wrapper);
    blocks.push({
      code: textOf(code).trimEnd(),
      ...(title ? { title } : {}),
      ...(heading ? { heading } : {}),
    });
  }
  return blocks;
}

function headingBefore(wrapper: HTMLElement): string | undefined {
  const scope = wrapper.closest(".post-content, article, main") ?? document.body;
  let nearest: HTMLElement | undefined;
  for (const heading of scope.querySelectorAll<HTMLElement>("h2, h3, h4")) {
    if ((heading.compareDocumentPosition(wrapper) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) {
      nearest = heading;
    }
  }
  if (!nearest) return undefined;
  const clone = nearest.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".heading-anchor, .hanchor, .footnote-ref").forEach((el) => el.remove());
  const text = clone.textContent?.replace(/\s+/g, " ").trim();
  return text || undefined;
}

/** The text says what the button does. Its name also says for which block, because a page has many of them. */
function label(button: HTMLButtonElement, action: string, name: string): void {
  button.textContent = action;
  button.setAttribute("aria-label", t("codeBlockButtonLabel", "{action} {name}", { action, name }));
}

/** Lets the reader change the code. The listing always has the code as it is now, also while it is hidden. */
function mountEditor(runtime: Runtime, block: Block, wrapper: HTMLElement): void {
  const { name, code, editButton, result } = block;
  const listing = code.closest<HTMLElement>(".highlight") ?? wrapper;
  let editor: HTMLTextAreaElement | undefined;
  let original: ChildNode[] = [];

  const edit = (): void => {
    original = [...code.childNodes];
    editor = document.createElement("textarea");
    editor.className = "code-block__editor";
    editor.value = textOf(code).replace(/\n$/, "");
    editor.wrap = "off";
    editor.spellcheck = false;
    editor.autocapitalize = "off";
    editor.setAttribute("autocomplete", "off");
    editor.setAttribute("aria-label", t("codeBlockEditorLabel", "Code of {name}", { name }));
    editor.setAttribute("aria-keyshortcuts", "Control+Enter Meta+Enter");
    fit(editor);
    editor.addEventListener("input", onInput);
    editor.addEventListener("keydown", onKey);
    listing.before(editor);
    listing.hidden = true;
    wrapper.dataset.edited = "";
    label(editButton, t("resetCodeAction", "Reset"), name);
    editor.setSelectionRange(0, 0);
    editor.focus({ preventScroll: true });
  };
  const reset = (): void => {
    editor?.remove();
    editor = undefined;
    code.replaceChildren(...original);
    listing.hidden = false;
    delete wrapper.dataset.edited;
    label(editButton, t("editCodeAction", "Edit"), name);
    result.clear(); // It came from the code of the reader.
  };
  const onInput = ({ currentTarget }: Event): void => {
    const field = currentTarget as HTMLTextAreaElement;
    code.textContent = field.value;
    fit(field);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.isComposing) return;
    event.preventDefault();
    if (!runtime.queue.includes(block)) ask(runtime, block);
  };
  editButton.addEventListener("click", () => (editor ? reset() : edit()));
}

/** Lines do not wrap, so the text always fits. The free line at the end can have a scroll bar in it. */
function fit(field: HTMLTextAreaElement): void {
  field.rows = field.value.split("\n").length + 1;
}

function ask(runtime: Runtime, block: Block): void {
  runtime.queue.push(block);
  label(block.runButton, t("stopCodeAction", "Stop"), block.name);
  block.editButton.disabled = true;
  if (runtime.queue.length === 1) void workThroughQueue(runtime);
  else block.result.report(t("codeBlockWaiting", "Waiting for the block that runs now"));
}

function stop(runtime: Runtime, block: Block): void {
  if (block !== runtime.queue[0]) {
    runtime.queue.splice(runtime.queue.indexOf(block), 1);
    finish(block);
    return;
  }
  // The others would start with everything above them, and so with this one.
  runtime.queue.splice(1).forEach(finish);
  runtime.engine?.stop();
}

async function workThroughQueue(runtime: Runtime): Promise<void> {
  for (let block = runtime.queue[0]; block; block = runtime.queue[0]) {
    await runWithThoseAbove(runtime, block);
    runtime.queue.shift();
    finish(block);
  }
}

/** The block does not run or wait any more. */
function finish({ name, runButton, editButton, result }: Block): void {
  label(runButton, t("runCodeAction", "Run"), name);
  editButton.disabled = false;
  result.settle();
}

/** The code of a block as it is now. An empty line at the end is no change. */
const codeOf = ({ code }: Block): string => textOf(code).trimEnd();

async function runWithThoseAbove(runtime: Runtime, block: Block): Promise<void> {
  const { name, result } = block;
  const code = codeOf(block);
  const before = runtime.blocks.slice(0, runtime.blocks.indexOf(block)).map(codeOf);
  let done = 0;
  while (done < before.length && before[done] === runtime.ran[done]) done += 1;
  const above = before.slice(done);
  let failed = 0;
  announce(status, t("codeBlockRunningName", "Running {name}", { name }));
  try {
    runtime.engine ??= runtime.startEngine();
    await runtime.engine.prepare([...above, code].join("\n"), result.report);
    for (const [index, other] of above.entries()) {
      result.report(
        t("codeBlockRunningAbove", "Running the blocks above: {current} of {total}", {
          current: index + 1,
          total: above.length,
        }),
        index / above.length,
      );
      const pieces = await run(runtime, runtime.engine, done + index, other);
      if (hasFailed(pieces)) failed += 1;
      pieces.forEach(discard);
    }
    result.report(t("codeBlockRunning", "Running"));
    const pieces = await run(runtime, runtime.engine, before.length, code);
    const note = noteOn(above.length, failed, !pieces.length);
    result.show(note, pieces);
    const doneMessage = hasFailed(pieces)
      ? t("codeBlockFailedName", "An error ended {name}.", { name })
      : t("codeBlockFinishedName", "Finished {name}.", { name });
    announce(status, note ? `${doneMessage} ${note}` : doneMessage);
  } catch (error) {
    runtime.engine?.stop();
    runtime.engine = undefined;
    runtime.ran.length = 0;
    const why =
      error instanceof StoppedError
        ? t("codeBlockStopped", "Stopped.")
        : runtime.kind === "python"
          ? t("codeBlockPythonFailed", "Python has failed: {message}.", { message: messageOf(error) })
          : t("codeBlockRFailed", "R has failed: {message}.", { message: messageOf(error) });
    const note =
      runtime.kind === "python"
        ? t("codeBlockNextRunRestartsPython", "{reason} The next run starts Python again.", { reason: why })
        : t("codeBlockNextRunRestartsR", "{reason} The next run starts R again.", { reason: why });
    result.show(note);
    announce(status, note);
  }
}

/** Runs the code of the block at this place. Those below it have worked with what its old code had left. */
async function run(runtime: Runtime, engine: Engine, place: number, code: string): Promise<Piece[]> {
  const pieces = await engine.run(code);
  if (code !== runtime.ran[place]) runtime.ran.splice(place, runtime.ran.length, code);
  return pieces;
}

const hasFailed = (pieces: readonly Piece[]): boolean => pieces.some(({ kind }) => kind === "error");

/** Frees the memory of a plot that is not shown, which is several megabytes. */
function discard(piece: Piece): void {
  if (piece.kind === "plot") piece.image.close();
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Says what else has run. An error in it can be the reason for one in the block itself. */
function noteOn(above: number, failed: number, isEmpty: boolean): string {
  const notes: string[] = [];
  if (above) {
    notes.push(
      tn("codeBlockRanAbove", above, {
        one: "Ran the block above first.",
        other: "Ran the {count} blocks above first.",
      }),
    );
  }
  if (failed) {
    notes.push(
      above === 1
        ? t("codeBlockAboveOneFailed", "It ended with an error.")
        : t("codeBlockAboveSomeFailed", "{failed} of them ended with an error.", { failed }),
    );
  }
  if (isEmpty) notes.push(t("codeBlockNoOutput", "No output."));
  return notes.join(" ");
}
