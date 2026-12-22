// Shows the comments of Remarkbox in a frame. A script of Remarkbox, which loads before this
// one, gives the frame the height of the comments.

import { byId } from "./lib/dom.ts";
import { serviceId } from "./lib/urls.ts";

interface ResizerOptions {
  checkOrigin: string[];
  inPageLinks: boolean;
  initCallback(frame: { iFrameResizer: { moveToAnchor(fragment: string): void } }): void;
}

declare global {
  interface Window {
    iFrameResize?: (options: ResizerOptions, frame: HTMLIFrameElement) => void;
  }
}

const SERVICE = "https://my.remarkbox.com";

const container = byId("remarkbox-div");
const id = serviceId(document.currentScript?.dataset.remarkboxId);
if (container && id) mountRemarkbox(container, id);

function mountRemarkbox(container: HTMLElement, id: string): void {
  const { hash, href } = location;
  const url = new URL("/embed", SERVICE);
  url.searchParams.set("rb_owner_key", id);
  url.searchParams.set("thread_title", document.title);
  url.searchParams.set("thread_uri", href);
  url.hash = hash; // A link to one of the comments ends with its name.

  const frame = Object.assign(document.createElement("iframe"), {
    id: "remarkbox-iframe",
    className: "remarkbox-iframe",
    src: url.href,
    title: "Remarkbox",
    tabIndex: 0,
    width: "100%",
    height: "600",
    loading: "lazy",
    referrerPolicy: "no-referrer",
  });
  frame.setAttribute("sandbox", "allow-scripts allow-forms allow-popups allow-same-origin");
  container.append(frame);

  window.iFrameResize?.(
    {
      checkOrigin: [SERVICE],
      inPageLinks: true,
      initCallback: ({ iFrameResizer }) => {
        if (hash) iFrameResizer.moveToAnchor(hash);
      },
    },
    frame,
  );
}
