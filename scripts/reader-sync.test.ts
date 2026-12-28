import assert from "node:assert/strict";
import test from "node:test";

import { items, key, merge, readJournal, record, writeJournal, type Journal, type Page } from "../assets/js/lib/reader/sync-state.ts";

const book = "algebra";
const mark = key(book, "mark", "highlight");
const note = key(book, "note", "highlight");
const color = key(book, "color", "highlight");
const card = key(book, "card", "question");
const review = key(book, "review", "question");
const place = key(book, "place");
const names = [mark, note, color, card, review, place];

function onDevice(journal: Journal, change: (page: Page) => void, at: number, device: string): Journal {
  const page: Page = new Map();
  for (const [name, [when, , value]] of journal) {
    if (value !== null) page.set(name, { value, when });
  }
  change(page);
  return record(journal, new Map([[book, page]]), device, at);
}

const initial = onDevice(new Map(), (page) => {
  for (const name of names) page.set(name, { value: "original", when: 10 });
}, 11, "desk");

test("reviewing a card and editing it offline keep both changes, as do a note and a change of colour", () => {
  const phone = onDevice(initial, (page) => {
    page.set(note, { value: "check the sign", when: 27 });
    page.set(review, { value: "again", when: 27 });
  }, 28, "phone");
  const tablet = onDevice(initial, (page) => {
    page.set(color, { value: "green", when: 28 });
    page.set(card, { value: "why?", when: 28 });
  }, 28, "tablet");
  const both = merge(phone, tablet);
  assert.equal(both.get(review)?.[2], "again");
  assert.equal(both.get(card)?.[2], "why?");
  assert.equal(both.get(color)?.[2], "green");
  assert.equal(both.get(note)?.[2], "check the sign");
  const gone = onDevice(initial, (page) => {
    page.delete(mark);
    page.delete(note);
    page.delete(color);
  }, 24, "desk");
  const merged = merge(both, gone);
  assert.deepEqual(items(merged, book, "mark"), []);
  assert.deepEqual(items(merged, book, "card"), ["question"]);
  assert.deepEqual(merge(merged, initial), merged);
  assert.deepEqual(record(merged, new Map(), "desk", 30), merged, "a missing book is not a deletion");
});

test("reading data round trips exactly, including a deletion and an id with punctuation", () => {
  const current: Journal = new Map(initial);
  current.set(key("a/b", "card", "x:y"), [15, "phone", null]);
  assert.deepEqual(readJournal(writeJournal(current)), current);
  for (const bad of [
    {}, [], [2], [1, ["localStorage", 1, "one", "x"]], [1, [mark, -5, "one", "x"]],
    [1, [card, 1, "a", "x"], [card, 2, "b", "y"]], [1, [key(book, "place", "odd"), 1, "a", null]],
    [1, [mark, 1, "", "x"]], [1, [review, 1, "one", { outside: true }]],
  ]) assert.throws(() => readJournal(JSON.stringify(bad)));
});

test("three devices converge after 10000 rounds of edits, disconnections and out-of-order replies", () => {
  // Fixed seed so a failed round is reproducible. The exchanges use the same wire format as the reader.
  let seed = 99412;
  const draw = (size: number): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * size);
  };
  let server = initial;
  const devices = [initial, initial, initial];
  let delayed = initial;
  const changed = new Set<string>();
  let lost = 0;
  for (let round = 0; round < 10_000; round++) {
    const who = draw(3);
    const name = names[draw(names.length)]!;
    const when = 11 + Math.floor(round / 4);
    const remove = draw(7) === 0;
    const current = devices[who]!;
    const edited = onDevice(current, (page) => {
      if (remove) page.delete(name);
      else page.set(name, { value: String(round), when });
    }, when, String(who));
    changed.add(name);
    if (draw(5) === 0) delayed = devices[draw(3)]!;
    if (draw(4) === 0) {
      devices[who] = edited;
      lost++;
    } else {
      server = readJournal(writeJournal(merge(server, edited)));
      devices[who] = merge(edited, draw(3) === 0 ? delayed : server);
    }
    const [a, b, c] = [devices[0]!, devices[1]!, devices[2]!];
    const forward = merge(merge(a, b), merge(c, server));
    const reverse = merge(merge(server, c), merge(b, a));
    assert.equal(writeJournal(forward), writeJournal(reverse), "round " + round);
    assert.deepEqual(merge(forward, forward), forward);
    assert.deepEqual(merge(forward, delayed), forward);
  }
  assert.ok(lost > 0 && lost < 10_000);
  assert.equal(changed.size, names.length);
  for (const device of devices) server = merge(server, device);
  for (const device of devices) assert.deepEqual(merge(device, readJournal(writeJournal(server))), server);
});
