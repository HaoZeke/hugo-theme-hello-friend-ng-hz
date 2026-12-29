// Clickable line-number permalinks and Shift-click line-range highlights for numbered code blocks.

import { copyFor } from "./clipboard.ts";
import { byId, isPlainClick, scrollBehavior } from "./dom.ts";
import { t } from "./i18n.ts";
import { addStatus } from "./status.ts";

const LINE_RANGE_HASH = /^#(.+)-L(\d+)-L(\d+)$/;
const LINE_SINGLE_HASH = /^#(.+)-L(\d+)$/;

export interface ParsedLineHash {
  blockId: string;
  start: number;
  end: number;
}

interface LineEntry {
  number: number;
  anchor: HTMLElement;
  targets: HTMLElement[];
}

interface MountedBlock {
  id: string;
  block: HTMLElement;
  lines: LineEntry[];
  anchorLine?: number;
}

const mountedBlocks = new WeakSet<Element>();

/** Parses a code line or range fragment such as `#demo-L12` or `#demo-L12-L18`. */
export function parseLineHash(hash: string): ParsedLineHash | undefined {
  let decoded = hash;
  try {
    decoded = decodeURIComponent(hash);
  } catch {
    return undefined;
  }
  const match = LINE_RANGE_HASH.exec(decoded) ?? LINE_SINGLE_HASH.exec(decoded);
  if (!match?.[1] || !match[2]) return undefined;
  const first = Number.parseInt(match[2], 10);
  const second = match[3] ? Number.parseInt(match[3], 10) : first;
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(second) || first < 1 || second < 1) return undefined;
  return {
    blockId: match[1],
    start: Math.min(first, second),
    end: Math.max(first, second),
  };
}

function parseLineNumber(element: Element): number | undefined {
  const match = /^\s*(\d+)\s*$/.exec(element.textContent ?? "");
  if (!match?.[1]) return undefined;
  const value = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

function extractLines(block: HTMLElement): LineEntry[] {
  const table = block.querySelector<HTMLTableElement>(".lntable");
  if (table) {
    const cells = table.querySelectorAll<HTMLElement>(".lntd");
    const gutter = cells[0];
    const codeCell = cells[cells.length - 1];
    if (!gutter || !codeCell || gutter === codeCell) return [];
    const numbers = [...gutter.querySelectorAll<HTMLElement>(".lnt")];
    const codeLines = [...codeCell.querySelectorAll<HTMLElement>(".line")];
    const entries: LineEntry[] = [];
    for (const [index, anchor] of numbers.entries()) {
      const number = parseLineNumber(anchor);
      if (number === undefined) continue;
      const codeLine = codeLines[index];
      entries.push({
        number,
        anchor,
        targets: codeLine ? [anchor, codeLine] : [anchor],
      });
    }
    return entries;
  }

  const anchors = [
    ...block.querySelectorAll<HTMLElement>('pre code .ln, pre code [style*="user-select:none"]'),
  ];
  const entries: LineEntry[] = [];
  for (const anchor of anchors) {
    if (anchor.closest(".lntable")) continue;
    const number = parseLineNumber(anchor);
    if (number === undefined) continue;
    const row = anchor.closest<HTMLElement>('.line, [style*="display:flex"]') ?? anchor.parentElement;
    entries.push({
      number,
      anchor,
      targets: row ? [row] : [anchor],
    });
  }
  return entries;
}

function unfoldIfNeeded(block: HTMLElement): void {
  for (const folded of block.querySelectorAll(".code-below")) {
    folded.shadowRoot?.firstElementChild?.dispatchEvent(new Event("beforematch"));
  }
}

function clearHighlights(registry: readonly MountedBlock[]): void {
  for (const entry of registry) {
    for (const line of entry.lines) {
      for (const target of line.targets) target.classList.remove("line--linked");
    }
  }
}

function highlightRange(
  registry: readonly MountedBlock[],
  entry: MountedBlock,
  start: number,
  end: number,
): LineEntry | undefined {
  clearHighlights(registry);
  let first: LineEntry | undefined;
  let needsUnfold = false;
  for (const line of entry.lines) {
    if (line.number < start || line.number > end) continue;
    first ??= line;
    if (line.anchor.closest(".code-below")) needsUnfold = true;
    for (const target of line.targets) target.classList.add("line--linked");
  }
  if (needsUnfold) unfoldIfNeeded(entry.block);
  return first;
}

/**
 * Adds clickable line-number permalinks and Shift-click line-range selection to numbered code blocks.
 * Restores highlighted ranges from `#<id>-L<n>` / `#<id>-L<start>-L<end>` on load and `hashchange`.
 */
export function mountCodeLines(root: ParentNode, box: ParentNode, signal?: AbortSignal): void {
  const registry: MountedBlock[] = [];
  let status: HTMLElement | undefined;
  const getStatus = (): HTMLElement => (status ??= addStatus(box));
  let counter = 0;

  const ensureId = (wrapper: HTMLElement | null, block: HTMLElement): string => {
    const existing = wrapper?.id || block.id;
    if (existing) return existing;
    counter += 1;
    while (byId(`code-${counter}`)) counter += 1;
    const assigned = `code-${counter}`;
    (wrapper ?? block).id = assigned;
    return assigned;
  };

  for (const block of root.querySelectorAll<HTMLElement>(".highlight")) {
    if (mountedBlocks.has(block)) continue;
    const wrapper = block.parentElement?.classList.contains("code-block") ? block.parentElement : null;
    if (wrapper?.classList.contains("code-block--oneline")) continue;

    const lines = extractLines(block);
    if (lines.length < 2) continue;
    mountedBlocks.add(block);

    const id = ensureId(wrapper, block);
    const entry: MountedBlock = { id, block, lines };
    registry.push(entry);

    const selectLine = (line: LineEntry, extendRange: boolean): void => {
      const start = extendRange && entry.anchorLine !== undefined ? Math.min(entry.anchorLine, line.number) : line.number;
      const end = extendRange && entry.anchorLine !== undefined ? Math.max(entry.anchorLine, line.number) : line.number;
      if (!extendRange || entry.anchorLine === undefined) entry.anchorLine = line.number;

      highlightRange(registry, entry, start, end);
      const fragment = start === end ? `#${id}-L${start}` : `#${id}-L${start}-L${end}`;
      try {
        history.replaceState(null, "", fragment);
      } catch {
        // Ignore security errors on opaque origins.
      }
      const url = new URL(fragment, location.href).href;
      const message =
        start === end
          ? t("codeLineLinkCopied", "Link to line {line} copied", { line: start })
          : t("codeLineRangeCopied", "Link to lines {start}-{end} copied", { start, end });
      void copyFor(line.anchor, {
        text: url,
        status: getStatus(),
        label: null,
        copied: message,
        refused: () => ({ message: t("couldNotCopyLink", "Could not copy link") }),
      });
    };

    for (const line of lines) {
      const { anchor, number } = line;
      anchor.classList.add("code-line-anchor");
      anchor.setAttribute("role", "button");
      anchor.tabIndex = 0;
      anchor.dataset.line = String(number);
      anchor.setAttribute("aria-label", t("codeLineLinkLabel", "Link to line {line}", { line: number }));

      anchor.addEventListener(
        "click",
        (event) => {
          if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return;
          if (!event.shiftKey && !isPlainClick(event)) return;
          event.preventDefault();
          selectLine(line, event.shiftKey);
        },
        { signal },
      );
      anchor.addEventListener(
        "keydown",
        (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          selectLine(line, event.shiftKey);
        },
        { signal },
      );
    }
  }

  if (!registry.length) return;

  const applyFromHash = (scroll: boolean): void => {
    const parsed = parseLineHash(location.hash);
    if (!parsed) {
      clearHighlights(registry);
      return;
    }
    const targetBlock = registry.find((item) => item.id === parsed.blockId);
    if (!targetBlock) return;
    targetBlock.anchorLine = parsed.start;
    const first = highlightRange(registry, targetBlock, parsed.start, parsed.end);
    if (scroll && first) {
      first.anchor.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
    }
  };

  applyFromHash(true);
  window.addEventListener("hashchange", () => applyFromHash(true), { signal });
}
