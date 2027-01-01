// Starts the worker in which MathJax turns formulas into speech and braille. MathJax itself starts it from
// a "blob:" address, which a strict policy forbids. This is a file of the site, and its address says
// where the files of MathJax are.

import { initTrustedTypes, trustedScriptURL } from "./lib/trusted-types.ts";

declare function importScripts(address: string): void;

const CONTROL_OR_BACKSLASH = /[\x00-\x1f\x7f\\]/;

/** Validates that the MathJax worker query parameter points to a same-origin or HTTPS JS script. */
export function resolveMathJaxWorkerScript(raw: string | null, baseHref: string, origin: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed.startsWith("//") || CONTROL_OR_BACKSLASH.test(trimmed)) {
    throw new TypeError("Invalid MathJax worker script URL");
  }
  const url = new URL(trimmed, baseHref);
  const allowedOrigin = url.origin === origin || url.protocol === "https:";
  if (!allowedOrigin || !/^https?:$/.test(url.protocol) || !/\.m?js$/i.test(url.pathname) || url.username || url.password) {
    throw new TypeError("MathJax worker script must be a same-origin or HTTPS JavaScript file");
  }
  return url.href;
}

if (typeof importScripts === "function" && typeof location !== "undefined") {
  initTrustedTypes();
  const files = new URLSearchParams(location.search);
  const scriptUrl = resolveMathJaxWorkerScript(files.get("worker"), location.href, location.origin);
  // MathJax's file looks here for the words and rules of each language.
  Object.assign(self, { maps: files.get("maps") });
  importScripts(trustedScriptURL(scriptUrl));
}
