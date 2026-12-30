// What code has put out, in a part of its own below the code.

import { sanitizeHtmlOutput, sanitizeSvg } from "./code-output.ts";
import { append } from "./dom.ts";
import { t } from "./i18n.ts";
import type { Piece, Report } from "./run-engine.ts";

/** Most code is done sooner, in milliseconds. A progress bar for it would only make the page jump. */
const LONG = 200;

let svgSequence = 0;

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
      let plotNumber = 0;
      let tableNumber = 0;
      for (const piece of pieces) {
        if (piece.kind === "plot") {
          plotNumber += 1;
          addPlot(content, piece.image, plotNumber, name, piece.title);
        } else if (piece.kind === "svg") {
          if (addSvg(content, piece.svg, plotNumber + 1, name, piece.title)) plotNumber += 1;
        } else if (piece.kind === "html") {
          if (addHtml(content, piece.html, tableNumber + 1, name, piece.title)) tableNumber += 1;
        } else {
          addText(content, piece.kind, piece.text);
        }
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

function plotLabelOf(number: number, name: string, title?: string): string {
  const cleanTitle = title?.trim();
  if (cleanTitle) {
    return t("codeBlockPlotTitledLabel", "Plot {number} of {name}: {title}", { number, name, title: cleanTitle });
  }
  return t("codeBlockPlotLabel", "Plot {number} of {name}", { number, name });
}

function tableLabelOf(number: number, name: string, title?: string): string {
  const cleanTitle = title?.trim();
  if (cleanTitle) {
    return t("codeBlockTableTitledLabel", "Table {number} of {name}: {title}", { number, name, title: cleanTitle });
  }
  return t("codeBlockTableLabel", "Table {number} of {name}", { number, name });
}

function addPlot(content: HTMLElement, image: ImageBitmap, number: number, name: string, title?: string): void {
  const plot = append(content, "canvas", "code-result__plot");
  plot.width = image.width;
  plot.height = image.height;
  plot.setAttribute("role", "img");
  plot.setAttribute("aria-label", plotLabelOf(number, name, title));
  plot.getContext("2d")?.drawImage(image, 0, 0);
  image.close();
}

function addSvg(content: HTMLElement, rawSvg: string, number: number, name: string, title?: string): boolean {
  svgSequence += 1;
  const svg = sanitizeSvg(rawSvg, `hf-plot-${svgSequence}`);
  if (!svg) return false;
  const label = plotLabelOf(number, name, title);
  const figure = append(content, "figure", "code-result__figure");
  figure.setAttribute("aria-label", label);
  svg.classList.add("code-result__plot", "code-result__plot--svg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  figure.append(svg);
  const cleanTitle = title?.trim();
  if (cleanTitle) append(figure, "figcaption", "code-result__caption", cleanTitle);
  return true;
}

function addHtml(content: HTMLElement, rawHtml: string, number: number, name: string, title?: string): boolean {
  const fragment = sanitizeHtmlOutput(rawHtml);
  if (!fragment) return false;
  const label = tableLabelOf(number, name, title);
  const figure = append(content, "figure", "code-result__table");
  figure.setAttribute("aria-label", label);
  const scroller = append(figure, "div", "code-result__table-scroll");
  scroller.tabIndex = 0;
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", label);
  scroller.append(fragment);
  const cleanTitle = title?.trim();
  if (cleanTitle) append(figure, "figcaption", "code-result__caption", cleanTitle);
  return true;
}
