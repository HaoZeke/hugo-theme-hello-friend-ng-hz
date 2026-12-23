// The keys "?", "t", "s" and "l", the dialog that lists all keyboard shortcuts, and the choice in it
// to turn off those of a single key. The keys for the search belong to the search.

import { isDialogOpen, mountDialog, openDialog } from "./lib/dialog.ts";
import { byId, isEditable, isPlainKey } from "./lib/dom.ts";
import { onPreferenceChange, readPreference, savePreference } from "./lib/preference.ts";
import { singleKeyShortcutsEnabled } from "./lib/shortcuts.ts";

declare global {
  interface Window {
    /** Switches between paragraphs and one sentence per line, on a site that uses Snapper. */
    toggleSembr?: () => void;
  }
}

const PREFERENCE = "hf-shortcuts";

const dialog = byId<HTMLDialogElement>("keyboard-shortcuts-dialog");
const setting = byId<HTMLInputElement>("shortcuts-enabled");

showChoice();
onPreferenceChange(PREFERENCE, showChoice);
setting?.addEventListener("change", () => {
  savePreference(PREFERENCE, setting.checked ? "on" : "off");
  showChoice();
});

if (dialog) {
  mountDialog(dialog);
  for (const button of document.querySelectorAll<HTMLElement>("[data-shortcuts-open]")) {
    button.hidden = false;
    button.addEventListener("click", () => openDialog(dialog, button));
  }
  document.addEventListener("shortcuts:open", () => openDialog(dialog)); // From the command palette.
}

document.addEventListener("keydown", (event) => {
  if (!isPlainKey(event) || event.repeat || isEditable(event.target) || !singleKeyShortcutsEnabled()) return;
  const action = actionOf(event);
  if (!action) return;
  event.preventDefault();
  action();
});

/** Shows the choice in the dialog, and to the page's other scripts, since the browser may not keep it. */
function showChoice(): void {
  const isOn = readPreference(PREFERENCE) !== "off";
  document.documentElement.dataset.singleKeyShortcuts = isOn ? "on" : "off";
  if (setting) setting.checked = isOn;
}

/** What a key does on this page now, if it does anything. */
function actionOf({ key, shiftKey }: KeyboardEvent): (() => void) | undefined {
  if (key === "?" && dialog?.open) return () => dialog.close();
  if (isDialogOpen()) return undefined;
  if (key === "?" && dialog) return () => openDialog(dialog);
  if (key === "t" && !shiftKey) return clickOn(byId("toggleTheme"));
  if (key === "s" && !shiftKey) {
    return clickOn(document.querySelector(".sembr-toggle, [data-sembr-toggle]")) ?? window.toggleSembr;
  }
  if (key === "l" && !shiftKey) return clickOn(byId("link-previews-enabled"));
  return undefined;
}

function clickOn(button: HTMLElement | null): (() => void) | undefined {
  return button ? () => button.click() : undefined;
}
