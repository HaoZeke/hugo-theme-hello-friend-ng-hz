// Runs the code of an article in the page. The reader can also change it first. Nothing is loaded before
// the first press on Run. The blocks of a page share their data, so those above a block run before it,
// unless they have run already.

import { type CodeResult, codeResult } from "./lib/code-result.ts";
import { append } from "./lib/dom.ts";
import { t, tn } from "./lib/i18n.ts";
import { codeIn, textOf } from "./lib/listing.ts";
import { rEngine } from "./lib/r-engine.ts";
import { type Engine, type Piece, StoppedError } from "./lib/run-engine.ts";
import { addStatus, announce } from "./lib/status.ts";
import { requireSameOriginUrl } from "./lib/urls.ts";

interface Block {
  /** What labels and messages call it, such as "block 3". */
  name: string;
  code: Element;
  runButton: HTMLButtonElement;
  editButton: HTMLButtonElement;
  result: CodeResult;
}

const settings: DOMStringMap = document.currentScript?.dataset ?? {};
const startEngine = rEngine(requireSameOriginUrl(settings.webr), settings.packages?.split(" ") ?? []);
const status = addStatus(document.body);
const blocks: Block[] = [];
/** The blocks that the reader has asked for. The first one is at work, and the others wait. */
const queue: Block[] = [];
/** The code of the blocks that have run, from the first one on. Each has found what those before it have left. */
const ran: string[] = [];
let engine: Engine | undefined;

// Every browser since 2023 has the first. The reader can have turned off the second.
if ("DecompressionStream" in globalThis && "WebAssembly" in globalThis) {
  document.querySelectorAll<HTMLElement>('.code-block[data-run="r"]').forEach(mount);
}

function mount(wrapper: HTMLElement): void {
  const header = wrapper.querySelector(".code-block__header");
  const code = codeIn(wrapper);
  if (!header || !code) return;
  const name = t("codeBlockName", "block {number}", { number: blocks.length + 1 });
  const addButton = (action: string): HTMLButtonElement => {
    const button = append(header, "button", "code-block__button");
    button.type = "button";
    label(button, action, name);
    return button;
  };
  const [runButton, editButton] = [addButton(t("runCodeAction", "Run")), addButton(t("editCodeAction", "Edit"))];
  const block: Block = { name, code, runButton, editButton, result: codeResult(wrapper, name) };
  blocks.push(block);
  runButton.addEventListener("click", ({ detail }) => {
    if (detail > 1) return; // The second half of a double click would stop what the first has started.
    if (queue.includes(block)) stop(block);
    else ask(block);
  });
  mountEditor(block, wrapper);
}

/** The text says what the button does. Its name also says for which block, because a page has many of them. */
function label(button: HTMLButtonElement, action: string, name: string): void {
  button.textContent = action;
  button.setAttribute("aria-label", t("codeBlockButtonLabel", "{action} {name}", { action, name }));
}

/** Lets the reader change the code. The listing always has the code as it is now, also while it is hidden. */
function mountEditor(block: Block, wrapper: HTMLElement): void {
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
    if (!queue.includes(block)) ask(block);
  };
  editButton.addEventListener("click", () => (editor ? reset() : edit()));
}

/** Lines do not wrap, so the text always fits. The free line at the end can have a scroll bar in it. */
function fit(field: HTMLTextAreaElement): void {
  field.rows = field.value.split("\n").length + 1;
}

function ask(block: Block): void {
  queue.push(block);
  label(block.runButton, t("stopCodeAction", "Stop"), block.name);
  block.editButton.disabled = true;
  if (queue.length === 1) void workThroughQueue();
  else block.result.report(t("codeBlockWaiting", "Waiting for the block that runs now"));
}

function stop(block: Block): void {
  if (block !== queue[0]) {
    queue.splice(queue.indexOf(block), 1);
    finish(block);
    return;
  }
  // The others would start with everything above them, and so with this one.
  queue.splice(1).forEach(finish);
  engine?.stop();
}

async function workThroughQueue(): Promise<void> {
  for (let block = queue[0]; block; block = queue[0]) {
    await runWithThoseAbove(block);
    queue.shift();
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

async function runWithThoseAbove(block: Block): Promise<void> {
  const { name, result } = block;
  const code = codeOf(block);
  const before = blocks.slice(0, blocks.indexOf(block)).map(codeOf);
  let done = 0;
  while (done < before.length && before[done] === ran[done]) done += 1;
  const above = before.slice(done);
  let failed = 0;
  announce(status, t("codeBlockRunningName", "Running {name}", { name }));
  try {
    engine ??= startEngine();
    await engine.prepare([...above, code].join("\n"), result.report);
    for (const [index, other] of above.entries()) {
      result.report(
        t("codeBlockRunningAbove", "Running the blocks above: {current} of {total}", {
          current: index + 1,
          total: above.length,
        }),
        index / above.length,
      );
      const pieces = await run(engine, done + index, other);
      if (hasFailed(pieces)) failed += 1;
      pieces.forEach(discard);
    }
    result.report(t("codeBlockRunning", "Running"));
    const pieces = await run(engine, before.length, code);
    const note = noteOn(above.length, failed, !pieces.length);
    result.show(note, pieces);
    const doneMessage = hasFailed(pieces)
      ? t("codeBlockFailedName", "An error ended {name}.", { name })
      : t("codeBlockFinishedName", "Finished {name}.", { name });
    announce(status, note ? `${doneMessage} ${note}` : doneMessage);
  } catch (error) {
    engine?.stop();
    engine = undefined;
    ran.length = 0;
    const why =
      error instanceof StoppedError
        ? t("codeBlockStopped", "Stopped.")
        : t("codeBlockRFailed", "R has failed: {message}.", { message: messageOf(error) });
    const note = t("codeBlockNextRunRestartsR", "{reason} The next run starts R again.", { reason: why });
    result.show(note);
    announce(status, note);
  }
}

/** Runs the code of the block at this place. Those below it have worked with what its old code had left. */
async function run(engine: Engine, place: number, code: string): Promise<Piece[]> {
  const pieces = await engine.run(code);
  if (code !== ran[place]) ran.splice(place, ran.length, code);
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
