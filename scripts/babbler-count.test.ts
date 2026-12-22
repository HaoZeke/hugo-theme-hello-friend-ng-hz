// How many comments a post has, on badges that stay hidden until Babbler has answered.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type {} from "../assets/js/babbler-count.ts";
import { answerFetches, type Fetched } from "./test-support/network.ts";
import { comeBack, find, openPage, settle, textsOf } from "./test-support/page.ts";

const HOST = "https://comments.example.com";
const POSTS = "https://example.com/posts/";

/** A badge as babbler-count.html writes it. */
const badge = (post: string, { host = HOST, site = "my-site" } = {}): string =>
  `<span class="babbler-count" data-babbler-count data-site="${site}" data-host="${host}"
    data-url="${POSTS}${post}" hidden></span>`;

/** What Babbler answers for a post: a number of comments, or an error status. */
type Answers = Record<string, number | Response | Promise<Response>>;

const postOf = (address: string): string => new URL(address).searchParams.get("url")?.replace(POSTS, "") ?? "";

/** Opens a page with badges. Returns the requests for their numbers. */
async function open(t: TestContext, badges: string[], answers: Answers, isOnline = true): Promise<Fetched[]> {
  const page = openPage(
    t,
    `<main>${badges.join("")}</main><script data-babbler-host="${HOST}" data-babbler-site="my-site"></script>`,
  );
  Object.defineProperty(document, "currentScript", { value: find("script") });
  setOnline(isOnline);
  const requests = answerFetches(t, ({ href }) => {
    const answer = answers[postOf(href)] ?? new Response("", { status: 503 });
    return typeof answer === "number" ? Response.json({ count: answer }) : answer;
  });
  await page.run("babbler-count.ts");
  await settle();
  return requests;
}

function setOnline(value: boolean): void {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

const shown = (): string[] => textsOf(".babbler-count:not([hidden])");
const postsAsked = (requests: Fetched[]): string[] => requests.map(({ url }) => postOf(url));

test("every badge of a post shows its number, and Babbler is asked once for each post", async (t) => {
  const badges = [badge("one"), badge("one/"), badge("one/?ref=rss#top"), badge("four"), badge("none")];
  const requests = await open(t, badges, { one: 1, four: 4, none: 0 });
  assert.deepEqual(postsAsked(requests), ["one", "four", "none"]);
  assert.deepEqual(shown(), ["1 comment", "1 comment", "1 comment", "4 comments"]);
});

test("Babbler learns neither the reader's cookies nor the page", async (t) => {
  const [request] = await open(t, [badge("one")], { one: 1 });
  assert.equal(request?.url, `${HOST}/api/comments/count?site=my-site&url=https%3A%2F%2Fexample.com%2Fposts%2Fone`);
  assert.equal(request?.init.credentials, "omit");
  assert.equal(request?.init.referrerPolicy, "no-referrer");
});

test("a badge stays open while Babbler cannot be reached, and is filled in later", async (t) => {
  const answers: Answers = {};
  const requests = await open(t, [badge("one")], answers, false);
  assert.equal(requests.length, 0, "Nothing can be asked without a network");

  setOnline(true);
  window.dispatchEvent(new Event("online"));
  await settle();
  assert.equal(requests.length, 1);
  assert.deepEqual(shown(), []);

  answers.one = 1;
  comeBack();
  await settle();
  assert.equal(requests.length, 2);
  assert.deepEqual(shown(), ["1 comment"]);
});

test("a number that is there is not asked for again, and neither is a post that Babbler does not know", async (t) => {
  const unknown = new Response("", { status: 404 });
  const requests = await open(t, [badge("none"), badge("four"), badge("unknown")], { none: 0, four: 4, unknown });
  comeBack();
  window.dispatchEvent(new Event("online"));
  window.babblerHydrateCounts();
  await settle();
  assert.deepEqual(postsAsked(requests), ["none", "four", "unknown"]);
  assert.deepEqual(shown(), ["4 comments"]);
});

test("four numbers are asked for at a time, and none of them twice", async (t) => {
  const answered: ((response: Response) => void)[] = [];
  const answers = Object.fromEntries(
    ["a", "b", "c", "d", "e", "f"].map((post) => [
      post,
      new Promise<Response>((resolve) => {
        answered.push(resolve);
      }),
    ]),
  );
  const requests = await open(t, Object.keys(answers).map((post) => badge(post)), answers);
  window.babblerHydrateCounts();
  await settle();
  assert.deepEqual(postsAsked(requests), ["a", "b", "c", "d"]);

  answered[1]?.(Response.json({ count: 2 }));
  await settle();
  assert.deepEqual(postsAsked(requests), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(shown(), ["2 comments"]);
  for (const answer of answered) answer(Response.json({ count: 1 }));
  await settle();
  assert.equal(shown().length, 6);
});

test("a site can add badges later, also while the number is on its way", async (t) => {
  let answer = (_: Response): void => {};
  const answers: Answers = {
    one: new Promise((resolve) => {
      answer = resolve;
    }),
    four: 4,
  };
  const requests = await open(t, [badge("one")], answers);
  find("main").insertAdjacentHTML("beforeend", badge("one") + badge("four"));
  window.babblerHydrateCounts();
  answer(Response.json({ count: 1 }));
  await settle();
  assert.deepEqual(postsAsked(requests), ["one", "four"]);
  assert.deepEqual(shown(), ["1 comment", "1 comment", "4 comments"]);
});

test("a badge for another service, without HTTPS or without a usable ID is left alone", async (t) => {
  const badges = [
    badge("one", { host: "https://elsewhere.example" }),
    badge("one", { host: "http://comments.example.com" }),
    badge("one", { site: "../admin" }),
    `<span class="babbler-count" data-babbler-count hidden></span>`,
  ];
  assert.equal((await open(t, badges, { one: 1 })).length, 0);
});

test("a badge without a host and an ID belongs to the site's own", async (t) => {
  const requests = await open(t, [badge("one", { host: "", site: "" })], { one: 1 });
  assert.deepEqual(postsAsked(requests), ["one"]);
  assert.deepEqual(shown(), ["1 comment"]);
});
