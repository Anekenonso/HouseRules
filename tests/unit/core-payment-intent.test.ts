import { describe, expect, it } from "vitest";
import {
  InMemoryIntentDedupeStore,
  createPaymentIntent,
  deriveIdempotencyKey,
  intentFingerprint,
  isIdempotencyKey,
  sha256Hex,
} from "@/lib/core";

const T0 = "2026-12-15T10:00:00.000Z";
const T1 = "2026-12-15T10:01:00.000Z";
const HASH = "a".repeat(64);
const HASH2 = "b".repeat(64);

const base = {
  householdId: "hh_1",
  spenderId: "spender_chidi",
  sellerId: "seller_adaeze",
  amountKobo: 245_000,
  clientNonce: "tap-0001-abcd",
};

describe("sha256 (pure, cross-platform)", () => {
  it("matches FIPS test vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("idempotency key derivation", () => {
  it("is deterministic for the same intended payment (retry-safe)", () => {
    expect(deriveIdempotencyKey(base)).toBe(deriveIdempotencyKey({ ...base }));
    expect(isIdempotencyKey(deriveIdempotencyKey(base))).toBe(true);
  });

  it("changes with nonce, amount, seller, spender, or household", () => {
    const key = deriveIdempotencyKey(base);
    expect(deriveIdempotencyKey({ ...base, clientNonce: "tap-0002-abcd" })).not.toBe(key);
    expect(deriveIdempotencyKey({ ...base, amountKobo: 245_001 })).not.toBe(key);
    expect(deriveIdempotencyKey({ ...base, sellerId: "seller_other" })).not.toBe(key);
    expect(deriveIdempotencyKey({ ...base, spenderId: "spender_other" })).not.toBe(key);
    expect(deriveIdempotencyKey({ ...base, householdId: "hh_2" })).not.toBe(key);
  });

  it("requires a real nonce and positive integer kobo", () => {
    expect(() => deriveIdempotencyKey({ ...base, clientNonce: "short" })).toThrow();
    expect(() => deriveIdempotencyKey({ ...base, amountKobo: 0 })).toThrow();
    expect(() => deriveIdempotencyKey({ ...base, amountKobo: 10.5 })).toThrow();
  });
});

describe("createPaymentIntent (shared contract shape)", () => {
  it("derives the key from the nonce and trims the note", () => {
    const intent = createPaymentIntent({ ...base, note: "  school fabric  " });
    expect(intent).toEqual({
      idempotencyKey: deriveIdempotencyKey(base),
      householdId: "hh_1",
      spenderId: "spender_chidi",
      sellerId: "seller_adaeze",
      amountKobo: 245_000,
      note: "school fabric",
    });
  });

  it("note is excluded from identity: rewording on retry is the same payment", () => {
    const a = createPaymentIntent({ ...base, note: "fabric" });
    const b = createPaymentIntent({ ...base, note: "fabric for school" });
    expect(a.idempotencyKey).toBe(b.idempotencyKey);
    expect(intentFingerprint(a)).toBe(intentFingerprint(b));
  });

  it("empty note is omitted; overlong note and bad keys are refused", () => {
    expect(createPaymentIntent({ ...base, note: "   " }).note).toBeUndefined();
    expect(() => createPaymentIntent({ ...base, note: "x".repeat(141) })).toThrow();
    expect(() =>
      createPaymentIntent({ ...base, clientNonce: undefined as never, idempotencyKey: "nope" } as never),
    ).toThrow();
  });
});

describe("InMemoryIntentDedupeStore", () => {
  it("claims once; replay returns the original record", async () => {
    const store = new InMemoryIntentDedupeStore();
    const intent = createPaymentIntent(base);
    const first = await store.claim(intent, T0);
    const replay = await store.claim(intent, T1);
    expect(first.created).toBe(true);
    expect(first.record).toMatchObject({ status: "created", txHash: null, createdAt: T0 });
    expect(replay.created).toBe(false);
    expect(replay.record.createdAt).toBe(T0);
    expect(await store.listByHousehold("hh_1")).toHaveLength(1);
    expect(await store.listByHousehold("hh_other")).toHaveLength(0);
  });

  it("same key with a different payload is a conflict, never merged", async () => {
    const store = new InMemoryIntentDedupeStore();
    const intent = createPaymentIntent(base);
    await store.claim(intent, T0);
    await expect(
      store.claim({ ...intent, amountKobo: 999_000 }, T1),
    ).rejects.toMatchObject({ code: "idempotency_conflict" });
    await expect(store.claim({ ...intent, sellerId: "seller_other" }, T1)).rejects.toMatchObject({
      code: "idempotency_conflict",
    });
    // Same payload, reworded note: fine, original wins.
    const replay = await store.claim({ ...intent, note: "reworded" }, T1);
    expect(replay.created).toBe(false);
  });

  it("submitted -> confirmed keeps one hash; terminal states are final", async () => {
    const store = new InMemoryIntentDedupeStore();
    const intent = createPaymentIntent(base);
    await store.claim(intent, T0);
    const submitted = await store.markSubmitted(intent.idempotencyKey, HASH, T0);
    expect(submitted).toMatchObject({ status: "submitted", txHash: HASH });
    // Resubmitting the same envelope is allowed; a different hash is not.
    await expect(store.markSubmitted(intent.idempotencyKey, HASH, T1)).resolves.toMatchObject({
      status: "submitted",
    });
    await expect(store.markSubmitted(intent.idempotencyKey, HASH2, T1)).rejects.toMatchObject({
      code: "invalid_intent_transition",
    });
    await expect(store.markConfirmed(intent.idempotencyKey, HASH2, T1)).rejects.toThrow();
    const confirmed = await store.markConfirmed(intent.idempotencyKey, HASH, T1);
    expect(confirmed.status).toBe("confirmed");
    await expect(store.markRefused(intent.idempotencyKey, "over_cap", T1)).rejects.toMatchObject({
      code: "invalid_intent_transition",
    });
  });

  it("simulated refusal has no hash; submitted refusal keeps its hash", async () => {
    const store = new InMemoryIntentDedupeStore();
    const simulated = createPaymentIntent(base);
    await store.claim(simulated, T0);
    const refused = await store.markRefused(simulated.idempotencyKey, "over_cap", T1);
    expect(refused).toMatchObject({ status: "refused", txHash: null, refusalReason: "over_cap" });

    const submitted = createPaymentIntent({ ...base, clientNonce: "tap-0009-abcd" });
    await store.claim(submitted, T0);
    await store.markSubmitted(submitted.idempotencyKey, HASH, T0);
    const refusedOnChain = await store.markRefused(
      submitted.idempotencyKey,
      "unapproved_seller",
      T1,
      HASH,
    );
    expect(refusedOnChain.txHash).toBe(HASH);
  });

  it("unknown keys and malformed hashes are refused", async () => {
    const store = new InMemoryIntentDedupeStore();
    const intent = createPaymentIntent(base);
    await expect(store.markConfirmed(intent.idempotencyKey, HASH, T0)).rejects.toMatchObject({
      code: "intent_not_found",
    });
    await store.claim(intent, T0);
    await expect(store.markSubmitted(intent.idempotencyKey, "not-a-hash", T0)).rejects.toThrow();
    await expect(store.markRefused(intent.idempotencyKey, "  ", T0)).rejects.toThrow();
    expect(await store.get("hrpay_missing")).toBeNull();
  });
});
