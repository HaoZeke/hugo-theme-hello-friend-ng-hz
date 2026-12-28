// What code has put out, in a part of its own below the code.

import { append } from "./dom.ts";
import { t } from "./i18n.ts";
import type { Piece, Report } from "./run-engine.ts";

/** Most code is done sooner, in milliseconds. A progress bar for it would only make the page jump. */
const LONG = 200;

export interface CodeResult {
  /** Shows what happens now, if that takes long. */
  report: Report;
  /** Shows what has come out, in the place of what was there. */
  show(note: string, pieces?: readonly Piece[]): void;
  /** Nothing happens any more. What has come out stays. */
  settle(): void;
  clear(): void;
}

/** The part for the result of a block. It is on the page as long as there is something in it. */
export function codeResult(wrapper: HTMLElement, name: string): CodeResult {
  const box = document.createElement("div");
  box.className = "code-result";
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", t("codeBlockResultLabel", "Result of {name}", { name }));
  const progress = document.createElement("label");
  progress.className = "code-result__progress";
  const state = append(progress, "span");
  const bar = append(progress, "progress");
  const content = append(box, "div", "code-result__content");
  let timer: ReturnType<typeof setTimeout> | undefined;

  const attach = (): void => {
    if (!box.isConnected) wrapper.append(box);
  };
  const settle = (): void => {
    clearTimeout(timer);
    timer = undefined;
    progress.remove();
    if (!content.hasChildNodes()) box.remove();
  };
  return {
    report(text, share) {
      state.textContent = text;
      if (share === undefined) bar.removeAttribute("value");
      else bar.value = share;
      timer ??= setTimeout(() => {
        box.prepend(progress);
        attach();
      }, LONG);
    },
    show(note, pieces = []) {
      content.replaceChildren();
      if (note) append(content, "div", "code-result__note", note);
      for (const piece of pieces) {
        if (piece.kind === "plot") addPlot(content, piece.image, name);
        else addText(content, piece.kind, piece.text);
      }
      attach();
    },
    settle,
    clear() {
      content.replaceChildren();
      settle();
    },
  };
}

function addText(content: HTMLElement, kind: string, text: string): void {
  const lines = append(content, "pre", `code-result__text code-result__text--${kind}`, text);
  lines.tabIndex = 0; // The keyboard can only scroll what has the focus.
}

function addPlot(content: HTMLElement, image: ImageBitmap, name: string): void {
  const plot = append(content, "canvas", "code-result__plot");
  plot.width = image.width;
  plot.height = image.height;
  plot.setAttribute("role", "img");
  plot.setAttribute(
    "aria-label",
    t("codeBlockPlotLabel", "Plot {number} of {name}", { number: content.querySelectorAll("canvas").length, name }),
  );
  plot.getContext("2d")?.drawImage(image, 0, 0);
  image.close();
}
