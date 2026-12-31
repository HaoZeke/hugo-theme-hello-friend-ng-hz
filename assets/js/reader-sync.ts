// Optional shelf controls. The page sends nothing to the sync service before the reader asks to pair.
import encodeQR from "qr";
import { append } from "./lib/dom.ts";
import {
  builtinSyncAdapter,
  loadSyncAdapter,
  type ReaderSyncAdapter,
  type SyncPendingVerification,
} from "./lib/reader/sync-adapter.ts";
import { devices, PAIRED } from "./lib/reader/sync-client.ts";
import { Changed, Gone, resolveSyncEndpoint } from "./lib/reader/sync-wire.ts";

export interface MountSyncOptions {
  adapter?: ReaderSyncAdapter;
  request?: typeof fetch;
}

const pane = typeof document !== "undefined" ? document.querySelector<HTMLDetailsElement>("[data-pair]") : null;
if (pane) void mountSyncPanel(pane);

export async function mountSyncPanel(panel: HTMLDetailsElement, options: MountSyncOptions = {}): Promise<void> {
  const find = <T extends HTMLElement = HTMLElement>(name: string): T => {
    const element = panel.querySelector<T>("[data-pair-" + name + "]");
    if (!element) throw new Error("Missing pairing control");
    return element;
  };
  const maybe = <T extends HTMLElement = HTMLElement>(name: string): T | null =>
    panel.querySelector<T>("[data-pair-" + name + "]");

  const endpoint = resolveSyncEndpoint(panel.dataset.pair ?? "", location.href);
  if (!endpoint) return;
  const status = find("status");
  const message = (name: string): void => {
    const label = status.dataset[name] ?? "";
    if (status.textContent !== label) status.textContent = label;
  };
  const buttons = (): HTMLButtonElement[] => [...panel.querySelectorAll("button")];
  const input = find<HTMLInputElement>("input");
  const reveal = find<HTMLButtonElement>("reveal");
  const link = find<HTMLInputElement>("link");
  const code = find<HTMLInputElement>("code");
  const qr = find<HTMLCanvasElement>("qr");
  const books = [...document.querySelectorAll<HTMLElement>("[data-reader-book]")]
    .map((book) => book.dataset.readerBook)
    .filter((book): book is string => Boolean(book));
  panel.hidden = false;
  function unavailable(): void {
    for (const button of buttons()) button.disabled = true;
    input.disabled = true;
    message("unavailable");
  }
  if (!window.isSecureContext || !window.crypto?.subtle) return unavailable();
  let hasStoredPair = false;
  try {
    hasStoredPair = Boolean(localStorage.getItem(PAIRED));
  } catch {
    return unavailable();
  }

  let finishOpening: (() => void) | undefined;
  if (hasStoredPair) {
    const opening = new Promise<void>((resolve) => {
      finishOpening = resolve;
    });
    window.addEventListener(
      "hf-opening",
      (event) => {
        (event as CustomEvent<Promise<void>[]>).detail.push(opening);
      },
      { once: true },
    );
  }

  let adapter: ReaderSyncAdapter = options.adapter ?? builtinSyncAdapter;
  const adapterUrl = options.adapter ? "" : panel.dataset.pairAdapter?.trim() ?? "";
  if (adapterUrl) {
    try {
      adapter = await loadSyncAdapter(adapterUrl);
    } catch {
      finishOpening?.();
      return unavailable();
    }
  }

  const paired = devices(
    endpoint,
    books,
    localStorage,
    (names) => {
      for (const key of names) window.dispatchEvent(new StorageEvent("storage", { key }));
    },
    options.request ?? fetch,
    adapter,
  );

  // Optional v2 controls (remain hidden unless the loaded adapter exposes the capability).
  const devicesBox = maybe("v2-devices");
  const deviceList = maybe("device-list");
  const recoveryBox = maybe("v2-recovery");
  const recoveryShow = maybe<HTMLButtonElement>("recovery-show");
  const recoveryText = maybe<HTMLTextAreaElement>("recovery-phrase");
  const recoverBox = maybe("v2-recover");
  const recoverInput = maybe<HTMLTextAreaElement>("recover-input");
  const recoverBtn = maybe<HTMLButtonElement>("recover-btn");
  const sasBox = maybe("v2-sas");
  const sasOffer = maybe<HTMLInputElement>("sas-offer");
  const sasStart = maybe<HTMLButtonElement>("sas-start");
  const sasPending = maybe("sas-pending");
  const sasDigits = maybe("sas-digits");
  const sasInput = maybe<HTMLInputElement>("sas-input");
  const sasConfirm = maybe<HTMLButtonElement>("sas-confirm");
  let pendingVerification: SyncPendingVerification | null = null;

  const hide = (): void => {
    link.value = code.value = "";
    qr.width = qr.height = 0;
    reveal.setAttribute("aria-expanded", "false");
    find("invitation").hidden = true;
    if (recoveryText) {
      recoveryText.value = "";
      recoveryText.hidden = true;
    }
    if (recoveryShow) recoveryShow.setAttribute("aria-expanded", "false");
    if (sasPending) sasPending.hidden = true;
    if (sasDigits) sasDigits.textContent = "";
    if (sasInput) sasInput.value = "";
    pendingVerification = null;
  };

  async function refreshDevices(): Promise<void> {
    if (!devicesBox || !deviceList || !adapter.listDevices) return;
    if (!paired.code()) {
      devicesBox.hidden = true;
      deviceList.replaceChildren();
      return;
    }
    devicesBox.hidden = false;
    try {
      const list = await paired.listDevices();
      deviceList.replaceChildren();
      for (const item of list) {
        const li = append(deviceList, "li", "reader-pair__device");
        const meta = item.epoch !== undefined ? `${item.label} (v${item.epoch})` : item.label;
        append(li, "span", "reader-pair__device-name", meta);
        if (adapter.revokeDevice && !item.current) {
          const btn = append(li, "button", "reader-pair__revoke", devicesBox.dataset.revokeLabel ?? "Revoke");
          btn.type = "button";
          btn.dataset.pairRevoke = item.id;
          btn.addEventListener("click", () => void run("revoke", item.id));
        }
      }
    } catch {
      deviceList.replaceChildren();
    }
  }

  const refresh = (): void => {
    const active = Boolean(paired.code());
    input.disabled = active;
    find("first").hidden = active;
    find("active").hidden = !active;
    find("label").hidden = !active;
    find("confirm").hidden = true;
    if (recoverBox) recoverBox.hidden = active || !adapter.recoverFromPhrase;
    if (recoveryBox) recoveryBox.hidden = !active || !adapter.exportRecoveryPhrase;
    if (sasBox) sasBox.hidden = !active || !adapter.approvePairingOffer;
    if (devicesBox) devicesBox.hidden = !active || !adapter.listDevices;
    if (active) {
      input.value = "";
      delete input.dataset.invitation;
      if (recoverInput) recoverInput.value = "";
    }
    hide();
    if (active && adapter.listDevices) void refreshDevices();
  };
  refresh();
  if (!paired.code() && input.dataset.invitation === "1") {
    delete input.dataset.invitation;
    panel.open = true;
    find("join").focus();
  }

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
      matrix.forEach((row, y) =>
        row.forEach((filled, x) => {
          if (filled) context.fillRect(scale * x, scale * y, scale, scale);
        }),
      );
    }
    reveal.setAttribute("aria-expanded", "true");
    find("invitation").hidden = false;
  }

  let waiting = false;
  let changed = false;
  let timer = 0;

  async function run(action = "update", arg?: string): Promise<void> {
    if (waiting) {
      changed = true;
      return;
    }
    if (action === "update" && !paired.code()) return;
    waiting = true;
    clearTimeout(timer);
    const manual = action !== "update";
    for (const button of buttons()) button.disabled = true;
    if (manual) message("waiting");
    try {
      if (action === "leave") paired.leave();
      else if (action === "remove") await paired.remove();
      else if (action === "start") await paired.start();
      else if (action === "join") {
        const raw = input.value.trim();
        const value = raw.startsWith(location.origin + location.pathname + "#device=")
          ? raw.slice(raw.indexOf("#device=") + 8)
          : raw;
        if (!adapter.isValidCode(value)) return message("bad");
        await paired.exchange(value);
      } else if (action === "recover") {
        const phrase = recoverInput?.value.trim() ?? "";
        if (!phrase) return message("bad");
        await paired.recoverFromPhrase(phrase);
      } else if (action === "revoke" && arg) {
        await paired.revokeDevice(arg);
      } else await paired.exchange();
      if (["start", "join", "leave", "remove", "recover", "revoke"].includes(action)) {
        refresh();
        panel.querySelector("summary")?.focus({ preventScroll: true });
      }
      message(
        action === "leave"
          ? "left"
          : action === "remove"
            ? "removed"
            : action === "revoke"
              ? "revoked"
              : "ok",
      );
    } catch (error) {
      if (error instanceof Gone) message(action === "join" || action === "recover" ? "bad" : "gone");
      else if (error instanceof Changed) message("retry");
      else if (error instanceof RangeError) message("full");
      else if (error instanceof DOMException && error.name === "QuotaExceededError") message("unavailable");
      else message(action === "recover" ? "bad" : "offline");
    } finally {
      waiting = false;
      for (const button of buttons()) button.disabled = false;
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
  recoverBtn?.addEventListener("click", () => void run("recover"));
  recoveryShow?.addEventListener("click", async () => {
    if (!recoveryText) return;
    if (!recoveryText.hidden) {
      recoveryText.value = "";
      recoveryText.hidden = true;
      recoveryShow.setAttribute("aria-expanded", "false");
      return;
    }
    try {
      recoveryText.value = await paired.exportRecoveryPhrase();
      recoveryText.hidden = false;
      recoveryShow.setAttribute("aria-expanded", "true");
    } catch {
      message("offline");
    }
  });
  sasStart?.addEventListener("click", async () => {
    const offer = sasOffer?.value.trim() ?? "";
    if (!offer || !sasPending || !sasDigits) return message("bad");
    try {
      pendingVerification = await paired.approvePairingOffer(offer);
      sasDigits.textContent = pendingVerification.sas;
      sasPending.hidden = false;
      sasInput?.focus();
    } catch {
      message("bad");
    }
  });
  sasConfirm?.addEventListener("click", async () => {
    const typed = sasInput?.value.trim() ?? "";
    if (!pendingVerification || !/^\d{6}$/.test(typed)) return message("sasBad");
    try {
      await pendingVerification.confirm(typed);
      hide();
      if (sasOffer) sasOffer.value = "";
      await refreshDevices();
      message("sasOk");
    } catch {
      message("sasBad");
    }
  });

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
    delete input.dataset.invitation;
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
    if (recoverInput) recoverInput.value = "";
    if (sasOffer) sasOffer.value = "";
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
    void run().finally(() => finishOpening?.());
  } else {
    finishOpening?.();
  }
}
