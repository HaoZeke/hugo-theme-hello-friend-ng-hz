// Open adapter contract for end-to-end encrypted reader sync.
// The built-in v1 adapter uses WebCrypto AES-256-GCM + HKDF-SHA256 from sync-wire.ts.
// Sites can opt into a same-origin ES module adapter (for example a WebAssembly module
// implementing epoch-versioned envelopes, X25519 + SAS linking, recovery phrases, and device revocation)
// via [params.readerSync] adapter = "/js/my-sync-adapter.js".

import { importModule } from "../once.ts";
import { sameOriginUrl } from "../urls.ts";
import type { Journal } from "./sync-state.ts";
import { newCode, openCode, type Pair, seal, unseal } from "./sync-wire.ts";

export interface SyncSession {
  /** Opaque bearer credential sent in Authorization: Bearer <credential>. */
  credential: string;
  /** Adapter-private key material or session handle. */
  handle: unknown;
}

export interface SyncDeviceInfo {
  id: string;
  label: string;
  epoch?: number;
  addedAt?: number;
  lastSeen?: number;
  current?: boolean;
}

export interface SyncPairingOffer {
  /** Payload encoded in a QR code or link fragment. */
  payload: string;
  /** Human-readable pairing code for manual entry. */
  code: string;
}

export interface SyncPendingVerification {
  /** Six-digit short authentication string (SAS) shown on both devices. */
  sas: string;
  /** Confirm the six digits typed from the other device and complete enrollment. */
  confirm(typedDigits: string): Promise<void>;
}

export interface SyncCodec {
  seal(session: SyncSession, journal: Journal): Promise<ArrayBuffer>;
  unseal(session: SyncSession, received: ArrayBuffer): Promise<Journal>;
}

export interface ReaderSyncAdapter extends SyncCodec {
  readonly version: number;
  isValidCode(value: string): boolean;
  newCode(): string | Promise<string>;
  openCode(code: string): Promise<SyncSession>;

  /** Optional v2 capabilities for device linking, recovery phrases, and device revocation. */
  createPairingOffer?(label?: string): Promise<SyncPairingOffer>;
  approvePairingOffer?(session: SyncSession, offerPayload: string, label?: string): Promise<SyncPendingVerification>;
  exportRecoveryPhrase?(session: SyncSession): Promise<string>;
  recoverFromPhrase?(phrase: string): Promise<string>;
  listDevices?(session: SyncSession): Promise<SyncDeviceInfo[]>;
  revokeDevice?(session: SyncSession, deviceId: string): Promise<{ session: SyncSession; code?: string }>;
}

/** Built-in v1 WebCrypto adapter (`hf-reader:1`). */
export const builtinSyncAdapter: ReaderSyncAdapter = {
  version: 1,
  isValidCode: (value: string): boolean => /^[\w-]{43}$/.test(value),
  newCode: (): string => newCode(),
  async openCode(code: string): Promise<SyncSession> {
    const pair = await openCode(code);
    return { credential: pair.credential, handle: pair };
  },
  seal(session: SyncSession, journal: Journal): Promise<ArrayBuffer> {
    return seal(session.handle as Pair, journal);
  },
  unseal(session: SyncSession, received: ArrayBuffer): Promise<Journal> {
    return unseal(session.handle as Pair, received);
  },
};

function isSyncAdapter(candidate: unknown): candidate is ReaderSyncAdapter {
  if (typeof candidate !== "object" || candidate === null) return false;
  const obj = candidate as Record<string, unknown>;
  return (
    typeof obj.version === "number" &&
    Number.isInteger(obj.version) &&
    obj.version >= 1 &&
    typeof obj.newCode === "function" &&
    typeof obj.openCode === "function" &&
    typeof obj.seal === "function" &&
    typeof obj.unseal === "function"
  );
}

/**
 * Loads an optional same-origin ES module implementing ReaderSyncAdapter.
 * Returns the built-in v1 WebCrypto adapter when no adapter URL is configured.
 */
export async function loadSyncAdapter(
  adapterUrl?: string,
  importer: (url: string) => Promise<Record<string, unknown>> = (url) => importModule<Record<string, unknown>>(url, 0),
): Promise<ReaderSyncAdapter> {
  const raw = adapterUrl?.trim() ?? "";
  if (!raw) return builtinSyncAdapter;
  const resolved = sameOriginUrl(raw);
  if (!resolved) throw new Error(`Sync adapter must be on this origin: ${raw}`);
  const mod = await importer(resolved);
  const candidate =
    typeof mod.createAdapter === "function"
      ? await (mod.createAdapter as () => unknown)()
      : (mod.default ?? mod.adapter ?? mod);
  if (!isSyncAdapter(candidate)) {
    throw new Error("Invalid reader sync adapter module");
  }
  const hasValidator = typeof candidate.isValidCode === "function";
  return hasValidator
    ? candidate
    : { ...candidate, isValidCode: (value: string): boolean => value.trim().length > 0 };
}
