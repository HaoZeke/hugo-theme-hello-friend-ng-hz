// Optional shelf controls. The page sends nothing to the sync service before the reader asks to pair.
import encodeQR from "qr";
import { devices, PAIRED } from "./lib/reader/sync-client.ts";
import { Changed, Gone } from "./lib/reader/sync-wire.ts";

const pane = document.querySelector<HTMLDetailsElement>("[data-pair]");
if (pane) mount(pane);

function mount(panel: HTMLDetailsElement): void {
  const find = <T extends HTMLElement = HTMLElement>(name: string): T => {
    const element = panel.querySelector<T>("[data-pair-" + name + "]");
    if (!element) throw new Error("Missing pairing control");
    return element;
  };
  const endpoint = new URL(panel.dataset.pair!, location.href);
  if (endpoint.origin !== location.origin || endpoint.search || endpoint.hash || endpoint.username || endpoint.password) return;
  const status = find("status");
  const message = (name: string): void => {
    const label = status.dataset[name] ?? "";
    if (status.textContent !== label) status.textContent = label;
  };
  const buttons = [...panel.querySelectorAll("button")];
  const input = find<HTMLInputElement>("input");
  const reveal = find<HTMLButtonElement>("reveal");
  const link = find<HTMLInputElement>("link");
  const code = find<HTMLInputElement>("code");
  const qr = find<HTMLCanvasElement>("qr");
  const books = [...document.querySelectorAll<HTMLElement>("[data-reader-book]")]
    .map((book) => book.dataset.readerBook).filter((book): book is string => Boolean(book));
  panel.hidden = false;
  function unavailable(): void {
    for (const button of buttons) button.disabled = true;
    input.disabled = true;
    message("unavailable");
  }
  if (!window.isSecureContext || !window.crypto?.subtle) return unavailable();
  try {
    localStorage.getItem(PAIRED);
  } catch {
    return unavailable();
  }

  const paired = devices(endpoint, books, localStorage, (names) => {
    for (const key of names) window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  const hide = (): void => {
    link.value = code.value = "";
    qr.width = qr.height = 0;
    reveal.setAttribute("aria-expanded", "false");
    find("invitation").hidden = true;
  };
  const refresh = (): void => {
    const active = Boolean(paired.code());
    input.disabled = active;
    find("first").hidden = active;
    find("active").hidden = !active;
    find("label").hidden = !active;
    find("confirm").hidden = true;
    if (active) input.value = "";
    hide();
  };
  refresh();
  function invite(): void {
    if (find("invitation").hidden === false) return hide();
    const secret = paired.code();
    if (!secret) return;
    const address = new URL(location.pathname, location.origin);
    address.hash = "device=" + secret;
    link.value = address.href;
    code.value = secret;
    // Draw locally. A remote QR service would receive the pairing code.
    const matrix = encodeQR(address.href, "raw", { border: 4 });
    const scale = 6;
    qr.width = qr.height = matrix.length * scale;
    const context = qr.getContext("2d");
    if (context) {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, qr.width, qr.height);
      context.fillStyle = "#000";
      matrix.forEach((row, y) => row.forEach((filled, x) => {
        if (filled) context.fillRect(scale * x, scale * y, scale, scale);
      }));
    }
    reveal.setAttribute("aria-expanded", "true");
    find("invitation").hidden = false;
  }

  let waiting = false;
  let changed = false;
  let timer = 0;

  async function run(action = "update"): Promise<void> {
    if (waiting) {
      changed = true;
      return;
    }
    if (action === "update" && !paired.code()) return;
    waiting = true;
    clearTimeout(timer);
    const manual = action !== "update";
    for (const button of buttons) button.disabled = true;
    if (manual) message("waiting");
    try {
      if (action === "leave") paired.leave();
      else if (action === "remove") await paired.remove();
      else if (action === "start") await paired.start();
      else if (action === "join") {
        const raw = input.value.trim();
        const value = raw.startsWith(location.origin + location.pathname + "#device=")
          ? raw.slice(raw.indexOf("#device=") + 8) : raw;
        if (!/^[\w-]{43}$/.test(value)) return message("bad");
        await paired.exchange(value);
      } else await paired.exchange();
      if (["start", "join", "leave", "remove"].includes(action)) {
        refresh();
        panel.querySelector("summary")?.focus({ preventScroll: true });
      }
      message(action === "leave" ? "left" : action === "remove" ? "removed" : "ok");
    } catch (error) {
      if (error instanceof Gone) message(action === "join" ? "bad" : "gone");
      else if (error instanceof Changed) message("retry");
      else if (error instanceof RangeError) message("full");
      else if (error instanceof DOMException && error.name === "QuotaExceededError") message("unavailable");
      else message("offline");
    } finally {
      waiting = false;
      for (const button of buttons) button.disabled = false;
      if (changed) {
        changed = false;
        schedule();
      }
    }
  }

  function schedule(): void {
    if (!paired.code()) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => void run(), 1200);
  }

  for (const name of ["start", "join", "leave", "remove", "now"]) {
    find(name).addEventListener("click", () => void run(name));
  }
  reveal.addEventListener("click", invite);
  find("copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(link.value);
      message("copied");
    } catch {
      link.focus();
      link.select();
      message("select");
    }
  });
  find("forget").addEventListener("click", () => {
    hide();
    find("confirm").hidden = false;
    find("cancel").focus();
  });
  find("cancel").addEventListener("click", () => {
    find("confirm").hidden = true;
    find("forget").focus();
  });
  input.addEventListener("invitation", () => {
    panel.open = true;
    find("join").focus();
  });
  // Clear the code during the closing click. A native toggle event can arrive after the next paint.
  panel.querySelector("summary")?.addEventListener("click", () => {
    if (panel.open) hide();
  });
  panel.addEventListener("toggle", () => {
    if (!panel.open) hide();
  });
  window.addEventListener("pagehide", () => {
    input.value = "";
    hide();
  });
  window.addEventListener("online", () => void run());
  window.addEventListener("hf-reading-change", schedule);
  window.addEventListener("storage", (event) => {
    if (event.key === PAIRED || !event.key) {
      refresh();
      message(paired.code() ? "ok" : "left");
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void run();
    else hide();
  });
  window.setInterval(() => {
    if (document.visibilityState === "visible" && navigator.onLine) void run();
  }, 90_000);

  if (paired.code()) {
    const initial = run();
    window.addEventListener("hf-opening", (event) => {
      (event as CustomEvent<Promise<void>[]>).detail.push(initial);
    }, { once: true });
  }
}
