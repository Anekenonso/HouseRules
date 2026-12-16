import { describe, it } from "vitest";
import assert from "node:assert/strict";
import {
  deviceKeyStorageKey,
  enrolPath,
  FROZEN_ORIGIN,
  originVerdict,
  parseEnrolRole,
  passkeyStorageKey,
} from "../../src/lib/auth/enrol-surface";

describe("enrol surface routing + frozen-origin guard", () => {
  it("parses roles, defaulting to payer", () => {
    assert.equal(parseEnrolRole("spender"), "spender");
    assert.equal(parseEnrolRole("seller"), "seller");
    assert.equal(parseEnrolRole("payer"), "payer");
    assert.equal(parseEnrolRole("admin"), "payer");
    assert.equal(parseEnrolRole(null), "payer");
  });

  it("builds role enrol paths on the frozen origin", () => {
    assert.equal(enrolPath("seller"), "/enrol?role=seller");
    assert.equal(`${FROZEN_ORIGIN}${enrolPath("payer")}`, "https://houserules-pay.vercel.app/enrol?role=payer");
  });

  it("allows only the frozen origin for tester enrolment", () => {
    assert.deepEqual(originVerdict("houserules-pay.vercel.app"), {
      kind: "frozen",
      rpId: "houserules-pay.vercel.app",
    });
    assert.equal(originVerdict("houserules-git-feat.vercel.app").kind, "blocked");
    assert.equal(originVerdict("houserules-eosin.vercel.app").kind, "blocked");
    assert.equal(originVerdict("localhost").kind, "localhost-rehearsal");
  });

  it("keeps per-role storage keys separate", () => {
    assert.notEqual(passkeyStorageKey("payer"), passkeyStorageKey("spender"));
    assert.notEqual(deviceKeyStorageKey("seller"), passkeyStorageKey("seller"));
  });
});
