// Starts the comments of CommentBox, whose script loads before this.

import { serviceId } from "./lib/urls.ts";

declare global {
  interface Window {
    commentBox?: (projectId: string) => void;
  }
}

const id = serviceId(document.currentScript?.dataset.commentboxId);
if (id) window.commentBox?.(id);
