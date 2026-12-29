// An exchange runs while the reader can still edit a book. Read the local edits again before applying a reply.
import {
  builtinSyncAdapter,
  type ReaderSyncAdapter,
  type SyncDeviceInfo,
  type SyncPairingOffer,
  type SyncPendingVerification,
  type SyncSession,
} from "./sync-adapter.ts";
import { apply, entries, prepare } from "./sync-books.ts";
import { type Journal, merge, readJournal, record, writeJournal } from "./sync-state.ts";
import { Changed, type Copy, Gone, remote } from "./sync-wire.ts";

export type Local = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const PAIRED = "hf-reader-pair";
const LAST = "hf-reader-journal";

export function devices(
  endpoint: URL,
  books: readonly string[],
  store: Local,
  notify: (keys: readonly string[]) => void,
  request: typeof fetch = fetch,
  adapter: ReaderSyncAdapter = builtinSyncAdapter,
) {
  const id = crypto.randomUUID();
  // A 304 may reuse only a revision for this pairing. Nothing else needs to be written to localStorage.
  let last: (Copy & { secret: string }) | null = null;
  const code = () => store.getItem(PAIRED);
  const snapshot = (before: Journal) => record(before, entries(books, store), id, Date.now());
  const check = (expected: string | null, previous: string | null): void => {
    if (code() !== expected || store.getItem(LAST) !== previous) throw new Changed();
  };
  const openSite = async (secret: string): Promise<{ session: SyncSession; site: ReturnType<typeof remote<SyncSession>> }> => {
    const session = await adapter.openCode(secret);
    return { session, site: remote(endpoint, session, request, adapter) };
  };

  function accept(merged: Journal, secret: string, current: string | null): void {
    const update = prepare(books, merged, store);
    const names = [...update.keys()];
    const saved = writeJournal(merged);
    if (saved !== current) update.set(LAST, saved);
    if (code() !== secret) update.set(PAIRED, secret);
    apply(update, store);
    if (names.length) notify(names);
  }

  async function start(): Promise<void> {
    check(null, null);
    const secret = await adapter.newCode();
    const { site } = await openSite(secret);
    const local = snapshot(new Map());
    const created = await site.create(local);
    try {
      check(null, null);
      accept(snapshot(local), secret, null);
      last = { secret, journal: local, revision: created };
    } catch (error) {
      await site.remove(created);
      throw error;
    }
  }

  async function exchange(invitation?: string): Promise<void> {
    const expected = invitation === undefined ? code() : null;
    const secret = invitation ?? expected;
    if (!secret) throw new Gone();
    const { site } = await openSite(secret);
    const previous = store.getItem(LAST);
    if (invitation !== undefined && previous !== null) throw new Changed();
    const initial = previous === null ? new Map() : readJournal(previous);
    for (let attempt = 0; attempt < 4; attempt++) {
      check(expected, previous);
      const known = last?.secret === secret ? last : null;
      const copy = (await site.load(known?.revision)) ?? known;
      if (!copy) throw new Gone();
      check(expected, previous);
      const local = snapshot(initial);
      const merged = merge(local, copy.journal);
      let revision = copy.revision;
      if (writeJournal(merged) !== writeJournal(copy.journal)) {
        try {
          revision = await site.save({ revision, journal: merged });
        } catch (error) {
          if (error instanceof Changed) continue;
          throw error;
        }
        check(expected, previous);
      }
      accept(merge(merged, snapshot(local)), secret, previous);
      last = { secret, journal: merged, revision };
      return;
    }
    throw new Changed();
  }

  function leave(): void {
    apply(new Map([[PAIRED, null], [LAST, null]]), store);
    last = null;
  }

  async function remove(): Promise<void> {
    const secret = code();
    if (!secret) return;
    const { site } = await openSite(secret);
    try {
      const copy = await site.load();
      if (copy && code() === secret) await site.remove(copy.revision);
    } catch (error) {
      if (!(error instanceof Gone)) throw error;
    }
    if (code() === secret) leave();
  }

  async function listDevices(): Promise<SyncDeviceInfo[]> {
    if (!adapter.listDevices) return [];
    const secret = code();
    if (!secret) return [];
    const session = await adapter.openCode(secret);
    return adapter.listDevices(session);
  }

  /** Revokes a device via the v2 adapter, rotates the epoch, and re-seals the remote journal. */
  async function revokeDevice(deviceId: string): Promise<void> {
    if (!adapter.revokeDevice) throw new Error("Device revocation is not supported by this sync adapter");
    const secret = code();
    if (!secret) throw new Gone();
    const { session, site: oldSite } = await openSite(secret);
    const previous = store.getItem(LAST);
    const initial = previous === null ? new Map() : readJournal(previous);
    const copy = await oldSite.load();
    const merged = copy ? merge(snapshot(initial), copy.journal) : snapshot(initial);
    const rotated = await adapter.revokeDevice(session, deviceId);
    const nextSecret = rotated.code ?? secret;
    const rotatedSite = remote(endpoint, rotated.session, request, adapter);
    let revision: string;
    if (rotated.session.credential === session.credential && copy) {
      revision = await rotatedSite.save({ revision: copy.revision, journal: merged });
    } else {
      revision = await rotatedSite.create(merged);
      if (copy) {
        try {
          await oldSite.remove(copy.revision);
        } catch (error) {
          if (!(error instanceof Gone)) throw error;
        }
      }
    }
    accept(merged, nextSecret, previous);
    last = { secret: nextSecret, journal: merged, revision };
  }

  async function exportRecoveryPhrase(): Promise<string> {
    if (!adapter.exportRecoveryPhrase) throw new Error("Recovery phrase export is not supported by this sync adapter");
    const secret = code();
    if (!secret) throw new Gone();
    const session = await adapter.openCode(secret);
    return adapter.exportRecoveryPhrase(session);
  }

  async function recoverFromPhrase(phrase: string): Promise<void> {
    if (!adapter.recoverFromPhrase) throw new Error("Recovery phrase restore is not supported by this sync adapter");
    const restoredCode = await adapter.recoverFromPhrase(phrase);
    await exchange(restoredCode);
  }

  async function createPairingOffer(label?: string): Promise<SyncPairingOffer> {
    if (!adapter.createPairingOffer) throw new Error("Pairing offers are not supported by this sync adapter");
    return adapter.createPairingOffer(label);
  }

  async function approvePairingOffer(offerPayload: string, label?: string): Promise<SyncPendingVerification> {
    if (!adapter.approvePairingOffer) throw new Error("Pairing approval is not supported by this sync adapter");
    const secret = code();
    if (!secret) throw new Gone();
    const session = await adapter.openCode(secret);
    return adapter.approvePairingOffer(session, offerPayload, label);
  }

  return {
    adapter,
    code,
    exchange,
    start,
    leave,
    remove,
    listDevices,
    revokeDevice,
    exportRecoveryPhrase,
    recoverFromPhrase,
    createPairingOffer,
    approvePairingOffer,
  };
}
