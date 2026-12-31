// The pairing code stays on the devices. A separate credential names the encrypted record on the site.
import { readJournal, writeJournal, type Journal } from "./sync-state.ts";

const encode = new TextEncoder();
const format = encode.encode("hf-reader:1");
const BLOCK = 4096;
const LIMIT = 1024 * 1024;
const NONCE = 12;
const TAG = 16;

export interface Pair {
  key: CryptoKey;
  credential: string;
}

function base64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function newCode(): string {
  return base64(crypto.getRandomValues(new Uint8Array(32)));
}

export async function openCode(code: string): Promise<Pair> {
  if (!/^[\w-]{43}$/.test(code)) throw new Error("Invalid code");
  const bytes = Uint8Array.from(atob(code.replaceAll("-", "+").replaceAll("_", "/") + "="), (c) => c.charCodeAt(0));
  if (base64(bytes) !== code) throw new Error("Invalid code");
  const seed = await crypto.subtle.importKey("raw", bytes, "HKDF", false, ["deriveKey", "deriveBits"]);
  const params = (use: string) => ({ name: "HKDF", hash: "SHA-256", salt: format, info: encode.encode(use) });
  const key = await crypto.subtle.deriveKey(params("content"), seed, { name: "AES-GCM", length: 256 }, false, [
    "encrypt", "decrypt",
  ]);
  const credential = base64(new Uint8Array(await crypto.subtle.deriveBits(params("access"), seed, 256)));
  return { key, credential };
}

export async function seal(pair: Pair, journal: Journal): Promise<ArrayBuffer> {
  const source = encode.encode(writeJournal(journal));
  const length = Math.ceil((source.length + NONCE + TAG + 4) / BLOCK) * BLOCK;
  if (length > LIMIT) throw new RangeError("Reading data too large");
  const padded = new Uint8Array(length - NONCE - TAG);
  new DataView(padded.buffer).setUint32(0, source.length);
  padded.set(source, 4);
  const output = new Uint8Array(length);
  const iv = crypto.getRandomValues(output.subarray(0, NONCE));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: format }, pair.key, padded);
  output.set(new Uint8Array(encrypted), NONCE);
  return output.buffer;
}

export async function unseal(pair: Pair, received: ArrayBuffer): Promise<Journal> {
  if (!received.byteLength || received.byteLength > LIMIT || received.byteLength % BLOCK) {
    throw new Error("Invalid reading data length");
  }
  const iv = new Uint8Array(received, 0, NONCE);
  const opened = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: format }, pair.key, new Uint8Array(received, NONCE),
  );
  const length = new DataView(opened).getUint32(0);
  return readJournal(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(opened, 4, length)));
}

export class Gone extends Error {}
export class Changed extends Error {}

export interface Copy {
  revision: string;
  journal: Journal;
}

const STRONG_ETAG = /^"[\x21\x23-\x7e]{1,128}"$/;

export function isStrongETag(value: string | null): value is string {
  return value !== null && STRONG_ETAG.test(value);
}

export function resolveSyncEndpoint(raw: string, pageHref: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let page: URL;
  let endpoint: URL;
  try {
    page = new URL(pageHref);
    endpoint = new URL(trimmed, page);
  } catch {
    return null;
  }
  if (endpoint.search || endpoint.hash || endpoint.username || endpoint.password) return null;
  if (endpoint.origin === page.origin) return endpoint;
  if (endpoint.protocol === "https:") return endpoint;
  return null;
}

export interface RemoteCodec<Session extends { credential: string } = Pair> {
  seal(session: Session, journal: Journal): Promise<ArrayBuffer>;
  unseal(session: Session, received: ArrayBuffer): Promise<Journal>;
}

const defaultCodec: RemoteCodec<Pair> = { seal, unseal };

export function remote<Session extends { credential: string } = Pair>(
  endpoint: URL,
  pair: Session,
  request: typeof fetch = fetch,
  codec: RemoteCodec<Session> = defaultCodec as unknown as RemoteCodec<Session>,
) {
  const send = async (method: string, revision?: string, journal?: Journal): Promise<Response> => {
    const headers = new Headers({ Authorization: "Bearer " + pair.credential });
    if (revision) headers.set(method === "GET" ? "If-None-Match" : "If-Match", revision);
    if (journal) headers.set("Content-Type", "application/octet-stream");
    const response = await request(endpoint, {
      method, headers, credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
      body: journal ? await codec.seal(pair, journal) : null,
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 404) throw new Gone();
    if (response.status === 412 || response.status === 409) throw new Changed();
    if (response.status === 413) throw new RangeError("Reading data too large");
    if (response.status !== 304 && !response.ok) throw new Error("Cannot reach reading data");
    return response;
  };

  const tag = (response: Response): string => {
    const etag = response.headers.get("ETag");
    if (!isStrongETag(etag)) throw new Error("Missing reading revision");
    return etag;
  };
  return {
    async load(revision?: string): Promise<Copy | null> {
      const response = await send("GET", revision);
      if (response.status === 304 && revision) return null;
      return { revision: tag(response), journal: await codec.unseal(pair, await response.arrayBuffer()) };
    },
    async create(journal: Journal): Promise<string> {
      return tag(await send("POST", undefined, journal));
    },
    async save({ revision, journal }: Copy): Promise<string> {
      return tag(await send("PUT", revision, journal));
    },
    async remove(revision: string): Promise<void> {
      await send("DELETE", revision);
    },
  };
}
