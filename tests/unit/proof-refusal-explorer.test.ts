import { describe, expect, it } from "vitest";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  decodeRefusal,
  extractRefusalCode,
  isKnownRefusalCode,
  refusalCopy,
  refusalReasonFromCode,
} from "@/lib/stellar/refusal";
import {
  explorerAccountUrl,
  explorerContractUrl,
  explorerTxUrl,
  explorerTxUrlOrNull,
  isTxHash,
  normalizeTxHash,
  shortTxHash,
} from "@/lib/stellar/explorer";

const HASH = "56a50de5eee799e0f40e9c617f69f9b89a3069cd78b6d61df72d9bce942a88c6";

describe("refusal decode from numeric codes", () => {
  it("maps 4108/3221/3016/3000 to distinct plain reasons", () => {
    expect(refusalReasonFromCode(4108)).toBe("unapproved_seller");
    expect(refusalReasonFromCode(3221)).toBe("over_cap");
    expect(refusalReasonFromCode(3016)).toBe("paused");
    expect(refusalReasonFromCode(3000)).toBe("revoked");
    expect(refusalReasonFromCode("4108")).toBe("unapproved_seller");
    expect(decodeRefusal(3221)).toMatchObject({
      code: 3221,
      errorName: "SpendingLimitExceeded",
      reason: "over_cap",
    });
    expect(decodeRefusal(3016)?.title).toBe("Spending is paused");
    expect(decodeRefusal(3000)?.title).toBe("Spending permission removed");
  });
  it("extracts codes from diagnostic text, ignores unrelated numbers", () => {
    expect(extractRefusalCode("Error(Contract, #4108)")).toBe(4108);
    expect(extractRefusalCode("host error: contract error 3221 raised")).toBe(3221);
    expect(extractRefusalCode("ledger 6263480 fee 82514")).toBeNull();
    expect(decodeRefusal("Error(Contract, #3000)")?.reason).toBe("revoked");
  });
  it("unknown codes are null, never guessed; legacy string codes still work", () => {
    expect(refusalReasonFromCode(9999)).toBeNull();
    expect(decodeRefusal(1234)).toBeNull();
    expect(isKnownRefusalCode(4108)).toBe(true);
    expect(isKnownRefusalCode("4108")).toBe(false);
    expect(refusalReasonFromCode("recipient_not_allowed")).toBe("unapproved_seller");
    expect(refusalReasonFromCode("paused")).toBe("revoked_or_paused");
    expect(refusalCopy(4108)?.title).toBe("Seller not approved");
  });
});

describe("explorer URLs (per network)", () => {
  it("builds tx/account/contract URLs and normalizes hash case", () => {
    expect(explorerTxUrl(HASH.toUpperCase())).toBe(
      `https://stellar.expert/explorer/testnet/tx/${HASH}`,
    );
    const account = Keypair.random().publicKey();
    expect(explorerAccountUrl(account)).toContain(`/testnet/account/${account}`);
    const contract = StrKey.encodeContract(Buffer.alloc(32, 9));
    expect(explorerContractUrl(contract)).toContain(`/testnet/contract/${contract}`);
    expect(shortTxHash(HASH)).toBe("56a50de5eee7…a88c6");
    // Mainnet rows link to the public explorer, never testnet.
    expect(explorerTxUrl(HASH, "mainnet")).toBe(
      `https://stellar.expert/explorer/public/tx/${HASH}`,
    );
    expect(explorerAccountUrl(account, "mainnet")).toContain(`/public/account/${account}`);
    expect(explorerContractUrl(contract, "mainnet")).toContain(`/public/contract/${contract}`);
  });
  it("rejects malformed hashes/addresses; null hash has no URL", () => {
    expect(isTxHash(HASH)).toBe(true);
    expect(isTxHash("abc")).toBe(false);
    expect(normalizeTxHash(null)).toBeNull();
    expect(explorerTxUrlOrNull(null)).toBeNull();
    expect(() => explorerTxUrl("not-a-hash")).toThrow();
    expect(() => explorerAccountUrl("GARBAGE")).toThrow();
    expect(() => explorerContractUrl(Keypair.random().publicKey())).toThrow();
  });
});
