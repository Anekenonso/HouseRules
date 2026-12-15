/**
 * HouseRules — Ed25519 device key + PIN fallback.
 *
 * Repo path: src/lib/auth/device-key.ts  (handoff §3, §7 Phase 1.3, §7A, §8)
 *
 * Why this exists: passkey support on low-end/shared Android is UNVERIFIED
 * until roster phones prove it (§7A). Spender enrolment therefore MUST
 * work without a passkey: an Ed25519 keypair generated on-device via
 * WebCrypto, private key encrypted at rest under a PIN-derived key, used
 * as the delegate signer (OpenZeppelin Ed25519 verifier) or, for a seller,
 * as the classic claim-account signer (see ../seller/claim.ts).
 *
 * Non-negotiables:
 *  - The private key NEVER leaves the device and is NEVER sent to any
 *    server. There is no server secret, no escrow, no platform recovery
 *    of this key (§8 authority table: platform cannot move principal).
 *    Loss = payer re-issues the delegate (spender) / seller backup path;
 *    funds themselves are never at risk from key loss on the ruled
 *    account, only bounded by cap on the claim balance.
 *  - PIN is a local unlock gate, not an account password. It only
 *    decrypts the on-device key blob. Rate-limiting is local backoff +
 *    wipe-after-N (below); a 4–6 digit PIN against an extracted blob is
 *    bounded by PBKDF2 cost — state that honestly, cap bounds loss.
 *  - Storage: IndexedDB (structured clone of the record below) preferred;
 *    localStorage only as degraded fallback. Never cookies, never URL,
 *    never analytics/logs. Record contains ciphertext + KDF params only.
 *
 * WebCrypto Ed25519 support: Chrome/Android and Safari added it at
 * different versions — VERIFY BEFORE USE on every roster phone at the
 * §7A spike (`deviceKeySupported()` probe). If absent, route is passkey
 * or a different phone; do NOT silently substitute ECDSA (the on-chain
 * Ed25519 verifier would reject it) and do NOT ship a JS Ed25519
 * implementation without a separate review — that is a gate decision.
 */

// ---------------------------------------------------------------------------
// PIN policy (pure)
// ---------------------------------------------------------------------------

export type PinVerdict = { ok: true } | { ok: false; reason: string };

const TRIVIAL_PINS = new Set([
  "0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999",
  "1234", "4321", "0123", "3210", "123456", "654321", "000000", "111111",
  "121212", "112233", "123123",
]);

export function validatePin(pin: string): PinVerdict {
  if (!/^\d{4,6}$/.test(pin)) return { ok: false, reason: "PIN must be 4 to 6 digits." };
  if (TRIVIAL_PINS.has(pin)) return { ok: false, reason: "That PIN is too easy to guess. Choose another." };
  if (/^(\d)\1+$/.test(pin)) return { ok: false, reason: "That PIN is too easy to guess. Choose another." };
  // Straight runs, e.g. 3456 / 9876 (length >= 4).
  const digits = [...pin].map(Number);
  const ascending = digits.every((d, i) => i === 0 || d === digits[i - 1] + 1);
  const descending = digits.every((d, i) => i === 0 || d === digits[i - 1] - 1);
  if (ascending || descending) return { ok: false, reason: "That PIN is too easy to guess. Choose another." };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Unlock backoff / wipe policy (pure)
// ---------------------------------------------------------------------------

export interface UnlockState {
  failedAttempts: number;
  /** epoch ms before which unlock must refuse, 0 = no lockout */
  lockedUntilMs: number;
}

export const MAX_FAILED_ATTEMPTS_BEFORE_WIPE = 10;

/**
 * Exponential-ish backoff: attempts 1–2 free (typos), then 5s, 15s, 30s,
 * 60s, 5m, 15m, 30m, 1h; at 10 failures the encrypted blob is wiped and
 * the delegate must be re-issued by the payer. Shared-phone/coercion
 * bound (§8): cap + payer alerts + revoke are the real limits; this only
 * slows guessing. Pure: caller persists state next to (not inside) the
 * encrypted record and supplies `nowMs`.
 */
export function nextUnlockState(prev: UnlockState, success: boolean, nowMs: number): {
  state: UnlockState;
  wipe: boolean;
} {
  if (success) return { state: { failedAttempts: 0, lockedUntilMs: 0 }, wipe: false };
  const failedAttempts = prev.failedAttempts + 1;
  const delaysMs = [0, 0, 5_000, 15_000, 30_000, 60_000, 300_000, 900_000, 1_800_000, 3_600_000];
  const delay = delaysMs[Math.min(failedAttempts - 1, delaysMs.length - 1)];
  return {
    state: { failedAttempts, lockedUntilMs: nowMs + delay },
    wipe: failedAttempts >= MAX_FAILED_ATTEMPTS_BEFORE_WIPE,
  };
}

export function unlockAllowed(state: UnlockState, nowMs: number): boolean {
  return nowMs >= state.lockedUntilMs;
}

// ---------------------------------------------------------------------------
// Encrypted-at-rest record (shape + validation, pure)
// ---------------------------------------------------------------------------

export interface DeviceKeyRecord {
  v: 1;
  kind: "ed25519-device-key";
  /** base64url raw 32-byte Ed25519 public key (safe to share/register on-chain) */
  publicKey: string;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string /* base64url, 16B */ };
  cipher: { name: "AES-GCM"; iv: string /* base64url, 12B, fresh per encrypt */ };
  /** base64url AES-GCM ciphertext of the PKCS#8 private key. Device-only. */
  ciphertext: string;
  createdAtMs: number;
}

/**
 * PBKDF2-HMAC-SHA256 iteration floor. OWASP currently recommends 600k;
 * low-end roster phones may make unlock feel broken at that cost, so the
 * floor here is a hard minimum and the enrolment flow should benchmark
 * and raise it per-device. Record the chosen value in the record (above)
 * so unlock always uses the enrolment-time cost. Never lower below floor.
 */
export const PBKDF2_MIN_ITERATIONS = 210_000;
export const PBKDF2_DEFAULT_ITERATIONS = 310_000;

export function assertDeviceKeyRecord(x: unknown): DeviceKeyRecord {
  const r = x as Partial<DeviceKeyRecord> | null;
  if (!r || r.v !== 1 || r.kind !== "ed25519-device-key") throw new Error("not a device-key record");
  if (typeof r.publicKey !== "string" || typeof r.ciphertext !== "string") {
    throw new Error("device-key record missing key material fields");
  }
  if (r.kdf?.name !== "PBKDF2" || r.kdf.hash !== "SHA-256") throw new Error("unsupported KDF");
  if (!Number.isInteger(r.kdf.iterations) || r.kdf.iterations < PBKDF2_MIN_ITERATIONS) {
    throw new Error(`PBKDF2 iterations below floor ${PBKDF2_MIN_ITERATIONS}`);
  }
  if (r.cipher?.name !== "AES-GCM") throw new Error("unsupported cipher");
  return r as DeviceKeyRecord;
}

/**
 * Guard for anything about to be sent to a server/log: only the public
 * half may leave the device. Call this on enrolment payloads in dev/CI
 * so a future refactor cannot quietly start uploading ciphertext or PINs.
 */
export function assertOnlyPublicMaterial(payload: Record<string, unknown>): void {
  const banned = ["ciphertext", "pin", "privateKey", "secret", "seed", "mnemonic"];
  for (const key of Object.keys(payload)) {
    if (banned.includes(key)) {
      throw new Error(`refusing to send "${key}" off-device: device key material never leaves the phone`);
    }
  }
}

// ---------------------------------------------------------------------------
// WebCrypto operations (crypto injected for tests; defaults to globalThis)
// ---------------------------------------------------------------------------

type Subtle = {
  generateKey(algo: unknown, extractable: boolean, usages: string[]): Promise<unknown>;
  exportKey(format: string, key: unknown): Promise<ArrayBuffer>;
  importKey(format: string, data: ArrayBuffer | Uint8Array, algo: unknown, extractable: boolean, usages: string[]): Promise<unknown>;
  deriveKey(algo: unknown, baseKey: unknown, derived: unknown, extractable: boolean, usages: string[]): Promise<unknown>;
  encrypt(algo: unknown, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
  decrypt(algo: unknown, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
  sign(algo: unknown, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
  verify(algo: unknown, key: unknown, signature: Uint8Array, data: Uint8Array): Promise<boolean>;
};

export interface CryptoLike {
  subtle: Subtle;
  getRandomValues<T extends Uint8Array>(arr: T): T;
}

function defaultCrypto(): CryptoLike {
  const c = (globalThis as { crypto?: CryptoLike }).crypto;
  if (!c?.subtle) throw new Error("WebCrypto unavailable (needs secure context)");
  return c;
}

// Local base64url (kept dependency-free; mirrors passkey.ts helpers).
export function b64uEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function b64uDecode(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("invalid base64url");
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Probe without persisting anything. Run on roster phones at the spike. */
export async function deviceKeySupported(crypto: CryptoLike = defaultCrypto()): Promise<boolean> {
  try {
    await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]);
    return true;
  } catch {
    return false;
  }
}

async function deriveWrappingKey(
  crypto: CryptoLike,
  pin: string,
  salt: Uint8Array,
  iterations: number,
): Promise<unknown> {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Enrol: generate Ed25519 keypair on-device, encrypt PKCS#8 private key
 * under PIN-derived AES-GCM key, return the storable record. The caller
 * persists the record (IndexedDB) and registers ONLY `publicKey` with
 * the ruled account (spender delegate) or claim account (seller).
 * Extractable=true is required to export PKCS#8 for encryption; the
 * in-memory key objects are dropped after enrolment and unlock re-imports
 * non-extractable for signing.
 */
export async function enrolDeviceKey(args: {
  pin: string;
  iterations?: number;
  crypto?: CryptoLike;
  nowMs?: number;
}): Promise<DeviceKeyRecord> {
  const verdict = validatePin(args.pin);
  if (!verdict.ok) throw new Error(verdict.reason);
  const iterations = args.iterations ?? PBKDF2_DEFAULT_ITERATIONS;
  if (iterations < PBKDF2_MIN_ITERATIONS) {
    throw new Error(`PBKDF2 iterations below floor ${PBKDF2_MIN_ITERATIONS}`);
  }
  const crypto = args.crypto ?? defaultCrypto();
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as { publicKey: unknown; privateKey: unknown };
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  if (publicRaw.length !== 32) throw new Error(`Ed25519 public key must be 32 bytes, got ${publicRaw.length}`);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapping = await deriveWrappingKey(crypto, args.pin, salt, iterations);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrapping, pkcs8),
  );
  pkcs8.fill(0); // best-effort scrub of the plaintext copy we control

  return {
    v: 1,
    kind: "ed25519-device-key",
    publicKey: b64uEncode(publicRaw),
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: b64uEncode(salt) },
    cipher: { name: "AES-GCM", iv: b64uEncode(iv) },
    ciphertext: b64uEncode(ciphertext),
    createdAtMs: args.nowMs ?? Date.now(),
  };
}

export class WrongPinError extends Error {}

/**
 * Unlock: derive, decrypt (AES-GCM tag failure = wrong PIN or tampered
 * blob — indistinguishable, both refuse), import non-extractable signing
 * key. Caller drives nextUnlockState()/wipe on WrongPinError and must
 * check unlockAllowed() BEFORE calling this.
 */
export async function unlockDeviceKey(args: {
  record: DeviceKeyRecord;
  pin: string;
  crypto?: CryptoLike;
}): Promise<{ publicKeyRaw: Uint8Array; sign: (data: Uint8Array) => Promise<Uint8Array> }> {
  const record = assertDeviceKeyRecord(args.record);
  const crypto = args.crypto ?? defaultCrypto();
  const wrapping = await deriveWrappingKey(
    crypto,
    args.pin,
    b64uDecode(record.kdf.salt),
    record.kdf.iterations,
  );
  let pkcs8: Uint8Array;
  try {
    pkcs8 = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: b64uDecode(record.cipher.iv) },
        wrapping,
        b64uDecode(record.ciphertext),
      ),
    );
  } catch {
    throw new WrongPinError("PIN did not unlock this phone's key.");
  }
  const privateKey = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, false, ["sign"]);
  pkcs8.fill(0);
  return {
    publicKeyRaw: b64uDecode(record.publicKey),
    sign: async (data: Uint8Array) =>
      new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, privateKey, data)),
  };
}

/** Verify helper (tests + sanity-checking a signature before submission). */
export async function verifyDeviceSignature(args: {
  publicKeyRaw: Uint8Array;
  signature: Uint8Array;
  data: Uint8Array;
  crypto?: CryptoLike;
}): Promise<boolean> {
  const crypto = args.crypto ?? defaultCrypto();
  const key = await crypto.subtle.importKey("raw", args.publicKeyRaw, { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify({ name: "Ed25519" }, key, args.signature, args.data);
}

/**
 * Re-wrap under a new PIN (PIN change): unlock with old, re-encrypt.
 * Public key — and therefore on-chain registration — is unchanged, so
 * no payer action is needed. Fresh salt + IV every time.
 */
export async function changePin(args: {
  record: DeviceKeyRecord;
  oldPin: string;
  newPin: string;
  crypto?: CryptoLike;
  nowMs?: number;
}): Promise<DeviceKeyRecord> {
  const verdict = validatePin(args.newPin);
  if (!verdict.ok) throw new Error(verdict.reason);
  const crypto = args.crypto ?? defaultCrypto();
  // Decrypt via the same path unlock uses, but keep the PKCS#8 bytes:
  const record = assertDeviceKeyRecord(args.record);
  const oldWrapping = await deriveWrappingKey(crypto, args.oldPin, b64uDecode(record.kdf.salt), record.kdf.iterations);
  let pkcs8: Uint8Array;
  try {
    pkcs8 = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: b64uDecode(record.cipher.iv) },
        oldWrapping,
        b64uDecode(record.ciphertext),
      ),
    );
  } catch {
    throw new WrongPinError("PIN did not unlock this phone's key.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const newWrapping = await deriveWrappingKey(crypto, args.newPin, salt, record.kdf.iterations);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, newWrapping, pkcs8));
  pkcs8.fill(0);
  return {
    ...record,
    kdf: { ...record.kdf, salt: b64uEncode(salt) },
    cipher: { name: "AES-GCM", iv: b64uEncode(iv) },
    ciphertext: b64uEncode(ciphertext),
    createdAtMs: args.nowMs ?? record.createdAtMs,
  };
}
