// Scripts and stylesheets that a script adds to the page.

import { once } from "./once.ts";
import { trustedScriptURL } from "./trusted-types.ts";
import { assetUrl } from "./urls.ts";

const CHECKSUM = /^(?:sha256-[A-Za-z0-9+/]{43}=|sha384-[A-Za-z0-9+/]{64}|sha512-[A-Za-z0-9+/]{86}==)$/;

/** Adds the script of a service. Nothing is added when its address or its checksum cannot be right. */
export function addScript(address: string, integrity = "", referrerPolicy?: ReferrerPolicy): void {
  const script = fileElement("script", address, integrity);
  if (!script) return;
  if (referrerPolicy) script.referrerPolicy = referrerPolicy;
  document.head.append(script);
}

/** Loads a file when it is first needed. Null when its address or its checksum cannot be right. */
export function fileLoader(
  tag: "link" | "script",
  address: unknown,
  integrity = "",
): (() => Promise<void>) | null {
  const element = fileElement(tag, address, integrity);
  if (!element) return null;
  return once(
    () =>
      new Promise<void>((resolve, reject) => {
        // An element loads its file once, so another try needs a new one.
        const file = element.cloneNode() as typeof element;
        file.onload = () => resolve();
        file.onerror = () => {
          file.remove();
          reject(new Error(`Could not load ${String(address)}`));
        };
        // The styles go first, so that the ones of the theme win.
        if (tag === "link") document.head.prepend(file);
        else document.head.append(file);
      }),
  );
}

function fileElement(
  tag: "link" | "script",
  address: unknown,
  integrity: string,
): HTMLLinkElement | HTMLScriptElement | null {
  const url = assetUrl(address);
  const checksums = integrity.split(/\s+/).filter(Boolean);
  // A browser takes no notice of a malformed checksum, and would run the file without a check.
  if (!url || !checksums.every((checksum) => CHECKSUM.test(checksum))) return null;
  const file =
    tag === "link"
      ? Object.assign(document.createElement("link"), { rel: "stylesheet", href: url.href })
      : Object.assign(document.createElement("script"), { src: trustedScriptURL(url.href) });
  // A policy that trusts the running script by its nonce then trusts this file as well.
  const nonce = document.currentScript?.nonce;
  if (nonce) file.nonce = nonce;
  if (checksums.length) file.setAttribute("integrity", checksums.join(" "));
  if (url.origin !== location.origin) {
    file.referrerPolicy = "no-referrer";
    // A file can only be checked when its server lets other sites read it. Many do not, and
    // with this attribute the browser refuses their files.
    if (checksums.length) file.crossOrigin = "anonymous";
  }
  return file;
}
