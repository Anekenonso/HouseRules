/** Browser chain helpers: simulate, sign auth locally, return envelope XDR. */
import {
  Address,
  Asset,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { signAuthEntryWithSigners, signerToScVal, type AuthDigestSigner } from "smart-account-kit";
import { recipientScVal } from "@/lib/stellar/kit-adapter";
import { contractSigner } from "@/lib/auth/signer-identity";
import { TESTNET, type SignerIdentity } from "./constants";

export const server = new rpc.Server(TESTNET.rpcUrl);

async function build(source: string, op: ReturnType<typeof Operation.invokeContractFunction>) {
  return new TransactionBuilder(await server.getAccount(source), {
    fee: "1000000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(120)
    .build();
}

async function signInvoke(args: {
  relayerPublicKey: string;
  account: string;
  contract: string;
  fn: string;
  invokeArgs: xdr.ScVal[];
  ruleId: number;
  signer: AuthDigestSigner;
  submitRefusal?: boolean;
}): Promise<string> {
  const op = (auth: xdr.SorobanAuthorizationEntry[]) =>
    Operation.invokeContractFunction({
      contract: args.contract,
      function: args.fn,
      args: args.invokeArgs,
      auth,
    });
  const tx0 = await build(args.relayerPublicKey, op([]));
  const sim0 = await server.simulateTransaction(tx0);
  if (rpc.Api.isSimulationError(sim0)) throw new Error(sim0.error);
  const entry = (sim0.result?.auth ?? []).find((candidate) => {
    const creds =
      (candidate.credentials as unknown as { address?: xdr.SorobanAddressCredentials; addressV2?: xdr.SorobanAddressCredentials })
        .address ??
      (candidate.credentials as unknown as { addressV2?: xdr.SorobanAddressCredentials }).addressV2;
    return creds && Address.fromScAddress(creds.address).toString() === args.account;
  });
  if (!entry) throw new Error("simulation returned no smart-account auth entry");
  const expiration = (await server.getLatestLedger()).sequence + 100;
  const signed = await signAuthEntryWithSigners(entry, [args.signer], {
    networkPassphrase: Networks.TESTNET,
    authDigestScheme: "preimage-v1",
    contextRuleIds: [args.ruleId],
    expiration,
  });
  const tx1 = await build(args.relayerPublicKey, op([signed]));
  const sim1 = await server.simulateTransaction(tx1);
  if (rpc.Api.isSimulationError(sim1)) {
    if (!args.submitRefusal) throw new Error(sim1.error);
    const assembled = rpc.assembleTransaction(tx0, sim0).build();
    const refusal = new TransactionBuilder(await server.getAccount(args.relayerPublicKey), {
      fee: assembled.fee,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.invokeHostFunction({
          func: (assembled.operations[0] as { func: xdr.HostFunction }).func,
          auth: [signed],
        }),
      )
      .setSorobanData(
        ((assembled.toEnvelope() as xdr.TransactionEnvelopeTx).v1.tx.ext as {
          sorobanData: xdr.SorobanTransactionData;
        }).sorobanData,
      )
      .setTimeout(120)
      .build();
    return refusal.toXDR();
  }
  return rpc.assembleTransaction(tx1, sim1).build().toXDR();
}

export async function buildPaymentEnvelope(args: {
  relayerPublicKey: string;
  account: string;
  seller: string;
  amountStroops: bigint;
  signer: AuthDigestSigner;
  submitRefusal?: boolean;
}): Promise<string> {
  return signInvoke({
    ...args,
    contract: TESTNET.usdcSac,
    fn: "transfer",
    invokeArgs: [
      Address.fromString(args.account).toScVal(),
      Address.fromString(args.seller).toScVal(),
      nativeToScVal(args.amountStroops, { type: "i128" }),
    ],
    ruleId: TESTNET.spenderRuleId,
  });
}

export type AdminAction = "pause" | "resume" | "revoke" | "add-seller" | "remove-seller";

export async function buildAdminEnvelope(args: {
  relayerPublicKey: string;
  account: string;
  action: AdminAction;
  signer: AuthDigestSigner;
  spenderIdentity?: SignerIdentity;
  sellerAddress?: string;
}): Promise<string> {
  if (args.action === "add-seller" || args.action === "remove-seller") {
    if (!args.sellerAddress) throw new Error("seller address missing");
    return signInvoke({
      relayerPublicKey: args.relayerPublicKey,
      account: args.account,
      contract: TESTNET.recipientGuard,
      fn: args.action === "add-seller" ? "add_recipient" : "remove_recipient",
      invokeArgs: [
        Address.fromString(args.account).toScVal(),
        nativeToScVal(TESTNET.spenderRuleId, { type: "u32" }),
        recipientScVal(args.sellerAddress),
      ],
      ruleId: TESTNET.ownerRuleId,
      signer: args.signer,
    });
  }
  if (args.action === "revoke") {
    return signInvoke({
      relayerPublicKey: args.relayerPublicKey,
      account: args.account,
      contract: args.account,
      fn: "remove_context_rule",
      invokeArgs: [nativeToScVal(TESTNET.spenderRuleId, { type: "u32" })],
      ruleId: TESTNET.ownerRuleId,
      signer: args.signer,
    });
  }
  if (!args.spenderIdentity) throw new Error("spender signer missing");
  const spenderSigner = signerToScVal(contractSigner(args.spenderIdentity));
  if (args.action === "resume") {
    return signInvoke({
      relayerPublicKey: args.relayerPublicKey,
      account: args.account,
      contract: args.account,
      fn: "add_signer",
      invokeArgs: [nativeToScVal(TESTNET.spenderRuleId, { type: "u32" }), spenderSigner],
      ruleId: TESTNET.ownerRuleId,
      signer: args.signer,
    });
  }
  // Pause needs the on-chain signer id.
  const readTx = await build(
    args.relayerPublicKey,
    Operation.invokeContractFunction({
      contract: args.account,
      function: "get_signer_id",
      args: [nativeToScVal(TESTNET.spenderRuleId, { type: "u32" }), spenderSigner],
    }),
  );
  const sim = await server.simulateTransaction(readTx);
  if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) {
    throw new Error("could not read spender signer id; spender may already be paused");
  }
  const signerId = sim.result.retval;
  return signInvoke({
    relayerPublicKey: args.relayerPublicKey,
    account: args.account,
    contract: args.account,
    fn: "remove_signer",
    invokeArgs: [nativeToScVal(TESTNET.spenderRuleId, { type: "u32" }), signerId],
    ruleId: TESTNET.ownerRuleId,
    signer: args.signer,
  });
}

/**
 * Seller claim trustline: classic tx sourced by the seller G account,
 * signed locally with the PIN device key (signature over tx hash).
 */
export async function buildSellerTrustlineEnvelope(args: {
  sellerAddress: string;
  sign: (data: Uint8Array) => Promise<Uint8Array>;
}): Promise<string> {
  const account = await server.getAccount(args.sellerAddress);
  const tx = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.changeTrust({ asset: new Asset("USDC", TESTNET.usdcIssuer) }),
    )
    .setTimeout(120)
    .build();
  const signature = await args.sign(new Uint8Array(tx.hash()));
  tx.addSignature(args.sellerAddress, Buffer.from(signature).toString("base64"));
  return tx.toXDR();
}

export async function tokenBalance(address: string): Promise<bigint> {
  const relayer = await fetch("/api/relayer").then((r) => r.json()) as {
    relayerPublicKey?: string;
  };
  if (!relayer.relayerPublicKey) return 0n;
  const tx = await build(
    relayer.relayerPublicKey,
    Operation.invokeContractFunction({
      contract: TESTNET.usdcSac,
      function: "balance",
      args: [Address.fromString(address).toScVal()],
    }),
  );
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) return 0n;
  return BigInt(scValToNative(sim.result.retval) as bigint);
}
