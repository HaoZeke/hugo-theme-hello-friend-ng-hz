// Buttons that copy a text.

import { append } from "./dom.ts";
import { t } from "./i18n.ts";
import { announce } from "./status.ts";

const SHOWN_FOR = 2500;

export interface Copying {
  text: string;
  /** Where the result is announced. */
  status?: Element | null | undefined;
  /** The part of the button that holds its label. Without one it is the whole button. */
  label?: Element | null;
  /** What is announced when it has worked. */
  copied: string;
  /** Runs when the browser refuses. It can help the reader to copy by hand, and says what is shown and announced. */
  refused: () => { label?: string; message: string };
}

const resets = new WeakMap<HTMLElement, () => void>();

/** Copies a text when a button was pressed. For a moment the button and the status say how it went. */
export async function copyFor(button: HTMLElement, copying: Copying): Promise<void> {
  const { text, status, label = button, copied, refused } = copying;
  resets.get(button)?.();
  const usual = label?.textContent ?? "";
  const done = await copyText(text);
  const result = done ? { label: t("copied", "Copied"), message: copied } : refused();
  if (done) button.dataset.copied = "true";
  if (label) label.textContent = result.label ?? usual;
  if (status) announce(status, result.message);

  const reset = (): void => {
    clearTimeout(timer);
    resets.delete(button);
    delete button.dataset.copied;
    if (label) label.textContent = usual;
    if (status) status.textContent = "";
  };
  const timer = setTimeout(reset, SHOWN_FOR);
  resets.set(button, reset);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyFromField(text); // The clipboard is only there with HTTPS, and a policy can close it.
  }
}

/** The way of older browsers: a command copies what is selected in a field. */
function copyFromField(text: string): boolean {
  const outer = document.activeElement;
  const focused = outer?.shadowRoot?.activeElement ?? outer;
  // While a dialog is open, nothing outside it can be selected.
  const field = append(outer?.closest("dialog") ?? document.body, "textarea", "clipboard-proxy");
  field.value = text;
  field.readOnly = true;
  field.focus({ preventScroll: true });
  field.select();
  const done = document.execCommand("copy");
  field.remove();
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  return done;
}
