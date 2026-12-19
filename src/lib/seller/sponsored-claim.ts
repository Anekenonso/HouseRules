/**
 * Sponsored seller claim sandwich — pure builders/validators.
 *
 * One classic transaction, source = sponsor (pays fee, carries the
 * account + USDC-trustline reserves), signed by sponsor AND seller:
 *   1. beginSponsoringFutureReserves(seller)   [source: sponsor]
 *   2. createAccount(seller, startingBalance 0) [source: sponsor]
 *   3. changeTrust(USDC)                        [source: seller]
 *   4. endSponsoringFutureReserves              [source: seller]
 * Seller holds 0 XLM before, during, and after. Proven on testnet
 * 2026-12-19 (scripts/sponsored-claim-spike.mjs, docs/SELLER-CLAIM.md).
 *
 * The validator is the platform-principal guard for this path: the
 * server co-signs ONLY this exact shape, so a tampered envelope can
 * never turn the sponsor signature into a payment, signer change,
 * merge, or trustline removal against the seller.
 */
import {
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  type Account,
  type Transaction,
} from "@stellar/stellar-sdk";

/** Total fee cap for the 4-op sandwich (0.1 XLM), sponsor-paid. */
export const CLAIM_SANDWICH_FEE_CAP_STROOPS = 1_000_000n;
// TransactionBuilder fee is per operation: 4 ops x 250k = 1M total.
const CLAIM_SANDWICH_FEE_PER_OP = "250000";

export function buildClaimSandwichTx(args: {
  sponsorAccount: Account;
  sponsorAddress: string;
  sellerAddress: string;
  usdcIssuer: string;
  networkPassphrase?: string;
}): Transaction {
  return new TransactionBuilder(args.sponsorAccount, {
    fee: CLAIM_SANDWICH_FEE_PER_OP,
    networkPassphrase: args.networkPassphrase ?? Networks.TESTNET,
  })
    .addOperation(
      Operation.beginSponsoringFutureReserves({
        sponsoredId: args.sellerAddress,
        source: args.sponsorAddress,
      }),
    )
    .addOperation(
      Operation.createAccount({
        destination: args.sellerAddress,
        startingBalance: "0",
        source: args.sponsorAddress,
      }),
    )
    .addOperation(
      Operation.changeTrust({
        asset: new Asset("USDC", args.usdcIssuer),
        source: args.sellerAddress,
      }),
    )
    .addOperation(
      Operation.endSponsoringFutureReserves({ source: args.sellerAddress }),
    )
    .setTimeout(300)
    .build();
}

type ParsedOp = Transaction["operations"][number] & {
  sponsoredId?: string;
  destination?: string;
  startingBalance?: string;
  line?: { code?: string; issuer?: string };
};

/** Throws unless tx is exactly the sponsored claim sandwich. */
export function assertClaimSandwichTx(
  tx: Transaction,
  args: { sponsorAddress: string; sellerAddress: string; usdcIssuer: string },
): void {
  if (tx.source !== args.sponsorAddress) {
    throw new Error("claim envelope source is not the sponsor");
  }
  if (BigInt(tx.fee) > CLAIM_SANDWICH_FEE_CAP_STROOPS) {
    throw new Error("claim envelope fee exceeds cap");
  }
  const ops = tx.operations as ParsedOp[];
  if (ops.length !== 4) throw new Error("claim envelope must have exactly 4 operations");
  const [begin, create, trust, end] = ops;
  // Op source is undefined when it equals the tx source (sponsor).
  const sponsorSourced = (op: ParsedOp) =>
    op.source === undefined || op.source === args.sponsorAddress;
  if (
    begin.type !== "beginSponsoringFutureReserves" ||
    !sponsorSourced(begin) ||
    begin.sponsoredId !== args.sellerAddress
  ) {
    throw new Error("claim envelope op 1 is not begin-sponsoring for this seller");
  }
  if (
    create.type !== "createAccount" ||
    !sponsorSourced(create) ||
    create.destination !== args.sellerAddress ||
    Number(create.startingBalance) !== 0
  ) {
    throw new Error("claim envelope op 2 is not a 0 XLM create for this seller");
  }
  if (
    trust.type !== "changeTrust" ||
    trust.source !== args.sellerAddress ||
    trust.line?.code !== "USDC" ||
    trust.line?.issuer !== args.usdcIssuer
  ) {
    throw new Error("claim envelope op 3 is not the seller USDC trustline");
  }
  if (end.type !== "endSponsoringFutureReserves" || end.source !== args.sellerAddress) {
    throw new Error("claim envelope op 4 is not end-sponsoring for this seller");
  }
}

/** True when the seller's own signature over the tx hash is present. */
export function hasSellerSignature(tx: Transaction, sellerAddress: string): boolean {
  const seller = Keypair.fromPublicKey(sellerAddress);
  const hash = tx.hash();
  return tx.signatures.some((sig) => {
    try {
      const raw = sig as unknown as {
        signature: Buffer | { value: Uint8Array } | (() => Buffer);
      };
      const bytes =
        typeof raw.signature === "function"
          ? raw.signature()
          : Buffer.isBuffer(raw.signature)
            ? raw.signature
            : Buffer.from(raw.signature.value);
      return seller.verify(hash, Buffer.from(bytes));
    } catch {
      return false;
    }
  });
}
