// Links to other hosts, for services that count how often readers follow them.

declare global {
  interface Navigator {
    globalPrivacyControl?: boolean;
  }
}

/**
 * Runs with the address of a link to another host when the reader follows it, unless the browser
 * says that the reader does not want to be counted. The address has no query and no fragment,
 * which can hold a secret.
 */
export function onOutboundLink(run: (address: string) => void): void {
  // In a copy that the reader has saved, every link would seem to lead to another host.
  if (!location.hostname) return;
  const follow = (event: MouseEvent): void => {
    if (event.defaultPrevented || navigator.globalPrivacyControl) return;
    const address = outboundAddress(event.target);
    if (address) run(address);
  };
  document.addEventListener("click", follow);
  // The middle button opens a new tab, and is no "click". The right one does not follow a link.
  document.addEventListener("auxclick", (event) => {
    if (event.button === 1) follow(event);
  });
}

function outboundAddress(target: EventTarget | null): string {
  const link = target instanceof Element ? target.closest("a[href]") : null;
  if (!link) return "";
  try {
    // Not the property "href", which is not a string for a link in an SVG image.
    const url = new URL(link.getAttribute("href") ?? "", document.baseURI);
    const isOutbound = /^https?:$/.test(url.protocol) && url.hostname !== location.hostname;
    return isOutbound ? url.origin + url.pathname : "";
  } catch {
    return ""; // Not an address at all.
  }
}
