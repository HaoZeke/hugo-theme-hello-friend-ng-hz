import assert from "node:assert/strict";
import test from "node:test";

import {
  builtinSyncAdapter,
  loadSyncAdapter,
  type ReaderSyncAdapter,
  type SyncDeviceInfo,
  type SyncSession,
} from "../assets/js/lib/reader/sync-adapter.ts";
import { devices, type Local } from "../assets/js/lib/reader/sync-client.ts";
import { key, readJournal, writeJournal, type Journal } from "../assets/js/lib/reader/sync-state.ts";
import { Gone } from "../assets/js/lib/reader/sync-wire.ts";
import { mountSyncPanel } from "../assets/js/reader-sync.ts";
import { readingData } from "../services/reader-sync/server.ts";
import { click, find, openPage, settle, until } from "./test-support/page.ts";
import { readerStore } from "./test-support/reader-db.ts";

const endpoint = new URL("https://example.org/api/reading");

function memoryServer() {
  const { db, binding } = readerStore();
  const serve: typeof fetch = async (address, options) => {
    const request = new Request(address, options);
    return readingData(request, binding, 8);
  };
  return { db, serve };
}

function memoryStore(): Local & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (name) => values.get(name) ?? null,
    setItem: (name, value) => {
      values.set(name, value);
    },
    removeItem: (name) => {
      values.delete(name);
    },
  };
}

interface MockV2Handle {
  vaultId: string;
  epoch: number;
  deviceId: string;
}

/**
 * In-memory mock v2 ReaderSyncAdapter implementing epoch-versioned blobs,
 * device roster & revocation with epoch rotation, recovery phrases, and SAS approval.
 */
function createMockV2Adapter() {
  let seq = 0;
  const vaults = new Map<
    string,
    {
      epoch: number;
      phrase: string;
      devices: SyncDeviceInfo[];
      revoked: Set<string>;
      pendingOffers: Map<string, { label: string; sas: string }>;
    }
  >();

  const makeCode = (vaultId: string, epoch: number, deviceId: string): string =>
    `v2.${vaultId}.e${epoch}.${deviceId}`;

  const parseCode = (code: string): MockV2Handle | null => {
    const match = /^v2\.([a-z0-9]+)\.e(\d+)\.([a-z0-9-]+)$/.exec(code);
    if (!match?.[1] || !match[2] || !match[3]) return null;
    return { vaultId: match[1], epoch: Number(match[2]), deviceId: match[3] };
  };

  const credentialOf = (vaultId: string, epoch: number): string =>
    `${vaultId.padEnd(20, "0")}e${String(epoch).padStart(22, "0")}`;

  const adapter: ReaderSyncAdapter = {
    version: 2,
    isValidCode(value: string): boolean {
      return parseCode(value) !== null;
    },
    newCode(): string {
      seq += 1;
      const vaultId = `vault${seq}`;
      const deviceId = `dev-${seq}-a`;
      const phrase = Array.from({ length: 24 }, (_, idx) => `word${seq}x${idx + 1}`).join(" ");
      vaults.set(vaultId, {
        epoch: 1,
        phrase,
        devices: [
          { id: deviceId, label: "Primary Laptop", epoch: 1, current: true },
          { id: `dev-${seq}-b`, label: "Phone", epoch: 1, current: false },
        ],
        revoked: new Set(),
        pendingOffers: new Map(),
      });
      return makeCode(vaultId, 1, deviceId);
    },
    async openCode(code: string): Promise<SyncSession> {
      const parsed = parseCode(code);
      if (!parsed) throw new Error("Invalid v2 code");
      const vault = vaults.get(parsed.vaultId);
      if (!vault || vault.revoked.has(parsed.deviceId) || parsed.epoch < vault.epoch) {
        throw new Gone();
      }
      return {
        credential: credentialOf(parsed.vaultId, parsed.epoch),
        handle: parsed,
      };
    },
    async seal(session: SyncSession, journal: Journal): Promise<ArrayBuffer> {
      const handle = session.handle as MockV2Handle;
      const payload = JSON.stringify({
        v: 4,
        vaultId: handle.vaultId,
        epoch: handle.epoch,
        journal: writeJournal(journal),
      });
      const bytes = new TextEncoder().encode(payload);
      // Pad to a multiple of 4096 bytes matching the server's envelope framing.
      const size = Math.ceil((bytes.byteLength + 4) / 4096) * 4096;
      const out = new Uint8Array(size);
      new DataView(out.buffer).setUint32(0, bytes.byteLength);
      out.set(bytes, 4);
      return out.buffer;
    },
    async unseal(session: SyncSession, received: ArrayBuffer): Promise<Journal> {
      const handle = session.handle as MockV2Handle;
      const view = new DataView(received);
      const length = view.getUint32(0);
      const text = new TextDecoder().decode(new Uint8Array(received, 4, length));
      const parsed = JSON.parse(text) as { v: number; vaultId: string; epoch: number; journal: string };
      if (parsed.v !== 4 || parsed.vaultId !== handle.vaultId || parsed.epoch !== handle.epoch) {
        throw new Error("Epoch mismatch");
      }
      return readJournal(parsed.journal);
    },
    async listDevices(session: SyncSession): Promise<SyncDeviceInfo[]> {
      const handle = session.handle as MockV2Handle;
      const vault = vaults.get(handle.vaultId);
      if (!vault) return [];
      return vault.devices.map((item) => ({ ...item, current: item.id === handle.deviceId }));
    },
    async revokeDevice(session: SyncSession, deviceId: string): Promise<{ session: SyncSession; code?: string }> {
      const handle = session.handle as MockV2Handle;
      const vault = vaults.get(handle.vaultId);
      if (!vault) throw new Gone();
      vault.revoked.add(deviceId);
      vault.epoch += 1;
      vault.devices = vault.devices
        .filter((item) => item.id !== deviceId)
        .map((item) => ({ ...item, epoch: vault.epoch }));
      const nextHandle: MockV2Handle = { ...handle, epoch: vault.epoch };
      return {
        session: {
          credential: credentialOf(handle.vaultId, vault.epoch),
          handle: nextHandle,
        },
        code: makeCode(handle.vaultId, vault.epoch, handle.deviceId),
      };
    },
    async exportRecoveryPhrase(session: SyncSession): Promise<string> {
      const handle = session.handle as MockV2Handle;
      const vault = vaults.get(handle.vaultId);
      if (!vault) throw new Gone();
      return vault.phrase;
    },
    async recoverFromPhrase(phrase: string): Promise<string> {
      const normalized = phrase.trim().replace(/\s+/g, " ");
      for (const [vaultId, vault] of vaults.entries()) {
        if (vault.phrase === normalized) {
          const recoveredId = `dev-rec-${vault.devices.length + 1}`;
          vault.devices.push({ id: recoveredId, label: "Recovered Device", epoch: vault.epoch, current: true });
          return makeCode(vaultId, vault.epoch, recoveredId);
        }
      }
      throw new Gone();
    },
    async createPairingOffer(label = "Tablet") {
      seq += 1;
      return { payload: `offer:${seq}:${label}`, code: `OFFER-${seq}` };
    },
    async approvePairingOffer(session: SyncSession, offerPayload: string, label?: string) {
      const handle = session.handle as MockV2Handle;
      const vault = vaults.get(handle.vaultId);
      if (!vault || !offerPayload.startsWith("offer:")) throw new Error("Bad pairing offer");
      const sas = "482913";
      const deviceLabel = label ?? (offerPayload.split(":")[2] || "New Device");
      vault.pendingOffers.set(offerPayload, { label: deviceLabel, sas });
      return {
        sas,
        async confirm(typedDigits: string): Promise<void> {
          if (typedDigits !== sas) throw new Error("SAS mismatch");
          vault.pendingOffers.delete(offerPayload);
          vault.devices.push({
            id: `dev-sas-${vault.devices.length + 1}`,
            label: deviceLabel,
            epoch: vault.epoch,
            current: false,
          });
        },
      };
    },
  };

  return { adapter, vaults, makeCode };
}

const PANEL_HTML = `
  <div data-reader-book="geometry"></div>
  <details class="reader-pair" data-pair="/api/reading" hidden>
    <summary>Sync devices <small data-pair-label hidden>Connected</small></summary>
    <div data-pair-first>
      <button type="button" data-pair-start>Start</button>
      <input type="text" data-pair-input>
      <button type="button" data-pair-join>Join</button>
      <div data-pair-v2-recover hidden>
        <textarea data-pair-recover-input></textarea>
        <button type="button" data-pair-recover-btn>Restore</button>
      </div>
    </div>
    <div data-pair-active hidden>
      <button type="button" data-pair-now>Sync now</button>
      <button type="button" data-pair-reveal aria-expanded="false">Reveal</button>
      <div data-pair-invitation hidden>
        <canvas data-pair-qr></canvas>
        <input type="text" data-pair-code readonly>
        <input type="text" data-pair-link readonly>
        <button type="button" data-pair-copy>Copy</button>
      </div>
      <div data-pair-v2-devices data-revoke-label="Revoke" hidden>
        <ul data-pair-device-list></ul>
      </div>
      <div data-pair-v2-sas hidden>
        <input type="text" data-pair-sas-offer>
        <button type="button" data-pair-sas-start>Verify</button>
        <div data-pair-sas-pending hidden>
          <code data-pair-sas-digits></code>
          <input type="text" data-pair-sas-input>
          <button type="button" data-pair-sas-confirm>Confirm</button>
        </div>
      </div>
      <div data-pair-v2-recovery hidden>
        <button type="button" data-pair-recovery-show aria-expanded="false">Show phrase</button>
        <textarea data-pair-recovery-phrase readonly hidden></textarea>
      </div>
      <button type="button" data-pair-leave>Leave</button>
      <button type="button" data-pair-forget>Forget</button>
      <div data-pair-confirm hidden>
        <button type="button" data-pair-cancel>Cancel</button>
        <button type="button" data-pair-remove>Remove</button>
      </div>
    </div>
    <p data-pair-status role="status"
      data-ok="Up to date"
      data-waiting="Syncing"
      data-left="Disconnected"
      data-removed="Removed"
      data-revoked="Device revoked and rotated"
      data-sas-ok="Device approved"
      data-sas-bad="Digits did not match"
      data-bad="Bad code"
      data-gone="Gone"
      data-retry="Retry"
      data-full="Full"
      data-unavailable="Unavailable"
      data-offline="Offline"
      data-copied="Copied"
      data-select="Select"></p>
  </details>
`;

test("builtinSyncAdapter satisfies v1 contract and round-trips journals", async () => {
  assert.equal(builtinSyncAdapter.version, 1);
  const code = await builtinSyncAdapter.newCode();
  assert.equal(builtinSyncAdapter.isValidCode(code), true);
  assert.equal(builtinSyncAdapter.isValidCode("short"), false);
  const session = await builtinSyncAdapter.openCode(code);
  const journal: Journal = new Map([[key("geometry", "place"), [42, "desk", "chapter-1"]]]);
  const sealed = await builtinSyncAdapter.seal(session, journal);
  assert.deepEqual(await builtinSyncAdapter.unseal(session, sealed), journal);
});

test("loadSyncAdapter returns built-in v1 when unset, blocks cross-origin URLs, and loads valid same-origin modules", async (ctx) => {
  openPage(ctx, "", "https://example.org/read/");
  assert.equal(await loadSyncAdapter(""), builtinSyncAdapter);
  assert.equal(await loadSyncAdapter(undefined), builtinSyncAdapter);
  await assert.rejects(
    loadSyncAdapter("https://evil.example/adapter.js"),
    /must be on this origin/,
  );
  await assert.rejects(
    loadSyncAdapter("//evil.example/adapter.js"),
    /must be on this origin/,
  );

  const loadedUrls: string[] = [];
  const { adapter } = createMockV2Adapter();
  const fromFactory = await loadSyncAdapter("/js/reader-sync-v2.js", async (url) => {
    loadedUrls.push(url);
    return { createAdapter: () => adapter };
  });
  assert.equal(fromFactory, adapter);
  assert.deepEqual(loadedUrls, ["https://example.org/js/reader-sync-v2.js"]);

  const fromDefault = await loadSyncAdapter("/js/default-v2.js", async () => ({ default: adapter }));
  assert.equal(fromDefault, adapter);

  await assert.rejects(
    loadSyncAdapter("/js/broken.js", async () => ({ default: { version: 2 } })),
    /Invalid reader sync adapter/,
  );
});

test("v2 adapter supports epoch rotation on device revocation, recovery phrase restore, and SAS verification", async (ctx) => {
  const { db, serve } = memoryServer();
  ctx.after(() => db.close());
  const { adapter } = createMockV2Adapter();

  const laptopStore = memoryStore();
  const phoneStore = memoryStore();
  const recoveredStore = memoryStore();
  const place = JSON.stringify({ chapter: "ch1", offset: 12, share: 0.1, at: 100, words: "euclid" });
  laptopStore.setItem("hf-book:geometry", place);

  const laptop = devices(endpoint, ["geometry"], laptopStore, () => {}, serve, adapter);
  const phone = devices(endpoint, ["geometry"], phoneStore, () => {}, serve, adapter);

  await laptop.start();
  const initialCode = laptop.code()!;
  assert.match(initialCode, /^v2\.vault\d+\.e1\.dev-/);
  const phoneCode = initialCode.replace(/dev-\d+-a$/, (m) => m.replace("-a", "-b"));
  await phone.exchange(phoneCode);
  assert.deepEqual(JSON.parse(phoneStore.getItem("hf-book:geometry")!), JSON.parse(place));

  const rosterBefore = await laptop.listDevices();
  assert.equal(rosterBefore.length, 2);
  const phoneEntry = rosterBefore.find((entry) => !entry.current)!;

  // SAS pairing offer + verification
  const offer = await laptop.createPairingOffer("Tablet");
  const pending = await laptop.approvePairingOffer(offer.payload);
  assert.match(pending.sas, /^\d{6}$/);
  await assert.rejects(pending.confirm("000000"), /SAS mismatch/);
  await pending.confirm(pending.sas);
  assert.equal((await laptop.listDevices()).length, 3);

  // Revoke phone: rotates epoch to e2 and removes the old epoch-1 ciphertext from the server.
  await laptop.revokeDevice(phoneEntry.id);
  const rotatedCode = laptop.code()!;
  assert.match(rotatedCode, /\.e2\./);
  assert.equal((await laptop.listDevices()).some((entry) => entry.id === phoneEntry.id), false);
  await assert.rejects(phone.exchange(), Gone);

  // Export 24-word recovery phrase and restore on a fresh device at the new epoch.
  const phrase = await laptop.exportRecoveryPhrase();
  assert.equal(phrase.split(" ").length, 24);
  const recovered = devices(endpoint, ["geometry"], recoveredStore, () => {}, serve, adapter);
  await recovered.recoverFromPhrase(phrase);
  assert.deepEqual(JSON.parse(recoveredStore.getItem("hf-book:geometry")!), JSON.parse(place));
  const badRecover = devices(endpoint, ["geometry"], memoryStore(), () => {}, serve, adapter);
  await assert.rejects(badRecover.recoverFromPhrase("wrong words"), Gone);
});

test("DOM panel keeps v2 sections hidden under built-in v1 adapter and exposes them under a v2 adapter", async (ctx) => {
  const { db, serve } = memoryServer();
  ctx.after(() => db.close());

  // 1. Default v1 adapter: all v2 controls stay hidden before and after Start.
  openPage(ctx, PANEL_HTML, "https://example.org/read/");
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(window, "crypto", { value: globalThis.crypto, configurable: true });
  const v1Panel = find<HTMLDetailsElement>("[data-pair]");
  await mountSyncPanel(v1Panel, { request: serve });
  assert.equal(v1Panel.hidden, false);
  assert.equal(find("[data-pair-v2-recover]").hidden, true);
  assert.equal(find("[data-pair-v2-devices]").hidden, true);
  assert.equal(find("[data-pair-v2-recovery]").hidden, true);
  assert.equal(find("[data-pair-v2-sas]").hidden, true);
  click(find("[data-pair-start]"));
  await until(() => find("[data-pair-status]").textContent === "Up to date");
  assert.equal(find("[data-pair-v2-devices]").hidden, true);
  assert.equal(find("[data-pair-v2-recovery]").hidden, true);
  assert.equal(find("[data-pair-v2-sas]").hidden, true);

  // 2. Custom v2 adapter: shows recover before Start, then devices/SAS/recovery after Start.
  openPage(ctx, PANEL_HTML, "https://example.org/read/");
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(window, "crypto", { value: globalThis.crypto, configurable: true });
  const { adapter } = createMockV2Adapter();
  const v2Panel = find<HTMLDetailsElement>("[data-pair]");
  await mountSyncPanel(v2Panel, { adapter, request: serve });
  assert.equal(find("[data-pair-v2-recover]").hidden, false);
  assert.equal(find("[data-pair-v2-devices]").hidden, true);

  click(find("[data-pair-start]"));
  await until(() => find("[data-pair-status]").textContent === "Up to date");
  await until(() => v2Panel.querySelectorAll(".reader-pair__device").length === 2);
  assert.equal(find("[data-pair-v2-recover]").hidden, true);
  assert.equal(find("[data-pair-v2-devices]").hidden, false);
  assert.equal(find("[data-pair-v2-recovery]").hidden, false);
  assert.equal(find("[data-pair-v2-sas]").hidden, false);

  // Reveal recovery phrase
  const showRecovery = find<HTMLButtonElement>("[data-pair-recovery-show]");
  const phraseArea = find<HTMLTextAreaElement>("[data-pair-recovery-phrase]");
  click(showRecovery);
  await until(() => !phraseArea.hidden && phraseArea.value.split(" ").length === 24);
  assert.equal(showRecovery.getAttribute("aria-expanded"), "true");

  // SAS verification: wrong digits rejected, right digits approved
  find<HTMLInputElement>("[data-pair-sas-offer]").value = "offer:99:Desk";
  click(find("[data-pair-sas-start]"));
  await until(() => !find("[data-pair-sas-pending]").hidden);
  const digits = find("[data-pair-sas-digits]").textContent!;
  assert.match(digits, /^\d{6}$/);
  find<HTMLInputElement>("[data-pair-sas-input]").value = "000000";
  click(find("[data-pair-sas-confirm]"));
  await until(() => find("[data-pair-status]").textContent === "Digits did not match");
  find<HTMLInputElement>("[data-pair-sas-input]").value = digits;
  click(find("[data-pair-sas-confirm]"));
  await until(() => find("[data-pair-status]").textContent === "Device approved");
  await until(() => v2Panel.querySelectorAll(".reader-pair__device").length === 3);

  // Revoke a secondary device and verify status + updated roster
  const revokeBtn = v2Panel.querySelector<HTMLButtonElement>("[data-pair-revoke]");
  assert.ok(revokeBtn);
  click(revokeBtn);
  await until(() => find("[data-pair-status]").textContent === "Device revoked and rotated");
  await settle();
  await until(() => v2Panel.querySelectorAll(".reader-pair__device").length === 2);
});

test("v2 adapter syncs article:* marks alongside /read/ books and propagates deletion tombstones", async (ctx) => {
  const { db, serve } = memoryServer();
  ctx.after(() => db.close());
  const { adapter } = createMockV2Adapter();

  const iterableStore = (): Local & Pick<Storage, "length" | "key"> & { values: Map<string, string> } => {
    const values = new Map<string, string>();
    return {
      values,
      get length() {
        return values.size;
      },
      key: (index) => [...values.keys()][index] ?? null,
      getItem: (name) => values.get(name) ?? null,
      setItem: (name, value) => {
        values.set(name, value);
      },
      removeItem: (name) => {
        values.delete(name);
      },
    };
  };

  const laptopStore = iterableStore();
  const phoneStore = iterableStore();
  laptopStore.setItem(
    "hf-marks:article:/posts/neb",
    JSON.stringify({
      marks: [
        {
          at: 1000,
          id: "neb-hl-1",
          kind: "words",
          chapter: "article",
          offset: 10,
          words: "saddle point",
          note: "Check climbing image",
          color: "blue",
        },
      ],
    }),
  );

  const laptop = devices(endpoint, ["geometry"], laptopStore, () => {}, serve, adapter);
  const phone = devices(endpoint, ["geometry"], phoneStore, () => {}, serve, adapter);
  await laptop.start();
  const phoneCode = laptop.code()!.replace(/dev-\d+-a$/, (m) => m.replace("-a", "-b"));
  await phone.exchange(phoneCode);

  const synced = JSON.parse(phoneStore.getItem("hf-marks:article:/posts/neb")!) as {
    marks: Array<{ id: string; note: string; color: string }>;
  };
  assert.equal(synced.marks.length, 1);
  assert.equal(synced.marks[0]!.note, "Check climbing image");
  assert.equal(synced.marks[0]!.color, "blue");

  // Delete on laptop and verify tombstone propagates to phone.
  laptopStore.setItem("hf-marks:article:/posts/neb", JSON.stringify({ marks: [], deleted: { "neb-hl-1": 2000 } }));
  await laptop.exchange();
  await phone.exchange();
  const afterDelete = JSON.parse(phoneStore.getItem("hf-marks:article:/posts/neb")!) as {
    marks: unknown[];
    deleted?: Record<string, number>;
  };
  assert.deepEqual(afterDelete.marks, []);
  assert.ok((afterDelete.deleted?.["neb-hl-1"] ?? 0) > 0);
});
