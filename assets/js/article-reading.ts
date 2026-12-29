// Entry point for article reading-comfort options and standalone Read Aloud.

import { mountArticleAloud } from "./lib/article-aloud.ts";
import { mountArticleOptions } from "./lib/article-options.ts";

const root = document.querySelector<HTMLElement>("[data-article-reading-root]");
if (root) {
  const form = root.querySelector<HTMLFormElement>("form[data-article-reading-form]");
  const status = root.querySelector<HTMLElement>("[data-article-status]");
  if (form) mountArticleOptions(form, status);

  const content = document.querySelector<HTMLElement>(".post-content");
  if (content) {
    const title = document.querySelector<HTMLElement>(".post-title")?.textContent?.trim() || document.title;
    const authors = [...document.querySelectorAll<HTMLElement>(".byline .p-author .p-name")]
      .map((el) => el.textContent?.trim() ?? "")
      .filter(Boolean);
    mountArticleAloud(root, content, { title, authors });
  }
}
