import { describe, expect, it } from "vitest";
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  assertClaimSandwichTx,
  buildClaimSandwichTx,
  hasSellerSignature,
} from "@/lib/seller/sponsored-claim";

const sponsor = Keypair.random();
const seller = Keypair.random();
const ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const args = {
  sponsorAddress: sponsor.publicKey(),
  sellerAddress: seller.publicKey(),
  usdcIssuer: ISSUER,
};

function sandwich() {
  return buildClaimSandwichTx({
    sponsorAccount: new Account(sponsor.publicKey(), "1"),
    ...args,
  });
}

describe("sponsored claim sandwich", () => {
  it("builds the exact 4-op 0 XLM shape and validates", () => {
    const tx = sandwich();
    expect(tx.source).toBe(sponsor.publicKey());
    expect(tx.operations.map((op) => op.type)).toEqual([
      "beginSponsoringFutureReserves",
      "createAccount",
      "changeTrust",
      "endSponsoringFutureReserves",
    ]);
    expect(() => assertClaimSandwichTx(tx, args)).not.toThrow();
  });

  it("detects the seller signature only when seller signed", () => {
    const unsigned = sandwich();
    expect(hasSellerSignature(unsigned, seller.publicKey())).toBe(false);
    const signed = sandwich();
    signed.sign(seller);
    expect(hasSellerSignature(signed, seller.publicKey())).toBe(true);
    const sponsorOnly = sandwich();
    sponsorOnly.sign(sponsor);
    expect(hasSellerSignature(sponsorOnly, seller.publicKey())).toBe(false);
  });

  it("rejects a tampered envelope that pays the sponsor", () => {
    const tx = new TransactionBuilder(new Account(sponsor.publicKey(), "1"), {
      fee: "250000",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.beginSponsoringFutureReserves({ sponsoredId: seller.publicKey() }),
      )
      .addOperation(
        Operation.createAccount({ destination: seller.publicKey(), startingBalance: "0" }),
      )
      .addOperation(
        Operation.payment({
          destination: sponsor.publicKey(),
          asset: new Asset("USDC", ISSUER),
          amount: "1",
          source: seller.publicKey(),
        }),
      )
      .addOperation(Operation.endSponsoringFutureReserves({ source: seller.publicKey() }))
      .setTimeout(300)
      .build();
    expect(() => assertClaimSandwichTx(tx, args)).toThrow(/trustline/);
  });

  it("rejects nonzero starting balance and wrong seller", () => {
    const tx = new TransactionBuilder(new Account(sponsor.publicKey(), "1"), {
      fee: "250000",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.beginSponsoringFutureReserves({ sponsoredId: seller.publicKey() }),
      )
      .addOperation(
        Operation.createAccount({ destination: seller.publicKey(), startingBalance: "2" }),
      )
      .addOperation(
        Operation.changeTrust({
          asset: new Asset("USDC", ISSUER),
          source: seller.publicKey(),
        }),
      )
      .addOperation(Operation.endSponsoringFutureReserves({ source: seller.publicKey() }))
      .setTimeout(300)
      .build();
    expect(() => assertClaimSandwichTx(tx, args)).toThrow(/0 XLM/);
    expect(() =>
      assertClaimSandwichTx(sandwich(), { ...args, sellerAddress: sponsor.publicKey() }),
    ).toThrow();
  });
});
