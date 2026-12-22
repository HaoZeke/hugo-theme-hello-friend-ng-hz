// Requests to addresses that other people chose. They must not reach this machine or its network,
// and a server must not be able to hold a script up.

import assert from "node:assert/strict";
import { once } from "node:events";
import { type RequestListener, createServer } from "node:http";
import { type Server, getDefaultAutoSelectFamily, isIP, isIPv4, setDefaultAutoSelectFamily } from "node:net";
import { text } from "node:stream/consumers";
import { type TestContext, test } from "node:test";
import { createServer as createTlsServer } from "node:tls";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { type PinnedRequest, pinnedFetch } from "./lib/pinned-fetch.ts";
import { type Lookup, isPublicIp, publicAddress } from "./lib/public-address.ts";
import { type Network, fetchPublic } from "./lib/public-fetch.ts";
import { answerFetches } from "./test-support/network.ts";

const IPV4 = "93.184.216.34";
const IPV6 = "2606:2800:220:1:248:1893:25c8:1946";

/** Each row has a special range: the address before it, two addresses in it, and the address after it. */
const SPECIAL_RANGES = `
  -                0.0.0.0        0.255.255.255    1.0.0.0
  9.255.255.255    10.0.0.0       10.255.255.255   11.0.0.0
  100.63.255.255   100.64.0.0     100.127.255.255  100.128.0.0
  126.255.255.255  127.0.0.0      127.255.255.255  128.0.0.0
  169.253.255.255  169.254.0.0    169.254.255.255  169.255.0.0
  172.15.255.255   172.16.0.0     172.31.255.255   172.32.0.0
  191.255.255.255  192.0.0.0      192.0.0.255      192.0.1.0
  192.0.1.255      192.0.2.0      192.0.2.255      192.0.3.0
  192.88.98.255    192.88.99.0    192.88.99.255    192.88.100.0
  192.167.255.255  192.168.0.0    192.168.255.255  192.169.0.0
  198.17.255.255   198.18.0.0     198.19.255.255   198.20.0.0
  198.51.99.255    198.51.100.0   198.51.100.255   198.51.101.0
  203.0.112.255    203.0.113.0    203.0.113.255    203.0.114.0
  223.255.255.255  224.0.0.0      255.255.255.255  -
  -                ::             1fff:ffff::      2000::
  2000:ffff::      2001::         2001:0:ffff::    2001:1::
  2001:1:ffff::    2001:2::       2001:2:0:ffff::  2001:2:1::
  2001:f:ffff::    2001:10::      2001:2f:ffff::   2001:30::
  2001:db7:ffff::  2001:db8::     2001:db8:ffff::  2001:db9::
  2001:ffff::      2002::         2002:ffff::      2003::
  3ffe:ffff::      3fff::         3fff:fff:ffff::  3fff:1000::
  3fff:ffff::      4000::         ffff:ffff::      -
`;

const NOT_PUBLIC = `
  127.0.0.1 10.0.0.1 172.16.5.1 192.168.1.1 169.254.169.254 100.64.0.1 0.0.0.0 192.0.0.1 192.0.2.1
  192.88.99.1 198.18.0.1 198.51.100.1 203.0.113.1 224.0.0.1 240.0.0.1 :: ::1 0:0:0:0:0:0:0:1 ::7f00:1
  ::127.0.0.1 ::ffff:127.0.0.1 ::ffff:7f00:1 0:0:0:0:0:ffff:127.0.0.1
  0000:0000:0000:0000:0000:ffff:a9fe:a9fe 64:ff9b::127.0.0.1 64:ff9b:1::10.0.0.1 100::1 2001:0000::1
  2001:2::1 2001:10::1 2001:20::1 2001:db8::1 2002:7f00:1::1 3fff::1 3fff:0fff::1 fc00::1 fd12:3456::1
  fe80::1 fe80::1%eth0 fec0::1 ff02::1 ${IPV6}%eth0
  not-an-ip ${IPV4}.1 2606:2800::1::2 2606:::1 2606:2800:3:4:5:6:7::8 1::2::3 ::: 1:2:3:4:5:6:7::8
`;

test("an address is public when it is outside of every special range", () => {
  const rows = SPECIAL_RANGES.trim().split("\n").map((row) => row.trim().split(/\s+/));
  const around = rows.flatMap((row) => [row[0], row[3]]).filter((address) => address !== "-");
  const inside = rows.flatMap((row) => row.slice(1, 3));
  const isPublic = (address = "") => {
    // An address of IPv4 also has a form for IPv6, for which the same is true.
    if (isIPv4(address)) assert.equal(isPublicIp(`::ffff:${address}`), isPublicIp(address), address);
    return isPublicIp(address);
  };
  for (const address of [IPV4, IPV6, "3fff:1000::1", ...around]) assert.ok(isPublic(address), address);
  for (const address of ["", ...NOT_PUBLIC.trim().split(/\s+/), ...inside]) assert.ok(!isPublic(address), address);
});

/** A DNS that knows these addresses for every name. */
const dnsWith = (...addresses: string[]): Lookup => {
  return async () => addresses.map((address) => ({ address, family: isIP(address) }));
};
const noDns: Lookup = async (host) => assert.fail(`${host} was looked up`);

test("an address is refused when it does not surely lead to the public internet", async () => {
  const refusals = {
    "Unsupported scheme": ["ftp://peer.example.org/wm"],
    credentials: ["https://user:pass@example.org/wm", "https://user@example.org/wm"],
    "non-standard port": [8443, 8080, 22].map((port) => `http://peer.example.org:${port}/wm`),
    "Blocked host": [".", "localhost", "LOCALHOST.", "sub.localhost.", "box.local.", "metadata.internal.", "in-addr.arpa"]
      .map((host) => `http://${host}/wm`),
    "non-public IP": ["169.254.169.254", "0x7f.1", "[::1]", "[::ffff:10.0.0.1]"].map((ip) => `http://${ip}/wm`),
  };
  for (const [reason, addresses] of Object.entries(refusals)) {
    const refusal = { code: "ERR_BLOCKED_URL", message: new RegExp(reason) };
    for (const address of addresses) await assert.rejects(publicAddress(address, noDns), refusal, address);
  }
  await assert.rejects(publicAddress("/wm", noDns), { code: "ERR_INVALID_URL" });
});

test("a host is refused when one of its addresses is not public, or when it has none", async () => {
  const refusal = { code: "ERR_BLOCKED_URL", message: /non-public resolved IP/ };
  for (const dns of [dnsWith("10.0.0.5"), dnsWith(IPV4, "64:ff9b::127.0.0.1")]) {
    await assert.rejects(publicAddress("https://peer.example.org/wm", dns), refusal);
  }
  await assert.rejects(publicAddress("https://peer.example.org/wm", dnsWith()), { code: "ENOTFOUND" });
});

test("a public host comes with all of its addresses", async () => {
  const { url, addresses } = await publicAddress("https://peer.example.org/wm", dnsWith(IPV4, IPV6));
  assert.equal(url.href, "https://peer.example.org/wm");
  assert.deepEqual(addresses, [{ address: IPV4, family: 4 }, { address: IPV6, family: 6 }]);
  assert.deepEqual((await publicAddress(`https://${IPV4}:443/wm`, noDns)).addresses, [{ address: IPV4, family: 4 }]);
  assert.deepEqual((await publicAddress(`http://[${IPV6}]/wm`, noDns)).addresses, [{ address: IPV6, family: 6 }]);
});

/** A web server on this machine, with a name that no DNS knows. */
async function serve(t: TestContext, listener: RequestListener = () => {}) {
  const server = createServer(listener).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const disconnected = new Promise((resolve) => {
    server.once("connection", (socket) => socket.once("close", resolve));
  });
  await once(server, "listening");
  return { server, url: new URL(`http://peer.example.org:${portOf(server)}/page?x=1`), disconnected };
}

function portOf(server: Server): number {
  const address = server.address();
  return address && typeof address === "object" ? address.port : assert.fail("The server has no port");
}

/** A request to a host that was checked. The check found the address of this machine. */
function get(url: URL, change: Partial<PinnedRequest> = {}): Promise<Response> {
  const addresses: PinnedRequest["addresses"] = [{ address: "127.0.0.1", family: 4 }];
  return pinnedFetch(url, { method: "GET", headers: {}, addresses, signal: AbortSignal.timeout(10_000), ...change });
}

test("a request goes to the checked address, whatever the DNS knows about its host", async (t) => {
  const { url } = await serve(t, async (request, response) => {
    const { host, "accept-encoding": encoding, "content-type": type, "content-length": length } = request.headers;
    response.end(JSON.stringify([request.method, host, request.url, encoding, type, length, await text(request)]));
  });
  const setting = getDefaultAutoSelectFamily();
  t.after(() => setDefaultAutoSelectFamily(setting));
  // Node asks for all addresses of a host, or only for one.
  for (const all of [true, false]) {
    setDefaultAutoSelectFamily(all);
    const page = await get(url);
    assert.deepEqual(await page.json(), ["GET", url.host, "/page?x=1", "identity", null, null, ""]);
    const form = await get(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "Grüße" });
    assert.deepEqual(await form.json(), ["POST", url.host, "/page?x=1", "identity", "text/plain", "7", "Grüße"]);
  }
});

test("an answer has its status and headers, and a redirect is not followed", async (t) => {
  const { url } = await serve(t, (_request, response) => {
    response.writeHead(302, { Location: "/other", Link: ["</a>; rel=a", "</b>; rel=b"], "Set-Cookie": ["a=1", "b=2"] });
    response.end("Moved");
  });
  const response = await get(url);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "/other");
  assert.equal(response.headers.get("link"), "</a>; rel=a, </b>; rel=b");
  assert.equal(await response.text(), "Moved");
});

test("a packed answer is unpacked, although nobody asked for one", async (t) => {
  const packers = { gzip: gzipSync, "X-GZip": gzipSync, deflate: deflateSync, br: brotliCompressSync };
  for (const [encoding, pack] of Object.entries(packers)) {
    const { url } = await serve(t, (_request, response) => {
      response.writeHead(200, { "Content-Encoding": encoding }).end(pack("The text"));
    });
    assert.equal(await (await get(url)).text(), "The text", encoding);
  }
});

/** Answers after which the server leaves the connection open. */
const OPEN_ANSWERS: Record<string, RequestListener> = {
  "only headers": (_request, response) => response.flushHeaders(),
  "half a body": (_request, response) => response.writeHead(200, { "Content-Length": 8 }).write("half"),
  "half a packed body": (_request, response) =>
    response.writeHead(200, { "Content-Encoding": "gzip" }).write(gzipSync("The text").subarray(0, -8)),
  "a whole body": ({ socket }) => socket.write("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nwhole"),
};
const timeout = 20_000;

test("the time limit ends a request without an answer", { timeout }, async (t) => {
  const { server, url, disconnected } = await serve(t);
  const limit = new AbortController();
  const answer = get(url, { signal: limit.signal });
  await once(server, "request");
  limit.abort();
  await assert.rejects(answer, { name: "AbortError" });
  await disconnected;
  await assert.rejects(get(url, { signal: limit.signal }), { name: "AbortError" });
});

test("the time limit ends an answer that was not read to its end", { timeout }, async (t) => {
  for (const [name, listener] of Object.entries(OPEN_ANSWERS)) {
    const { url, disconnected } = await serve(t, listener);
    const limit = new AbortController();
    const response = await get(url, { signal: limit.signal });
    limit.abort();
    await assert.rejects(response.text(), /The operation was aborted/, name);
    await disconnected;
  }
});

test("a connection closes when nobody reads the rest of its answer", { timeout }, async (t) => {
  for (const listener of Object.values(OPEN_ANSWERS)) {
    const { url, disconnected } = await serve(t, listener);
    await (await get(url)).body?.cancel();
    await disconnected;
  }
});

test("an answer without a body closes its connection", { timeout }, async (t) => {
  for (const status of [204, 205, 304]) {
    const { url, disconnected } = await serve(t, (_request, response) => response.writeHead(status).flushHeaders());
    const response = await get(url);
    assert.deepEqual([response.status, response.body], [status, null]);
    await disconnected;
  }
});

test("a status that does not exist is an error", { timeout }, async (t) => {
  const { url, disconnected } = await serve(t, (_request, response) => response.writeHead(999).write("Denied"));
  await assert.rejects(get(url), RangeError);
  await disconnected;
});

test("a connection that fails is an error", { timeout }, async (t) => {
  const closed = await serve(t);
  closed.server.close();
  await assert.rejects(get(closed.url), { code: "ECONNREFUSED" });
  // The system refuses to connect to this address at once.
  const nowhere = get(closed.url, { addresses: [{ address: "255.255.255.255", family: 4 }] });
  await assert.rejects(nowhere, { syscall: "connect" });

  const silent = await serve(t, ({ socket }) => socket.destroy());
  await assert.rejects(get(silent.url), { code: "ECONNRESET" });
  const other = await serve(t, ({ socket }) => {
    socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: other\r\n\r\n");
  });
  await assert.rejects(get(other.url), /gave no answer/);
  const broken = await serve(t, ({ socket }, response) => {
    response.writeHead(200, { "Content-Length": 8 }).write("half", () => socket.destroy());
  });
  await assert.rejects((await get(broken.url)).text(), { code: "ECONNRESET" });
});

test("TLS gets the name of the host without the dot at its end", { timeout }, async (t) => {
  const names: string[] = [];
  const server = createTlsServer({
    SNICallback: (name, answer) => {
      names.push(name);
      answer(new Error("This server has no certificate"));
    },
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  for (const host of ["peer.example.org", "peer.example.org."]) {
    await assert.rejects(get(new URL(`https://${host}:${portOf(server)}/`)));
  }
  assert.deepEqual(names, ["peer.example.org", "peer.example.org"]);
});

/** A network in which every host is public. */
function networkWith(change: Partial<Network> = {}): Network {
  const timeLimit = () => AbortSignal.timeout(10_000);
  return { fetch, lookup: dnsWith(IPV4), waitFor: async () => {}, timeLimit, ...change };
}

const headers = { "User-Agent": "test" };
const redirect = (status: number, location: string, body: ReadableStream | null = null) =>
  new Response(body, { status, headers: { Location: location } });

test("redirects are followed, except those that would lose a form", async (t) => {
  const requests = answerFetches(t, ({ pathname }) => {
    return pathname === "/end" ? new Response() : redirect(Number(pathname.slice(1)), "end");
  });
  const form = new URLSearchParams({ a: "1", b: "é" });
  const formHeaders = { ...headers, "Content-Type": "application/x-www-form-urlencoded" };
  const page = ["GET", undefined, headers];
  const post = ["POST", "a=1&b=%C3%A9", formHeaders];
  const expected = {
    300: [[page], [post]],
    301: [[page, page], [post]],
    302: [[page, page], [post]],
    303: [[page, page], [post, page]],
    307: [[page, page], [post, post]],
    308: [[page, page], [post, post]],
  };
  for (const [status, [forPage, forForm]] of Object.entries(expected)) {
    for (const [options, sent] of [[{ headers }, forPage], [{ headers, form }, forForm]] as const) {
      requests.length = 0;
      const address = `https://peer.example.org/${status}`;
      const last = await fetchPublic(address, options, networkWith(), (_response, url) => url);
      assert.deepEqual(requests.map(({ init }) => [init.method, init.body, init.headers]), sent, address);
      assert.equal(last, sent?.length === 1 ? address : "https://peer.example.org/end");
    }
  }
});

test("a redirect without a location is an answer, and the fourth redirect is an error", async (t) => {
  const requests = answerFetches(t, ({ pathname }) => {
    return pathname === "/nowhere" ? new Response(null, { status: 302 }) : redirect(302, `${pathname}x`);
  });
  const statusOf = (path: string) =>
    fetchPublic(`https://peer.example.org${path}`, { headers }, networkWith(), ({ status }) => status);
  assert.equal(await statusOf("/nowhere"), 302);
  await assert.rejects(statusOf("/"), { code: "ERR_TOO_MANY_REDIRECTS", message: "Too many redirects" });
  assert.deepEqual(requests.map(({ url }) => new URL(url).pathname), ["/nowhere", "/", "/x", "/xx", "/xxx"]);
});

test("a redirect to an address that is not public is not followed", async (t) => {
  const cancel = t.mock.fn();
  const requests = answerFetches(t, () => redirect(302, "http://127.0.0.1/secret", new ReadableStream({ cancel })));
  const answer = fetchPublic("https://peer.example.org/", { headers }, networkWith(), () => assert.fail());
  await assert.rejects(answer, { code: "ERR_BLOCKED_URL", message: /non-public IP/ });
  assert.equal(requests.length, 1);
  assert.equal(cancel.mock.callCount(), 1);
});

test("what nobody read of an answer is cancelled, also after an error", async (t) => {
  const cancel = t.mock.fn();
  answerFetches(t, () => new Response(new ReadableStream({ cancel })));
  const open = (use: () => string) => fetchPublic("https://peer.example.org/", { headers }, networkWith(), use);
  assert.equal(await open(() => "done"), "done");
  assert.equal(cancel.mock.callCount(), 1);
  await assert.rejects(open(() => assert.fail("broken")), /broken/);
  assert.equal(cancel.mock.callCount(), 2);
});

test("every request waits for its turn, and has checked addresses and a time limit of its own", async () => {
  const steps: string[] = [];
  const limits = ["first limit", "second limit"].map((reason) => AbortSignal.abort(reason));
  const network: Network = {
    lookup: (host, options) => dnsWith(host === "a.example.org" ? IPV4 : IPV6)(host, options),
    waitFor: async (host) => void steps.push(`wait for ${host}`),
    timeLimit: () => limits.shift() ?? assert.fail("One request too many"),
    fetch: async ({ host }, { addresses: [{ address }], signal }) => {
      steps.push(`fetch ${host} from ${address} with the ${signal.reason}`);
      return host === "a.example.org" ? redirect(301, "https://b.example.org/") : new Response();
    },
  };
  await fetchPublic("https://a.example.org/", { headers }, network, () => {});
  assert.deepEqual(steps, [
    "wait for a.example.org",
    `fetch a.example.org from ${IPV4} with the first limit`,
    "wait for b.example.org",
    `fetch b.example.org from ${IPV6} with the second limit`,
  ]);
});
