/**
 * HouseRules — auth fallback + seller claim pure-helper tests.
 * Repo path: tests/unit/auth-fallback.test.ts (handoff §9).
 *
 * Standalone (this gate pack):  node --test tests/unit/auth-fallback.test.ts
 * In the real repo: swap the node:test import for vitest
 *   import { describe, it } from "vitest";
 * assertions are node:assert throughout, which vitest runs unchanged.
 * No network, no secrets, no chain: ceremony wrappers use fakes,
 * WebCrypto is Node's real implementation (Ed25519 + PBKDF2 + AES-GCM).
 */
import { describe, it } from "vitest";
import assert from "node:assert/strict";

import {
  assertRpFrozen,
  browserHandoff,
  buildAuthenticationOptions,
  buildRegistrationOptions,
  checkClientData,
  classifyCeremonyError,
  decideAuthRoute,
  detectWebview,
  enrolPasskey,
  rpIdFromAppUrl,
  bytesToBase64Url,
  base64UrlToBytes,
} from "../../src/lib/auth/passkey";
import {
  assertDeviceKeyRecord,
  assertOnlyPublicMaterial,
  changePin,
  deviceKeySupported,
  enrolDeviceKey,
  nextUnlockState,
  unlockAllowed,
  unlockDeviceKey,
  validatePin,
  verifyDeviceSignature,
  WrongPinError,
  PBKDF2_MIN_ITERATIONS,
} from "../../src/lib/auth/device-key";
import {
  accountAddressFromPublicKey,
  assertPlatformClaimTxSafe,
  claimInviteStatus,
  computeExactNet,
  decodeStrKey,
  encodeStrKey,
  enrolmentPlan,
  exitGuidance,
  isAccountAddress,
  isContractAddress,
  sponsoredReserveXlm,
  validateClaimTokenShape,
} from "../../src/lib/seller/claim";

const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const WHATSAPP_ANDROID = `${CHROME_ANDROID} WhatsApp/2.24.1.78`;
const INSTAGRAM_ANDROID = `${CHROME_ANDROID} Instagram 312.0.0.46.98 Android`;
const ANDROID_WEBVIEW =
  "Mozilla/5.0 (Linux; Android 11; Infinix X657B Build/RP1A.200720.011; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0.0.0 Mobile Safari/537.36";
const IOS_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const IOS_WEBVIEW =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";

describe("webview detection + handoff (WhatsApp entry path is gate-deciding)", () => {
  it("detects WhatsApp / Instagram / generic Android WebView / iOS webview", () => {
    assert.equal(detectWebview(WHATSAPP_ANDROID), "whatsapp");
    assert.equal(detectWebview(INSTAGRAM_ANDROID), "instagram");
    assert.equal(detectWebview(ANDROID_WEBVIEW), "android-webview");
    assert.equal(detectWebview(IOS_WEBVIEW), "ios-webview");
  });
  it("does not flag real Chrome / Safari", () => {
    assert.equal(detectWebview(CHROME_ANDROID), "none");
    assert.equal(detectWebview(IOS_SAFARI), "none");
  });
  it("Android handoff is a Chrome intent with https fallback; iOS gets copy instructions", () => {
    const a = browserHandoff("https://houserules.example/seller/claim?t=abc", WHATSAPP_ANDROID);
    assert.match(a.href, /^intent:\/\/houserules\.example\/seller\/claim\?t=abc#Intent;scheme=https;package=com\.android\.chrome;/);
    assert.match(a.href, /S\.browser_fallback_url=https%3A%2F%2Fhouserules\.example/);
    const i = browserHandoff("https://houserules.example/seller/claim?t=abc", IOS_WEBVIEW);
    assert.equal(i.href, "https://houserules.example/seller/claim?t=abc");
    assert.match(i.instruction, /Copy this link/);
  });
  it("refuses non-https handoff URLs", () => {
    assert.throws(() => browserHandoff("http://houserules.example/x", CHROME_ANDROID));
  });
});

describe("capability routing: fallback is required design, not polish", () => {
  const base = { userAgent: CHROME_ANDROID, isSecureContext: true, hasPublicKeyCredential: true };
  it("webview -> handoff, never ceremony", () => {
    assert.equal(decideAuthRoute({ ...base, userAgent: WHATSAPP_ANDROID }).kind, "handoff-to-browser");
  });
  it("no platform authenticator (no screen lock) -> device-key fallback", () => {
    assert.equal(decideAuthRoute({ ...base, platformAuthenticatorAvailable: false }).kind, "device-key-fallback");
  });
  it("insecure context / no WebAuthn -> device-key fallback", () => {
    assert.equal(decideAuthRoute({ ...base, isSecureContext: false }).kind, "device-key-fallback");
    assert.equal(decideAuthRoute({ ...base, hasPublicKeyCredential: false }).kind, "device-key-fallback");
  });
  it("capable Chrome -> passkey", () => {
    assert.equal(decideAuthRoute({ ...base, platformAuthenticatorAvailable: true }).kind, "passkey");
  });
});

describe("RP ID / domain freeze tripwire", () => {
  it("derives RP ID from app URL host", () => {
    assert.equal(rpIdFromAppUrl("https://houserules.example/app"), "houserules.example");
    assert.throws(() => rpIdFromAppUrl("http://houserules.example"));
  });
  it("refuses enrolment before Austin freezes the domain", () => {
    assert.throws(
      () => assertRpFrozen({ appUrl: "https://preview-123.vercel.app", frozenRpId: undefined }),
      /not frozen/,
    );
  });
  it("refuses preview origin after freeze; accepts the frozen domain", () => {
    assert.throws(
      () => assertRpFrozen({ appUrl: "https://preview-123.vercel.app", frozenRpId: "houserules.example" }),
      /mismatch/,
    );
    assert.equal(
      assertRpFrozen({ appUrl: "https://houserules.example", frozenRpId: "houserules.example" }),
      "houserules.example",
    );
  });
  it("localhost only in explicit rehearsal", () => {
    assert.throws(() => assertRpFrozen({ appUrl: "http://localhost:3000", frozenRpId: undefined }));
    assert.equal(
      assertRpFrozen({ appUrl: "http://localhost:3000", frozenRpId: undefined, rehearsal: true }),
      "localhost",
    );
  });
});

describe("ceremony options + clientData checks", () => {
  const challenge = new Uint8Array(32).fill(7);
  it("registration options: platform authenticator, UV required, ES256 first", () => {
    const o = buildRegistrationOptions({
      rpId: "houserules.example",
      rpName: "HouseRules",
      userHandle: new Uint8Array([1, 2, 3]),
      userDisplayName: "Seller",
      challenge,
    }) as { rp: { id: string }; pubKeyCredParams: { alg: number }[]; authenticatorSelection: { userVerification: string }; attestation: string };
    assert.equal(o.rp.id, "houserules.example");
    assert.equal(o.pubKeyCredParams[0].alg, -7);
    assert.equal(o.authenticatorSelection.userVerification, "required");
    assert.equal(o.attestation, "none");
    assert.throws(() =>
      buildRegistrationOptions({
        rpId: "x.example", rpName: "x", userHandle: new Uint8Array([1]),
        userDisplayName: "x", challenge: new Uint8Array(4),
      }),
    );
  });
  it("authentication options carry rpId + challenge", () => {
    const o = buildAuthenticationOptions({ rpId: "houserules.example", challenge }) as { rpId: string; userVerification: string };
    assert.equal(o.rpId, "houserules.example");
    assert.equal(o.userVerification, "required");
  });
  it("clientData: matching type/origin/challenge passes; replay fails", () => {
    const cd = new TextEncoder().encode(
      JSON.stringify({
        type: "webauthn.get",
        challenge: bytesToBase64Url(challenge),
        origin: "https://houserules.example",
      }),
    );
    assert.deepEqual(
      checkClientData(cd, { type: "webauthn.get", challenge, origin: "https://houserules.example" }),
      { ok: true },
    );
    const replay = checkClientData(cd, {
      type: "webauthn.get",
      challenge: new Uint8Array(32).fill(9),
      origin: "https://houserules.example",
    });
    assert.equal(replay.ok, false);
  });
  it("base64url round-trips and rejects garbage", () => {
    const b = new Uint8Array([0, 255, 16, 99, 128]);
    assert.deepEqual(base64UrlToBytes(bytesToBase64Url(b)), b);
    assert.throws(() => base64UrlToBytes("not!base64"));
  });
  it("error classification drives fallback UX", () => {
    assert.equal(classifyCeremonyError({ name: "NotAllowedError" }), "user-cancelled-or-timeout");
    assert.equal(classifyCeremonyError({ name: "InvalidStateError" }), "already-enrolled");
    assert.equal(classifyCeremonyError({ name: "SecurityError" }), "not-supported");
    assert.equal(classifyCeremonyError(new Error("x")), "unknown");
  });
  it("ceremony wrapper refuses webview even if UI forgets to route", async () => {
    let called = false;
    const fake = { create: async () => { called = true; return {}; }, get: async () => ({}) };
    await assert.rejects(
      enrolPasskey({ credentials: fake, userAgent: WHATSAPP_ANDROID, options: {} }),
      /webview/,
    );
    assert.equal(called, false);
  });
});

describe("PIN policy + unlock backoff", () => {
  it("accepts non-trivial 4-6 digit PINs, rejects trivial/runs/repeats", () => {
    assert.equal(validatePin("7392").ok, true);
    assert.equal(validatePin("739201").ok, true);
    for (const bad of ["1234", "4321", "1111", "123456", "3456", "9876", "12", "1234567", "12a4"]) {
      assert.equal(validatePin(bad).ok, false, bad);
    }
  });
  it("backoff grows and wipes at 10 failures; success resets", () => {
    let s = { failedAttempts: 0, lockedUntilMs: 0 };
    let wipe = false;
    for (let i = 0; i < 10; i++) {
      const r = nextUnlockState(s, false, 1_000_000);
      s = r.state; wipe = r.wipe;
    }
    assert.equal(s.failedAttempts, 10);
    assert.equal(wipe, true);
    assert.equal(unlockAllowed(s, 1_000_000), false);
    assert.equal(unlockAllowed(s, s.lockedUntilMs), true);
    assert.deepEqual(nextUnlockState(s, true, 0).state, { failedAttempts: 0, lockedUntilMs: 0 });
  });
});

describe("device key: enrol, unlock, sign, wrong PIN, PIN change (real WebCrypto)", () => {
  it("full round-trip; record holds ciphertext only; public half may leave device", async () => {
    assert.equal(await deviceKeySupported(), true, "Node WebCrypto Ed25519 expected");
    const record = await enrolDeviceKey({ pin: "7392", iterations: PBKDF2_MIN_ITERATIONS });
    assertDeviceKeyRecord(record);
    assert.equal(JSON.stringify(record).includes("7392"), false);
    assertOnlyPublicMaterial({ publicKey: record.publicKey, role: "spender" });
    assert.throws(() => assertOnlyPublicMaterial({ ciphertext: record.ciphertext }), /never leaves/);
    assert.throws(() => assertOnlyPublicMaterial({ pin: "7392" }), /never leaves/);

    const unlocked = await unlockDeviceKey({ record, pin: "7392" });
    assert.equal(unlocked.publicKeyRaw.length, 32);
    const msg = new TextEncoder().encode("pay approved seller");
    const sig = await unlocked.sign(msg);
    assert.equal(sig.length, 64);
    assert.equal(
      await verifyDeviceSignature({ publicKeyRaw: unlocked.publicKeyRaw, signature: sig, data: msg }),
      true,
    );
    assert.equal(
      await verifyDeviceSignature({
        publicKeyRaw: unlocked.publicKeyRaw, signature: sig,
        data: new TextEncoder().encode("pay someone else"),
      }),
      false,
    );
  });
  it("wrong PIN refuses; tampered ciphertext refuses; weak KDF record refuses", async () => {
    const record = await enrolDeviceKey({ pin: "7392", iterations: PBKDF2_MIN_ITERATIONS });
    await assert.rejects(unlockDeviceKey({ record, pin: "7393" }), WrongPinError);
    const tampered = { ...record, ciphertext: record.ciphertext.replace(/^./, record.ciphertext[0] === "A" ? "B" : "A") };
    await assert.rejects(unlockDeviceKey({ record: tampered, pin: "7392" }), WrongPinError);
    assert.throws(
      () => assertDeviceKeyRecord({ ...record, kdf: { ...record.kdf, iterations: 1000 } }),
      /below floor/,
    );
    await assert.rejects(enrolDeviceKey({ pin: "1234" }), /too easy/);
  });
  it("PIN change keeps the same public key (no on-chain re-registration)", async () => {
    const record = await enrolDeviceKey({ pin: "7392", iterations: PBKDF2_MIN_ITERATIONS });
    const changed = await changePin({ record, oldPin: "7392", newPin: "581904" });
    assert.equal(changed.publicKey, record.publicKey);
    assert.notEqual(changed.ciphertext, record.ciphertext);
    await assert.rejects(unlockDeviceKey({ record: changed, pin: "7392" }), WrongPinError);
    const unlocked = await unlockDeviceKey({ record: changed, pin: "581904" });
    assert.equal(unlocked.publicKeyRaw.length, 32);
  });
  it("two enrolments never share salt/IV/key", async () => {
    const a = await enrolDeviceKey({ pin: "7392", iterations: PBKDF2_MIN_ITERATIONS });
    const b = await enrolDeviceKey({ pin: "7392", iterations: PBKDF2_MIN_ITERATIONS });
    assert.notEqual(a.publicKey, b.publicKey);
    assert.notEqual(a.kdf.salt, b.kdf.salt);
    assert.notEqual(a.cipher.iv, b.cipher.iv);
  });
});

describe("seller claim: StrKey, token, sequencing, platform guard", () => {
  it("StrKey encode/decode round-trips; checksum catches typos; G vs C distinguished", () => {
    const payload = new Uint8Array(32).map((_, i) => i);
    const g = accountAddressFromPublicKey(payload);
    assert.equal(g.length, 56);
    assert.equal(g[0], "G");
    assert.equal(isAccountAddress(g), true);
    assert.equal(isContractAddress(g), false);
    assert.deepEqual(decodeStrKey(g).payload, payload);
    const c = encodeStrKey(16, payload);
    assert.equal(c[0], "C");
    assert.equal(isContractAddress(c), true);
    const typo = g.slice(0, 10) + (g[10] === "A" ? "B" : "A") + g.slice(11);
    assert.equal(isAccountAddress(typo), false);
  });
  it("known vector: all-zero payload account address", () => {
    // Independently known Stellar StrKey for 32 zero bytes.
    assert.equal(
      accountAddressFromPublicKey(new Uint8Array(32)),
      "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    );
  });
  it("claim token shape + invite expiry/single-use", () => {
    assert.equal(validateClaimTokenShape("a".repeat(43)).ok, true);
    assert.equal(validateClaimTokenShape("short").ok, false);
    const invite = { inviteId: "inv1", expiresAtMs: 2000, sellerDisplayName: "Ada", invitedBy: "Austin" };
    assert.equal(claimInviteStatus(invite, 1000, false).ok, true);
    assert.equal(claimInviteStatus(invite, 3000, false).ok, false);
    assert.equal(claimInviteStatus(invite, 1000, true).ok, false);
  });
  it("enrolment plan: key before account before allowlist before first payment", () => {
    for (const kind of ["classic-ed25519", "smart-passkey"] as const) {
      const ids = enrolmentPlan(kind).map((s) => s.id);
      assert.equal(ids[0], "open-claim-link");
      assert.equal(ids[ids.length - 1], "first-payment-receipt");
      assert.ok(ids.indexOf("payer-allowlists") > ids.indexOf("confirm-onchain"));
    }
    assert.equal(sponsoredReserveXlm("classic-ed25519", 0.5), 1.5);
    assert.equal(sponsoredReserveXlm("smart-passkey", 0.5), null);
  });
  it("platform guard: sponsored sandwich passes; principal-moving ops refused", () => {
    const seller = accountAddressFromPublicKey(new Uint8Array(32).fill(1));
    const sponsor = accountAddressFromPublicKey(new Uint8Array(32).fill(2));
    assertPlatformClaimTxSafe({
      sellerAddress: seller, sponsorAddress: sponsor,
      ops: [
        { kind: "beginSponsoringFutureReserves", source: sponsor },
        { kind: "createAccount", startingBalanceXlm: 0 },
        { kind: "changeTrust", source: seller, assetCode: "USDC", trustLimit: "1000000" },
        { kind: "endSponsoringFutureReserves", source: seller },
      ],
    });
    for (const bad of [
      { kind: "payment", source: seller },
      { kind: "setOptions", source: seller },
      { kind: "accountMerge", source: seller },
      { kind: "invokeHostFunction", source: sponsor },
      { kind: "createAccount", startingBalanceXlm: 1 },
      { kind: "changeTrust", source: sponsor, assetCode: "USDC", trustLimit: "10" },
      { kind: "changeTrust", source: seller, assetCode: "USDC", trustLimit: "0" },
    ]) {
      assert.throws(
        () => assertPlatformClaimTxSafe({ sellerAddress: seller, sponsorAddress: sponsor, ops: [bad] }),
        Error,
        JSON.stringify(bad),
      );
    }
  });
});

describe("exact-net exit quote arithmetic (formula only; venue facts LIVE-UNVERIFIED)", () => {
  const now = 1_000_000;
  it("itemises costs, HouseRules fee always 0, net = gross - costs", () => {
    // Illustrative arithmetic check ONLY — not a venue quote.
    const q = computeExactNet({
      grossUsdc: 10, quotedNgnPerUsdc: 1000, withdrawalFeeNgn: 107.5,
      stampDutyNgn: 0, otherCostsNgn: 0, quoteExpiresAtMs: now + 60_000, nowMs: now,
    });
    assert.equal(q.ok, true);
    if (q.ok) {
      assert.equal(q.grossNgn, 10_000);
      assert.equal(q.exactNetNgn, 9_892.5);
      assert.equal(q.houseRulesFeeNgn, 0);
    }
  });
  it("no live quote -> refuse, never estimate; expired quote -> refuse", () => {
    assert.equal(computeExactNet({
      grossUsdc: 10, quotedNgnPerUsdc: null, withdrawalFeeNgn: 107.5,
      stampDutyNgn: 0, otherCostsNgn: 0, quoteExpiresAtMs: now + 1, nowMs: now,
    }).ok, false);
    assert.equal(computeExactNet({
      grossUsdc: 10, quotedNgnPerUsdc: 1000, withdrawalFeeNgn: 107.5,
      stampDutyNgn: 0, otherCostsNgn: 0, quoteExpiresAtMs: now - 1, nowMs: now,
    }).ok, false);
  });
  it("fees eating the whole amount -> accumulate guidance, not a negative net", () => {
    assert.equal(computeExactNet({
      grossUsdc: 0.05, quotedNgnPerUsdc: 1000, withdrawalFeeNgn: 107.5,
      stampDutyNgn: 0, otherCostsNgn: 0, quoteExpiresAtMs: now + 1, nowMs: now,
    }).ok, false);
    assert.equal(exitGuidance(5_000), "accumulate");
    assert.equal(exitGuidance(10_000), "quote-ok");
  });
});
