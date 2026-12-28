// An exchange runs while the reader can still edit a book. Read the local edits again before applying a reply.
import { apply, entries, prepare } from "./sync-books.ts";
import { merge, readJournal, record, writeJournal, type Journal } from "./sync-state.ts";
import { Changed, Gone, newCode, openCode, remote, type Copy } from "./sync-wire.ts";

export type Local = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const PAIRED = "hf-reader-pair";
const LAST = "hf-reader-journal";

export function devices(
  endpoint: URL, books: readonly string[], store: Local, notify: (keys: readonly string[]) => void,
  request: typeof fetch = fetch,
) {
  const id = crypto.randomUUID();
  // A 304 may reuse only a revision for this pairing. Nothing else needs to be written to localStorage.
  let last: (Copy & { secret: string }) | null = null;
  const code = () => store.getItem(PAIRED);
  const snapshot = (before: Journal) => record(before, entries(books, store), id, Date.now());
  const check = (expected: string | null, previous: string | null): void => {
    if (code() !== expected || store.getItem(LAST) !== previous) throw new Changed();
  };

  function accept(merged: Journal, secret: string, current: string | null): void {
    const update = prepare(books, merged, store);
    const names = [...update.keys()];
    const saved = writeJournal(merged);
    if (saved !== current) update.set(LAST, saved);
    if (code() === null) update.set(PAIRED, secret);
    apply(update, store);
    if (names.length) notify(names);
  }

  async function start(): Promise<void> {
    check(null, null);
    const secret = newCode();
    const site = remote(endpoint, await openCode(secret), request);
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
    const site = remote(endpoint, await openCode(secret), request);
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
    const site = remote(endpoint, await openCode(secret), request);
    try {
      const copy = await site.load();
      if (copy && code() === secret) await site.remove(copy.revision);
    } catch (error) {
      if (!(error instanceof Gone)) throw error;
    }
    if (code() === secret) leave();
  }

  return { code, exchange, start, leave, remove };
}
