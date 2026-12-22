// A fetch that connects only to addresses which were checked before. The usual `fetch` looks up the
// name of a host once more, and can get another answer than the check got a moment earlier.

import { type IncomingMessage, request as requestHttp } from "node:http";
import { type RequestOptions, request as requestHttps } from "node:https";
import { type Transform, Readable, addAbortSignal, pipeline } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { Addresses } from "./public-address.ts";

export interface PinnedRequest {
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  /** The addresses of the host in the URL. */
  addresses: Addresses;
  signal: AbortSignal;
}

export type PinnedFetch = (url: URL, request: PinnedRequest) => Promise<Response>;

/** Returns a redirect like any other answer. A body that is not read to its end has to be cancelled. */
export async function pinnedFetch(url: URL, request: PinnedRequest): Promise<Response> {
  const answer = await answerTo(url, request);
  // The signal of the request alone can cut a body short without an error.
  addAbortSignal(request.signal, answer);
  const headers = Object.fromEntries(Object.entries(answer.headers).map(([name, value]) => [name, String(value)]));
  try {
    return new Response(bodyOf(answer), { status: answer.statusCode, headers });
  } catch (error) {
    // Some servers answer with a status that a `Response` cannot have, such as 999.
    answer.destroy();
    throw error;
  }
}

function answerTo(url: URL, { method, headers, body, addresses, signal }: PinnedRequest): Promise<IncomingMessage> {
  const send: typeof requestHttps = url.protocol === "https:" ? requestHttps : requestHttp;
  const options: RequestOptions = {
    method,
    headers: { ...headers, "Accept-Encoding": "identity" },
    signal,
    // A connection of its own, which closes after the answer.
    agent: false,
    // A connection can fail at once, and Node 22 listens for that only after this call.
    lookup: (_host, { all }, callback) =>
      process.nextTick(callback, null, all ? addresses : addresses[0].address, addresses[0].family),
    // A name in TLS has no dot at its end.
    servername: url.hostname.endsWith(".") ? url.hostname.replace(/\.+$/, "") : undefined,
  };
  return new Promise((resolve, reject) => {
    const request = send(url, options, resolve);
    request.on("error", reject);
    // The only event when a server switches to another protocol.
    request.on("close", () => reject(new Error(`${url.host} gave no answer`)));
    request.end(body);
  });
}

const UNPACK = new Map<string, () => Transform>([
  ["gzip", createGunzip],
  ["x-gzip", createGunzip],
  ["deflate", createInflate],
  ["br", createBrotliDecompress],
]);

function bodyOf(answer: IncomingMessage): ReadableStream | null {
  if ([204, 205, 304].includes(answer.statusCode ?? 0)) {
    answer.destroy();
    return null;
  }
  const unpack = UNPACK.get(answer.headers["content-encoding"]?.toLowerCase() ?? "");
  const body = unpack ? pipeline(answer, unpack(), () => {}) : answer;
  // The type packages describe this class twice, once for Node and once for browsers.
  return Readable.toWeb(body) as ReadableStream;
}
