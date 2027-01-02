// Entry point for article reading-comfort options, standalone Read Aloud, highlights/notes, and sync.

import { mountArticleAloud } from "./lib/article-aloud.ts";
import { mountArticleNotes } from "./lib/article-notes.ts";
import { mountArticleOptions } from "./lib/article-options.ts";
import { mountArticleSync } from "./lib/article-sync.ts";
import { whenDrawn } from "./lib/article-text.ts";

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
    whenDrawn(() => {
      const notes = mountArticleNotes(root, content, { title, authors });
      if (notes) mountArticleSync(root, notes.scope);
    });
  }
}
