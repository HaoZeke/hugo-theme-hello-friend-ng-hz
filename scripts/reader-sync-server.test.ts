import assert from "node:assert/strict";
import test from "node:test";

import { devices, type Local } from "../assets/js/lib/reader/sync-client.ts";
import {
  Changed, Gone, isStrongETag, newCode, openCode, remote, resolveSyncEndpoint, seal, unseal,
} from "../assets/js/lib/reader/sync-wire.ts";
import { key, merge, type Journal } from "../assets/js/lib/reader/sync-state.ts";
import { readingData } from "../services/reader-sync/server.ts";
import { readerStore } from "./test-support/reader-db.ts";

const endpoint = new URL("https://example.org/api/reading");
const location = key("geometry", "place");
const annotation = key("geometry", "note", "uuid");
const original: Journal = new Map([[location, [1, "desktop", "Euclid, book III, proposition 11"]]]);

function memory() {
  const { db, binding } = readerStore();
  const calls: Request[] = [];
  const serve: typeof fetch = async (address, options) => {
    const request = new Request(address, options);
    calls.push(request);
    const result = await readingData(request, binding, 2);
    assert.equal(result.headers.get("Cache-Control"), "private, no-store");
    assert.equal(result.headers.get("Set-Cookie"), null);
    return result;
  };
  return { db, serve, calls };
}

test("the pairing code never travels and a stored row has no title, note or place", async (t) => {
  const { db, serve, calls } = memory();
  t.after(() => db.close());
  const code = newCode();
  const pair = await openCode(code);
  assert.notEqual(code, pair.credential);
  assert.equal(pair.key.extractable, false);
  assert.deepEqual(await unseal(await openCode(code), await seal(pair, original)), original);
  for (const bad of ["", code + "=", code.slice(1), "not a code"]) await assert.rejects(openCode(bad));
  const stored = remote(endpoint, pair, serve);
  const data: Journal = new Map(original).set(annotation, [2, "tablet", "Compare circumscribed circles"]);
  await stored.create(data);
  const row = db.prepare("SELECT * FROM reading").get()!;
  assert.deepEqual(Object.keys(row), ["id", "revision", "content", "expires"]);
  assert.notEqual(row.id, pair.credential);
  const cipher = Uint8Array.from(row.content as Uint8Array);
  assert.equal(cipher.byteLength, 4096);
  const seen = JSON.stringify([row.id, row.revision, calls[0]!.url, [...calls[0]!.headers]]) + new TextDecoder().decode(cipher);
  for (const value of [code, "geometry", "Euclid", "proposition", "circumscribed", "desktop", "tablet"]) {
    assert.ok(!seen.includes(value));
  }
  assert.notDeepEqual(await seal(pair, data), cipher.buffer);
  await assert.rejects(unseal(await openCode(newCode()), cipher.buffer));
  cipher[99] = cipher[99]! ^ 1;
  await assert.rejects(unseal(pair, cipher.buffer));
  await assert.rejects(seal(pair, new Map([[annotation, [1, "m", "z".repeat(1024 * 1024)]]])), RangeError);
  assert.equal(calls[0]!.credentials, "omit");
  assert.equal(calls[0]!.referrerPolicy, "no-referrer");
  assert.equal(calls[0]!.redirect, "error");
});

test("stale writes and stale deletes keep the newer revision, and a removed copy stays removed", async (t) => {
  const { db, serve } = memory();
  t.after(() => db.close());
  const code = newCode();
  const one = remote(endpoint, await openCode(code), serve);
  const two = remote(endpoint, await openCode(code), serve);
  const first = await one.create(original);
  await assert.rejects(one.create(new Map()));
  assert.deepEqual(await two.load(), { revision: first, journal: original });
  assert.equal(await two.load(first), null);
  const withNote: Journal = new Map(original).set(annotation, [23, "desk", "Check equation 8."]);
  const further: Journal = new Map([[location, [25, "phone", "p. 82"]]]);
  const second = await one.save({ journal: withNote, revision: first });
  await assert.rejects(two.save({ journal: further, revision: first }), Changed);
  await assert.rejects(two.remove(first), Changed);
  const current = (await two.load(first))!;
  assert.equal(current.revision, second);
  const final = await two.save({ journal: merge(further, current.journal), revision: second });
  assert.deepEqual((await one.load())!.journal, new Map(further).set(annotation, withNote.get(annotation)!));
  await one.remove(final);
  await assert.rejects(two.load(), Gone);
  await assert.rejects(two.save({ revision: final, journal: further }), Changed);
  assert.equal(db.prepare("SELECT count(*) AS n FROM reading").get()?.n, 0);
});

test("only a bounded record on the site can be created, and an expired record cannot be read", async (t) => {
  const { db, serve } = memory();
  t.after(() => db.close());
  const pair = await openCode(newCode());
  const headers = { Authorization: "Bearer " + pair.credential, "Content-Type": "application/octet-stream" };
  assert.equal((await serve(endpoint)).status, 401);
  assert.equal((await serve(endpoint, { headers: { ...headers, Origin: "https://another.example" } })).status, 403);
  assert.equal((await serve(endpoint, { headers, method: "PUT" })).status, 428);
  assert.equal((await serve(endpoint, { headers, method: "POST", body: new Uint8Array(3) })).status, 413);
  assert.equal((await serve(endpoint, { headers, method: "POST", body: new Uint8Array(1_048_577) })).status, 413);
  const stored = remote(endpoint, pair, serve);
  const old = await stored.create(original);
  await remote(endpoint, await openCode(newCode()), serve).create(original);
  const extra = remote(endpoint, await openCode(newCode()), serve);
  await assert.rejects(extra.create(original));
  db.exec("UPDATE reading SET expires = 1");
  await assert.rejects(stored.load(old), Gone);
  await assert.rejects(stored.save({ revision: old, journal: original }), Changed);
  await extra.create(original);
  assert.equal(db.prepare("SELECT count(*) AS n FROM reading").get()?.n, 1);
});

function device(): Local & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
}

test("pair three devices, reconcile simultaneous changes and preserve a local export date", async (t) => {
  const { db, serve } = memory();
  t.after(() => db.close());
  const desk = device();
  const phone = device();
  const tablet = device();
  const changed: string[] = [];
  const connect = (store: Local, send = serve) => devices(endpoint, ["geometry"], store, (keys) => changed.push(...keys), send);
  const one = connect(desk);
  const two = connect(phone);
  const three = connect(tablet);
  const place = { chapter: "ellipses", share: 0.25, offset: 48, at: 100, words: "tangent" };
  const mark = { at: 100, chapter: "locus", offset: 123, kind: "words", note: "draw this", words: "normal" };
  const question = { book: "geometry", at: 101, front: "What?", back: "An ellipse." };
  const marks = "hf-marks:geometry";
  const deck = "hf-cards:geometry";
  desk.setItem(marks, JSON.stringify({ filed: 120, marks: [mark] }));
  desk.setItem("hf-book:geometry", JSON.stringify(place));
  desk.setItem("hf-book:unlisted", JSON.stringify(place));
  desk.setItem("hf-theme", "dark");
  phone.setItem(deck, JSON.stringify({ filed: 115, cards: [question] }));
  await one.start();
  await two.exchange(one.code()!);
  await three.exchange(one.code()!);
  assert.equal(phone.getItem("hf-book:geometry"), desk.getItem("hf-book:geometry"));
  assert.equal(tablet.getItem("hf-book:unlisted"), null);
  assert.equal(tablet.getItem("hf-theme"), null);
  assert.ok(changed.includes(deck) && changed.includes(marks));
  await one.exchange();
  const local = (store: Local, name: string) => JSON.parse(store.getItem(name)!);
  const modify = (store: Local, value: object) => store.setItem(marks, JSON.stringify({
    marks: [{ ...local(store, marks).marks[0], ...value }], filed: local(store, marks).filed,
  }));
  modify(desk, { note: "check the second line", changed: 201 });
  modify(phone, { color: "green", changed: 205 });
  tablet.setItem("hf-book:geometry", JSON.stringify({ ...place, offset: 357, at: 210 }));
  await Promise.all([one.exchange(), two.exchange(), three.exchange()]);
  await Promise.all([three.exchange(), one.exchange(), two.exchange()]);
  for (const store of [desk, phone, tablet]) {
    const [highlight] = local(store, marks).marks;
    assert.equal(highlight.note, "check the second line");
    assert.equal(highlight.color, "green");
    assert.equal(local(store, "hf-book:geometry").offset, 357);
    assert.equal(local(store, deck).cards[0].front, "What?");
  }
  assert.equal(local(desk, marks).filed, 120);
  assert.equal(local(phone, deck).filed, 115);
  assert.equal(local(tablet, marks).filed, undefined);
  desk.setItem(marks, JSON.stringify({ marks: [], filed: 120 }));
  await one.exchange();
  await two.exchange();
  await three.exchange();
  assert.deepEqual(local(tablet, marks).marks, []);
  const saved = phone.getItem(deck);
  two.leave();
  assert.equal(two.code(), null);
  assert.equal(phone.getItem(deck), saved);
  await one.remove();
  await assert.rejects(three.exchange(), Gone);
  three.leave();
  assert.equal(tablet.getItem("hf-book:geometry"), desk.getItem("hf-book:geometry"));
});

test("a failed storage write rolls back the whole import, and a note made during transfer survives", async (t) => {
  const { db, serve } = memory();
  t.after(() => db.close());
  const desktop = device();
  const mobile = device();
  const silent = () => {};
  const name = "hf-marks:geometry";
  const initial = { at: 10, chapter: "start", offset: 3, kind: "words", words: "circle", note: "draft" };
  desktop.setItem(name, JSON.stringify({ marks: [initial] }));
  const author = devices(endpoint, ["geometry"], desktop, silent, serve);
  await author.start();
  const failed = devices(endpoint, ["geometry"], {
    ...mobile,
    setItem(key, value) {
      if (key === "hf-reader-pair") throw new Error("storage full");
      mobile.setItem(key, value);
    },
  }, silent, serve);
  await assert.rejects(failed.exchange(author.code()!), /storage full/);
  assert.equal(mobile.values.size, 0);
  const second = devices(endpoint, ["geometry"], mobile, silent, serve);
  await second.exchange(author.code()!);
  const edit = (note: string, changed: number) => mobile.setItem(name, JSON.stringify({ marks: [{ ...initial, note, changed }] }));
  edit("middle", 20);
  const during = devices(endpoint, ["geometry"], mobile, silent, async (url, options) => {
    const reply = await serve(url, options);
    if (options?.method === "PUT") edit("latest", 23);
    return reply;
  });
  await during.exchange();
  await second.exchange();
  await author.exchange();
  assert.equal(JSON.parse(desktop.getItem(name)!).marks[0].note, "latest");
});


test("a poll reuses only ciphertext already opened for this pairing", async (t) => {
  const { db, serve, calls } = memory();
  t.after(() => db.close());
  const recorded: [number, number][] = [];
  const observe: typeof fetch = async (url, init) => {
    const response = await serve(url, init);
    recorded.push([response.status, (await response.clone().arrayBuffer()).byteLength]);
    return response;
  };
  const first = device();
  const second = device();
  const a = devices(endpoint, ["geometry"], first, () => {}, observe);
  const b = devices(endpoint, ["geometry"], second, () => {}, observe);
  await a.start();
  await a.exchange();
  assert.deepEqual(recorded.at(-1), [304, 0]);
  const old = calls.at(-1)!.headers.get("If-None-Match");
  assert.ok(old);
  await b.exchange(a.code()!);
  assert.deepEqual(recorded.at(-1), [200, 4096]);
  const position = "hf-book:geometry";
  second.setItem(position, JSON.stringify({ chapter: "c", offset: 14, share: 0.2, at: 120, words: "curve" }));
  await b.exchange();
  assert.deepEqual(recorded.slice(-2), [[304, 0], [204, 0]]);
  await a.exchange();
  assert.deepEqual(recorded.at(-1), [200, 4096]);
  assert.equal(first.getItem(position), second.getItem(position));
  await a.exchange();
  assert.deepEqual(recorded.at(-1), [304, 0]);
  assert.notEqual(calls.at(-1)!.headers.get("If-None-Match"), old);
  a.leave();
  await a.start();
  await a.exchange();
  assert.deepEqual(recorded.at(-1), [304, 0]);
  assert.notEqual(a.code(), b.code());
});

test("strong RFC 9110 ETags, 409 conflicts, and explicit HTTPS endpoints are supported", async () => {
  for (const good of [
    '"550e8400-e29b-41d4-a716-446655440000"',
    '"d41d8cd98f00b204e9800998ecf8427e"',
    '"d41d8cd98f00b204e9800998ecf8427e-2"',
    '"' + "a".repeat(64) + '"',
    '"rev_2026-12-29T10:00:00Z"',
  ]) {
    assert.equal(isStrongETag(good), true, good);
  }
  for (const bad of [
    null, "", '""', 'W/"abc"', 'w/"abc"', "unquoted", '"has space"', '"has"quote"', '"' + "a".repeat(129) + '"',
  ]) {
    assert.equal(isStrongETag(bad), false, String(bad));
  }

  assert.equal(
    resolveSyncEndpoint("/api/reading", "https://example.org/read/")?.href,
    "https://example.org/api/reading",
  );
  assert.equal(
    resolveSyncEndpoint("/api/reading", "http://127.0.0.1:1313/read/")?.href,
    "http://127.0.0.1:1313/api/reading",
  );
  assert.equal(
    resolveSyncEndpoint("https://sync.example.org/api/reading", "https://example.org/read/")?.href,
    "https://sync.example.org/api/reading",
  );
  for (const bad of [
    "http://sync.example.org/api/reading",
    "https://user:pass@sync.example.org/api/reading",
    "https://sync.example.org/api/reading?foo=1",
    "https://sync.example.org/api/reading#frag",
    "javascript:alert(1)",
    "",
  ]) {
    assert.equal(resolveSyncEndpoint(bad, "https://example.org/read/"), null, bad);
  }

  const pair = await openCode(newCode());
  const blake3Tag = '"' + "9f".repeat(32) + '"';
  const sealed = await seal(pair, original);
  let step = 0;
  const backend: typeof fetch = async (_url, init) => {
    step++;
    if (init?.method === "POST" && step === 1) {
      return new Response(null, { status: 201, headers: { ETag: blake3Tag } });
    }
    if (init?.method === "POST" && step === 2) {
      return new Response(null, { status: 409 });
    }
    if (init?.method === "GET") {
      return new Response(sealed, { status: 200, headers: { ETag: blake3Tag } });
    }
    return new Response(null, { status: 204, headers: { ETag: 'W/"weak-must-fail"' } });
  };
  const client = remote(new URL("https://sync.example.org/api/reading"), pair, backend);
  assert.equal(await client.create(original), blake3Tag);
  await assert.rejects(client.create(original), Changed);
  const loaded = await client.load();
  assert.equal(loaded?.revision, blake3Tag);
  assert.deepEqual(loaded?.journal, original);
  await assert.rejects(client.save({ revision: blake3Tag, journal: original }), /Missing reading revision/);
});
