// How a book looks: the colors of its pages, the font and the size of its letters, the length of its
// lines, and whether it scrolls or stands in pages. The choice holds for every book.

import { followTheme } from "../color-theme.ts";
import { byId } from "../dom.ts";
import { onPreferenceChange, readRecord, savePreference } from "../preference.ts";
import { showPlots } from "./plots.ts";

/** The name by which the browser keeps the choices. */
export const LOOK = "hf-reader";

export interface Options {
  /** Makes the letters one step larger or smaller. */
  resize(by: 1 | -1): void;
  /** Flips a checkbox switch by name and returns its new state. */
  toggle(name: string): boolean;
}

/**
 * Lets the controls of a form say how a book looks. The choice in each one becomes a data attribute
 * of the frame with the name of the control, and a number is a variable for the styles as well.
 */
export function mountOptions(form: HTMLFormElement, frame: HTMLElement, onChange: () => void): Options {
  const controls = [...form.querySelectorAll<HTMLInputElement>("input[name]")];

  const show = (): void => {
    for (const control of controls) {
      const { type, name, id, value, checked } = control;
      if (type === "checkbox") frame.dataset[name] = checked ? "on" : "off";
      else if (type !== "radio" || checked) frame.dataset[name] = value;
      if (type !== "range") continue;
      const text = `${value} %`;
      control.setAttribute("aria-valuetext", text);
      const output = form.querySelector(`output[for="${id}"]`);
      if (output) output.textContent = text;
      frame.style.setProperty(`--reader-${name}`, String(Number(value) / 100));
    }
    if (frame.dataset.flow) document.documentElement.dataset.readingFlow = frame.dataset.flow;
    else delete document.documentElement.dataset.readingFlow;
  };
  const change = (): void => {
    show();
    const choices = controls.map(({ name }) => [name, frame.dataset[name]]);
    savePreference(LOOK, JSON.stringify(Object.fromEntries(choices)));
    onChange();
  };
  /** The form says what is usual. A choice that it does not know any more has no effect. */
  const restore = (): void => {
    const choices = readRecord(LOOK);
    for (const control of controls) {
      control.checked = control.defaultChecked;
      control.value = control.defaultValue;
    }
    for (const control of controls) {
      const choice = choices[control.name];
      if (control.type === "range" && Number(choice)) control.value = String(choice);
      if (control.type === "checkbox" && choice) control.checked = choice === "on";
      if (control.type === "radio" && choice === control.value) control.checked = true;
    }
    show();
  };

  restore();
  form.addEventListener("input", change);
  form.addEventListener("reset", () => setTimeout(change)); // The controls change after this event.
  form.addEventListener("submit", (event) => event.preventDefault()); // Enter in a control.
  onPreferenceChange(LOOK, () => {
    restore();
    onChange();
  });

  return {
    resize(by) {
      const size = controls.find(({ name }) => name === "size");
      if (!size) return;
      size.valueAsNumber += by * Number(size.step);
      change();
    },
    toggle(name) {
      const control = controls.find((each) => each.name === name && each.type === "checkbox");
      if (!control) return false;
      control.checked = !control.checked;
      change();
      return control.checked;
    },
  };
}

/** The dark theme is a choice for the whole site. Its button is in the header, which an open book hides. */
export function mountThemeSwitch(control: HTMLInputElement, text?: Element): void {
  control.addEventListener("change", () => byId("toggleTheme")?.click());
  control.form?.addEventListener("submit", (event) => event.preventDefault()); // Enter on the switch.
  followTheme((theme) => {
    control.checked = theme === "dark";
    if (text) showPlots(text, theme);
  });
}
