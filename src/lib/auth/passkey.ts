/**
 * HouseRules — passkey (WebAuthn) enrolment / signing + capability routing.
 *
 * Repo path: src/lib/auth/passkey.ts  (handoff §3 file tree, §7 Phase 1.2–1.4, §7A)
 *
 * Design rules (locked, handoff §2A/§3/§7A/§8):
 *  - Payer: passkey preferred. Spender: passkey where supported, Ed25519
 *    device key + PIN fallback REQUIRED (see ./device-key.ts). Seller:
 *    passkey or device key, labelled per enrolment.
 *  - NEVER start a WebAuthn ceremony inside a WhatsApp/Instagram/etc.
 *    webview. Detect and hand off to Chrome (Android) first.
 *  - Passkeys bind to the relying-party (RP) domain. The production domain
 *    MUST be frozen by Austin before any tester enrolment (§12 HUMAN TODO).
 *    Enrolling on a preview/localhost origin and later moving domains
 *    orphans every credential — there is no migration. `assertRpFrozen`
 *    exists to make that mistake loud, not silent.
 *  - No secret ever leaves the device. This module handles public keys,
 *    credential IDs and signatures only. Challenges are server-issued
 *    random bytes injected by the caller; this module never invents one
 *    for a real ceremony (tests inject fixed bytes).
 *
 * Everything except `enrolPasskey`/`signWithPasskey` is a pure helper and
 * is unit-tested in tests/unit/auth-fallback.test.ts. The two ceremony
 * wrappers take an injected credentials API so they are testable with a
 * fake and so the smart-account-kit integration point stays explicit:
 * the kit/verifier consumes the assertion (authenticatorData +
 * clientDataJSON + signature); this module does not talk to Stellar.
 */

// ---------------------------------------------------------------------------
// Types (structural, so this file typechecks without DOM lib assumptions)
// ---------------------------------------------------------------------------

export type AuthRole = "payer" | "spender" | "seller";

export type WebviewKind =
  | "whatsapp"
  | "instagram"
  | "facebook"
  | "messenger"
  | "telegram"
  | "tiktok"
  | "android-webview"
  | "ios-webview"
  | "none";

export interface CapabilityEnv {
  userAgent: string;
  /** window.isSecureContext */
  isSecureContext: boolean;
  /** typeof window.PublicKeyCredential !== "undefined" */
  hasPublicKeyCredential: boolean;
  /**
   * Result of PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
   * when the caller has awaited it; undefined = not probed yet.
   */
  platformAuthenticatorAvailable?: boolean;
  /** navigator.maxTouchPoints > 0 — weak mobile signal, routing hint only. */
  touch?: boolean;
}

export type AuthRoute =
  | { kind: "passkey" }
  | { kind: "handoff-to-browser"; webview: WebviewKind; reason: string }
  | { kind: "device-key-fallback"; reason: string }
  | { kind: "unsupported"; reason: string };

// ---------------------------------------------------------------------------
// Webview detection (pure)
// ---------------------------------------------------------------------------

/**
 * Detect in-app browsers where WebAuthn is unavailable or unreliable.
 * Handoff §7A: "WebAuthn is off by default in Android WebView unless the
 * host enables it." WhatsApp/Instagram links are the expected entry path
 * for spender/seller invites, so this is the gate-deciding path, not an
 * edge case. Order matters: specific apps before generic WebView markers.
 */
export function detectWebview(userAgent: string): WebviewKind {
  const ua = userAgent ?? "";
  if (/WhatsApp/i.test(ua)) return "whatsapp";
  if (/Instagram/i.test(ua)) return "instagram";
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "facebook";
  if (/Messenger/i.test(ua)) return "messenger";
  if (/Telegram/i.test(ua)) return "telegram";
  if (/musical_ly|TikTok/i.test(ua)) return "tiktok";
  // Android WebView: "; wv)" token, or Version/x + Chrome without the
  // standalone-browser markers. The `wv` token is the reliable signal.
  if (/Android/i.test(ua) && /;\s*wv\)/i.test(ua)) return "android-webview";
  // iOS in-app webview: AppleWebKit without Safari/ token.
  if (/iPhone|iPad|iPod/i.test(ua) && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua)) {
    return "ios-webview";
  }
  return "none";
}

export function isAndroid(userAgent: string): boolean {
  return /Android/i.test(userAgent ?? "");
}

/**
 * Build the "open in Chrome" handoff for an invite/claim URL.
 * Android: intent:// URL targeting Chrome with the https URL as fallback.
 * Everywhere else: return the https URL plus copy-paste instructions —
 * iOS gives web pages no reliable way to force Safari, so the UI must
 * say "tap ⋯ / Share → Open in browser" in plain language.
 * The URL handed off must carry only the single-use invite/claim token,
 * never any key material (there is none client-side to carry).
 */
export function browserHandoff(
  httpsUrl: string,
  userAgent: string,
): { href: string; instruction: string } {
  const url = new URL(httpsUrl); // throws on garbage — caller validates first
  if (url.protocol !== "https:") {
    throw new Error("handoff URL must be https (passkey RP origin)");
  }
  if (isAndroid(userAgent)) {
    const hostPath = `${url.host}${url.pathname}${url.search}`;
    const fallback = encodeURIComponent(httpsUrl);
    return {
      href: `intent://${hostPath}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`,
      instruction: "Tap to open in Chrome, then continue there.",
    };
  }
  return {
    href: httpsUrl,
    instruction:
      "Copy this link and open it in Chrome or Safari. Fingerprint sign-in does not work inside this app.",
  };
}

// ---------------------------------------------------------------------------
// Capability routing (pure)
// ---------------------------------------------------------------------------

/**
 * Decide how this device enrols/signs. Fallback is required design, not
 * polish (§7A): any doubt routes spender/seller to device-key + PIN
 * rather than a ceremony that fails mid-flow on a low-end phone.
 * Payer has no device-key-only route in Phase 1 copy — but the router
 * still returns the fallback so the UI can offer recovery/second-device
 * instead of a dead end; policy lives in the caller, mechanism here.
 */
export function decideAuthRoute(env: CapabilityEnv): AuthRoute {
  const webview = detectWebview(env.userAgent);
  if (webview !== "none") {
    return {
      kind: "handoff-to-browser",
      webview,
      reason: `Opened inside ${webview}; passkeys need a real browser.`,
    };
  }
  if (!env.isSecureContext) {
    return {
      kind: "device-key-fallback",
      reason: "Not a secure context (https/localhost); WebAuthn unavailable.",
    };
  }
  if (!env.hasPublicKeyCredential) {
    return {
      kind: "device-key-fallback",
      reason: "Browser has no WebAuthn (PublicKeyCredential missing).",
    };
  }
  if (env.platformAuthenticatorAvailable === false) {
    return {
      kind: "device-key-fallback",
      reason:
        "No platform authenticator (no screen lock / credential manager). " +
        "Android passkeys assume Android 9+, Chrome, screen lock (§7A).",
    };
  }
  return { kind: "passkey" };
}

/** Probe the live browser. Thin wrapper; all decisions stay in the pure router. */
export async function probeCapabilities(
  win: {
    navigator: { userAgent: string; maxTouchPoints?: number };
    isSecureContext: boolean;
    PublicKeyCredential?: {
      isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean>;
    };
  },
): Promise<CapabilityEnv> {
  let platformAuthenticatorAvailable: boolean | undefined;
  try {
    platformAuthenticatorAvailable =
      await win.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.();
  } catch {
    platformAuthenticatorAvailable = false;
  }
  return {
    userAgent: win.navigator.userAgent,
    isSecureContext: win.isSecureContext,
    hasPublicKeyCredential: typeof win.PublicKeyCredential !== "undefined",
    platformAuthenticatorAvailable,
    touch: (win.navigator.maxTouchPoints ?? 0) > 0,
  };
}

// ---------------------------------------------------------------------------
// Relying-party ID / domain freeze (pure)
// ---------------------------------------------------------------------------

/**
 * RP ID is the registrable domain of NEXT_PUBLIC_APP_URL (§6), e.g.
 * https://app.houserules.example -> "app.houserules.example".
 * It must be a suffix of the origin host; we pin it to the exact host —
 * no parent-domain sharing, so a future marketing subdomain cannot mint
 * credentials for the app.
 */
export function rpIdFromAppUrl(appUrl: string): string {
  const url = new URL(appUrl);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error(`NEXT_PUBLIC_APP_URL must be https (got ${url.protocol})`);
  }
  return url.hostname.toLowerCase();
}

export class RpNotFrozenError extends Error {}

/**
 * Guard called before every enrolment ceremony.
 * `frozenRpId` is the domain Austin froze (§12); until he does, it is
 * unset and enrolment must refuse outside localhost/testnet rehearsal.
 * This is the code-level tripwire for "enrolled testers on a preview URL,
 * then changed domain, then nobody can sign".
 */
export function assertRpFrozen(args: {
  appUrl: string;
  frozenRpId: string | undefined;
  /** true only for testnet rehearsal / judge demo on a throwaway origin */
  rehearsal?: boolean;
}): string {
  const rpId = rpIdFromAppUrl(args.appUrl);
  if (rpId === "localhost") {
    if (args.rehearsal) return rpId;
    throw new RpNotFrozenError("localhost RP ID is rehearsal-only; never enrol testers here.");
  }
  if (!args.frozenRpId) {
    throw new RpNotFrozenError(
      "Production domain not frozen yet (Austin TODO, handoff §12). " +
        "Passkeys bind to the RP domain; enrolling now orphans credentials on any later domain change.",
    );
  }
  if (rpId !== args.frozenRpId.toLowerCase()) {
    throw new RpNotFrozenError(
      `RP ID mismatch: app origin host "${rpId}" != frozen domain "${args.frozenRpId}". ` +
        "Refusing ceremony — credentials would bind to the wrong domain.",
    );
  }
  return rpId;
}

// ---------------------------------------------------------------------------
// base64url (pure) — WebAuthn JSON transport encoding
// ---------------------------------------------------------------------------

export function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("invalid base64url");
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------------------
// Ceremony options (pure builders; challenge injected by server caller)
// ---------------------------------------------------------------------------

export interface EnrolOptionsInput {
  rpId: string;
  rpName: string; // "HouseRules"
  /** Stable opaque user handle (NOT phone/email — privacy §8). */
  userHandle: Uint8Array;
  userDisplayName: string; // first name / role only, consent-tier safe
  challenge: Uint8Array; // server-issued, >=16 bytes, single-use
  excludeCredentialIds?: Uint8Array[];
}

export function buildRegistrationOptions(input: EnrolOptionsInput): Record<string, unknown> {
  if (input.challenge.length < 16) throw new Error("challenge must be >= 16 bytes");
  if (input.userHandle.length === 0 || input.userHandle.length > 64) {
    throw new Error("user handle must be 1..64 bytes");
  }
  return {
    challenge: input.challenge,
    rp: { id: input.rpId, name: input.rpName },
    user: {
      id: input.userHandle,
      name: input.userDisplayName,
      displayName: input.userDisplayName,
    },
    // ES256 (P-256) first: the OpenZeppelin WebAuthn verifier path.
    // RS256 listed only so Windows Hello-class authenticators can enrol;
    // VERIFY BEFORE USE: confirm verifier accepts the alg actually
    // returned on roster phones at the §7A spike, and drop RS256 if not.
    pubKeyCredParams: [
      { type: "public-key", alg: -7 },
      { type: "public-key", alg: -257 },
    ],
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      residentKey: "preferred",
      userVerification: "required",
    },
    attestation: "none", // no attestation trust chain needed for pilot; do not collect device identity
    timeout: 60_000,
    excludeCredentials: (input.excludeCredentialIds ?? []).map((id) => ({
      type: "public-key",
      id,
      transports: ["internal"],
    })),
  };
}

export function buildAuthenticationOptions(input: {
  rpId: string;
  challenge: Uint8Array;
  allowCredentialIds?: Uint8Array[];
}): Record<string, unknown> {
  if (input.challenge.length < 16) throw new Error("challenge must be >= 16 bytes");
  return {
    challenge: input.challenge,
    rpId: input.rpId,
    userVerification: "required",
    timeout: 60_000,
    allowCredentials: (input.allowCredentialIds ?? []).map((id) => ({
      type: "public-key",
      id,
      transports: ["internal"],
    })),
  };
}

/**
 * Parse + sanity-check clientDataJSON from an assertion/attestation.
 * The on-chain verifier checks the signature over
 * authenticatorData || sha256(clientDataJSON); the client checks here so
 * a wrong-origin/wrong-challenge assertion fails with a plain reason
 * before a fee is spent submitting it.
 */
export function checkClientData(
  clientDataJson: Uint8Array,
  expected: { type: "webauthn.create" | "webauthn.get"; challenge: Uint8Array; origin: string },
): { ok: true } | { ok: false; reason: string } {
  let parsed: { type?: string; challenge?: string; origin?: string };
  try {
    parsed = JSON.parse(new TextDecoder().decode(clientDataJson));
  } catch {
    return { ok: false, reason: "clientDataJSON is not JSON" };
  }
  if (parsed.type !== expected.type) return { ok: false, reason: `type ${parsed.type} != ${expected.type}` };
  if (parsed.origin !== expected.origin) return { ok: false, reason: `origin ${parsed.origin} != ${expected.origin}` };
  let got: Uint8Array;
  try {
    got = base64UrlToBytes(parsed.challenge ?? "");
  } catch {
    return { ok: false, reason: "challenge not base64url" };
  }
  if (got.length !== expected.challenge.length || got.some((b, i) => b !== expected.challenge[i])) {
    return { ok: false, reason: "challenge mismatch (stale or replayed ceremony)" };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Ceremony wrappers (injected credentials API; fakeable in tests)
// ---------------------------------------------------------------------------

export interface CredentialsApi {
  create(options: { publicKey: Record<string, unknown> }): Promise<unknown>;
  get(options: { publicKey: Record<string, unknown> }): Promise<unknown>;
}

export type CeremonyFailure =
  | "user-cancelled-or-timeout" // NotAllowedError: offer fallback, never loop the prompt
  | "already-enrolled" // InvalidStateError on create with excludeCredentials
  | "not-supported" // NotSupportedError / SecurityError (RP mismatch lands here too)
  | "unknown";

export function classifyCeremonyError(err: unknown): CeremonyFailure {
  const name = (err as { name?: string } | null)?.name ?? "";
  if (name === "NotAllowedError" || name === "AbortError") return "user-cancelled-or-timeout";
  if (name === "InvalidStateError") return "already-enrolled";
  if (name === "NotSupportedError" || name === "SecurityError") return "not-supported";
  return "unknown";
}

/**
 * Run enrolment. Caller MUST have passed decideAuthRoute() === passkey
 * and assertRpFrozen() first; this wrapper refuses webview UAs itself as
 * defence in depth (a UI bug must not start a doomed ceremony).
 * Returns the raw credential for the caller/smart-account-kit to extract
 * the P-256 public key from attestationObject — extraction + on-chain
 * signer registration is the kit integration point, SPIKE-VERIFIED at §7A.
 */
export async function enrolPasskey(args: {
  credentials: CredentialsApi;
  userAgent: string;
  options: Record<string, unknown>;
}): Promise<unknown> {
  const webview = detectWebview(args.userAgent);
  if (webview !== "none") {
    throw new Error(`refusing passkey ceremony inside ${webview} webview; hand off to browser first`);
  }
  return args.credentials.create({ publicKey: args.options });
}

export async function signWithPasskey(args: {
  credentials: CredentialsApi;
  userAgent: string;
  options: Record<string, unknown>;
}): Promise<unknown> {
  const webview = detectWebview(args.userAgent);
  if (webview !== "none") {
    throw new Error(`refusing passkey ceremony inside ${webview} webview; hand off to browser first`);
  }
  return args.credentials.get({ publicKey: args.options });
}
