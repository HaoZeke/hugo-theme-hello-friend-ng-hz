// Interactive reading-comfort options form controller for standalone blog articles.

import {
  applyArticleReading,
  ARTICLE_READING_KEY,
  type ArticleReadingPrefs,
  DEFAULT_ARTICLE_READING,
  normalizeArticleReading,
  readArticleReading,
  saveArticleReading,
} from "./article-reading-prefs.ts";
import { t } from "./i18n.ts";
import { onPreferenceChange } from "./preference.ts";
import { announce } from "./status.ts";

/** Binds the article reading-options form to persistent root attributes and cross-tab sync. */
export function mountArticleOptions(form: HTMLFormElement, status?: HTMLElement | null): void {
  const controls = [...form.querySelectorAll<HTMLInputElement>("input[name]")];

  const syncRangeOutput = (control: HTMLInputElement): void => {
    if (control.type !== "range") return;
    const text = `${control.value} %`;
    control.setAttribute("aria-valuetext", text);
    const output = form.querySelector<HTMLOutputElement>(`output[for="${control.id}"]`);
    if (output) output.textContent = text;
  };

  const readForm = (): ArticleReadingPrefs => {
    const raw: Record<string, unknown> = {};
    for (const control of controls) {
      if (control.type === "radio") {
        if (control.checked) raw[control.name] = control.value;
      } else {
        raw[control.name] = control.value;
      }
    }
    return normalizeArticleReading(raw);
  };

  const syncForm = (prefs: ArticleReadingPrefs): void => {
    const values = prefs as unknown as Record<string, string | number>;
    for (const control of controls) {
      const value = String(values[control.name] ?? "");
      if (control.type === "radio") {
        control.checked = control.value === value;
      } else {
        control.value = value;
        syncRangeOutput(control);
      }
    }
  };

  const restore = (): void => {
    const prefs = readArticleReading();
    syncForm(prefs);
    applyArticleReading(prefs);
  };

  const handleChange = (): void => {
    for (const control of controls) syncRangeOutput(control);
    const prefs = readForm();
    applyArticleReading(prefs);
    saveArticleReading(prefs);
  };

  restore();
  form.addEventListener("input", handleChange);
  form.addEventListener("reset", () => {
    queueMicrotask(() => {
      syncForm({ ...DEFAULT_ARTICLE_READING });
      applyArticleReading({ ...DEFAULT_ARTICLE_READING });
      saveArticleReading({ ...DEFAULT_ARTICLE_READING });
      if (status) announce(status, t("articleReadingReset", "Reading options reset to default."));
    });
  });
  form.addEventListener("submit", (event) => event.preventDefault());
  onPreferenceChange(ARTICLE_READING_KEY, restore);
}
