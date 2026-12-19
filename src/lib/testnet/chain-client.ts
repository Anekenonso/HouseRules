/** Browser chain helpers: simulate, sign auth locally, return envelope XDR. */
import {
  Address,
  Asset,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  computeEntryAuthDigest,
  signAuthEntryWithSigners,
  signerToScVal,
  type AuthDigestSigner,
} from "smart-account-kit";
import { recipientScVal } from "@/lib/stellar/kit-adapter";
import {
  accountContextKey,
  externalVerifierOf,
  mergeSorobanData,
  simulationData,
  verifierFootprintKeys,
} from "@/lib/stellar/refusal-footprint";
import { contractSigner } from "@/lib/auth/signer-identity";
import { NETWORK, contracts, type SignerIdentity } from "./constants";
import { plainChainError } from "./seller-readiness";

export const server = new rpc.Server(NETWORK.rpcUrl);

async function build(source: string, op: ReturnType<typeof Operation.invokeContractFunction>) {
  return new TransactionBuilder(await server.getAccount(source), {
    fee: "1000000",
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(op)
    .setTimeout(120)
    .build();
}

function field<T>(obj: unknown, name: string): T {
  const value = (obj as Record<string, unknown>)[name];
  return (typeof value === "function" ? (value as () => T).call(obj) : value) as T;
}

/**
 * Sign a smart-account mutation auth entry. smart-account-kit's generic
 * helper deliberately refuses wallet mutations, so pause/resume/revoke
 * assemble the single-signer AuthPayload here with a strict allowlist:
 * root invocation must be exactly the intended account function.
 */
export async function signExternalAuthEntry(args: {
  entry: xdr.SorobanAuthorizationEntry;
  signer: AuthDigestSigner;
  ruleId: number;
  expiration: number;
  account: string;
  fn: "remove_signer" | "add_signer" | "remove_context_rule";
}): Promise<xdr.SorobanAuthorizationEntry> {
  const rootFunction = field<{ type: string }>(args.entry.rootInvocation, "function");
  if (rootFunction.type !== "sorobanAuthorizedFunctionTypeContractFn") {
    throw new Error("admin auth root invocation is not a contract call");
  }
  const contractFn = field<unknown>(rootFunction, "contractFn");
  const contract = Address.fromScAddress(
    field<xdr.ScAddress>(contractFn, "contractAddress"),
  ).toString();
  const fn = String(field<unknown>(contractFn, "functionName"));
  if (contract !== args.account || fn !== args.fn) {
    throw new Error(`admin auth mismatch: expected ${args.fn} on smart account, got ${fn}`);
  }

  const { authDigest } = computeEntryAuthDigest(
    NETWORK.passphrase,
    args.entry,
    args.expiration,
    [args.ruleId],
    "preimage-v1",
  );
  const signature = await args.signer.signAuthDigest(authDigest);
  const payload = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("context_rule_ids"),
      val: xdr.ScVal.scvVec([nativeToScVal(args.ruleId, { type: "u32" })]),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signers"),
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: signerToScVal(args.signer.signer),
          val: xdr.ScVal.scvBytes(Buffer.from(signature)),
        }),
      ]),
    }),
  ]);

  const signed = xdr.SorobanAuthorizationEntry.fromXDR(args.entry.toXDR());
  const credentials = signed.credentials as unknown as {
    address?: xdr.SorobanAddressCredentials;
    addressV2?: xdr.SorobanAddressCredentials;
  };
  const addressCredentials = credentials.address ?? credentials.addressV2;
  if (!addressCredentials) throw new Error("admin auth entry has no address credentials");
  const mutable = addressCredentials as unknown as {
    signatureExpirationLedger: number;
    signature: xdr.ScVal;
  };
  mutable.signatureExpirationLedger = args.expiration;
  mutable.signature = payload;
  return signed;
}

/**
 * Footprint sources for a submitted refusal. Recording-mode simulation
 * does not run `__check_auth`, so its footprint misses the auth
 * storage (ContextRuleData/PolicyData/SignerData, guard allowlist,
 * spending-limit history, verifier instance/code) and a refusal
 * assembled from it alone dies with sceStorage:scecExceededLimit
 * before either policy can refuse. These read simulations touch
 * exactly that storage; their footprints are merged with the payment
 * simulation's. Gathered before signing so the auth-expiry clock
 * starts after the extra round trips. A read that fails is skipped —
 * the remaining sources still cover most keys.
 */
async function authFootprintSources(args: {
  relayerPublicKey: string;
  account: string;
  ruleId: number;
  signer: AuthDigestSigner;
}): Promise<{
  datas: xdr.SorobanTransactionData[];
  extraReadOnly: xdr.LedgerKey[];
  extraReadWrite: xdr.LedgerKey[];
}> {
  const readOps = [
    Operation.invokeContractFunction({
      contract: args.account,
      function: "get_context_rule",
      args: [nativeToScVal(args.ruleId, { type: "u32" })],
      auth: [],
    }),
    Operation.invokeContractFunction({
      contract: contracts().recipientGuard,
      function: "get_recipients",
      args: [
        Address.fromString(args.account).toScVal(),
        nativeToScVal(args.ruleId, { type: "u32" }),
      ],
      auth: [],
    }),
    Operation.invokeContractFunction({
      contract: contracts().spendingLimit,
      function: "get_spending_limit_data",
      args: [
        nativeToScVal(args.ruleId, { type: "u32" }),
        Address.fromString(args.account).toScVal(),
      ],
      auth: [],
    }),
  ];
  const datas: xdr.SorobanTransactionData[] = [];
  for (const op of readOps) {
    try {
      const sim = await server.simulateTransaction(
        await build(args.relayerPublicKey, op),
      );
      const data = simulationData(sim);
      if (data && !rpc.Api.isSimulationError(sim)) datas.push(data);
    } catch {
      // Skip: merged footprint keeps the other sources.
    }
  }
  const verifier = externalVerifierOf(args.signer.signer);
  const extraReadOnly = verifier
    ? await verifierFootprintKeys(server, verifier)
    : [];
  return {
    datas,
    extraReadOnly,
    // The spending-limit policy records spend history during
    // enforcement, so its per-account entry must be read-write (as in
    // a successful payment's footprint), not the read-only key the
    // get_spending_limit_data simulation returns.
    extraReadWrite: [
      accountContextKey(contracts().spendingLimit, args.account, args.ruleId),
    ],
  };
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
  walletMutation?: "remove_signer" | "add_signer" | "remove_context_rule";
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
  if (rpc.Api.isSimulationError(sim0)) throw new Error(plainChainError(sim0.error));
  const entry = (sim0.result?.auth ?? []).find((candidate) => {
    const creds =
      (candidate.credentials as unknown as { address?: xdr.SorobanAddressCredentials; addressV2?: xdr.SorobanAddressCredentials })
        .address ??
      (candidate.credentials as unknown as { addressV2?: xdr.SorobanAddressCredentials }).addressV2;
    return creds && Address.fromScAddress(creds.address).toString() === args.account;
  });
  if (!entry) throw new Error("simulation returned no smart-account auth entry");
  const footprint = args.submitRefusal
    ? await authFootprintSources({
        relayerPublicKey: args.relayerPublicKey,
        account: args.account,
        ruleId: args.ruleId,
        signer: args.signer,
      })
    : null;
  const expiration = (await server.getLatestLedger()).sequence + 100;
  const signed = args.walletMutation
    ? await signExternalAuthEntry({
        entry,
        signer: args.signer,
        ruleId: args.ruleId,
        expiration,
        account: args.account,
        fn: args.walletMutation,
      })
    : await signAuthEntryWithSigners(entry, [args.signer], {
        networkPassphrase: NETWORK.passphrase,
        authDigestScheme: "preimage-v1",
        contextRuleIds: [args.ruleId],
        expiration,
      });
  const tx1 = await build(args.relayerPublicKey, op([signed]));
  const sim1 = await server.simulateTransaction(tx1);
  if (rpc.Api.isSimulationError(sim1)) {
    // Contract #13 = seller has no USDC trustline. Never record that as an
    // over-cap/unapproved refusal, and never show the raw host error.
    const plain = plainChainError(sim1.error);
    if (!args.submitRefusal || plain !== sim1.error) throw new Error(plain);
    // Assemble from the merged footprint (payment simulation + auth
    // read simulations + any footprint the error response carried),
    // never from the recording-mode simulation alone: that footprint
    // lacks the __check_auth storage and the submitted transaction
    // would trap on sceStorage:scecExceededLimit instead of being
    // refused by the guard/spending-limit policy (4108/3221).
    const datas = [
      simulationData(sim0),
      ...(footprint?.datas ?? []),
      simulationData(sim1),
    ].filter((data): data is xdr.SorobanTransactionData => data !== null);
    const merged = mergeSorobanData(datas, {
      extraReadOnly: footprint?.extraReadOnly,
      extraReadWrite: footprint?.extraReadWrite,
    });
    const refusal = new TransactionBuilder(await server.getAccount(args.relayerPublicKey), {
      fee: "1000000", // inclusion only; builder adds merged.resourceFee
      networkPassphrase: NETWORK.passphrase,
    })
      .addOperation(op([signed]))
      .setSorobanData(merged)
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
  walletMutation?: "remove_signer" | "add_signer" | "remove_context_rule";
}): Promise<string> {
  return signInvoke({
    ...args,
    contract: NETWORK.usdcSac,
    fn: "transfer",
    invokeArgs: [
      Address.fromString(args.account).toScVal(),
      Address.fromString(args.seller).toScVal(),
      nativeToScVal(args.amountStroops, { type: "i128" }),
    ],
    ruleId: NETWORK.spenderRuleId,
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
      contract: contracts().recipientGuard,
      fn: args.action === "add-seller" ? "add_recipient" : "remove_recipient",
      invokeArgs: [
        Address.fromString(args.account).toScVal(),
        nativeToScVal(NETWORK.spenderRuleId, { type: "u32" }),
        recipientScVal(args.sellerAddress),
      ],
      ruleId: NETWORK.ownerRuleId,
      signer: args.signer,
    });
  }
  if (args.action === "revoke") {
    return signInvoke({
      relayerPublicKey: args.relayerPublicKey,
      account: args.account,
      contract: args.account,
      fn: "remove_context_rule",
      invokeArgs: [nativeToScVal(NETWORK.spenderRuleId, { type: "u32" })],
      ruleId: NETWORK.ownerRuleId,
      signer: args.signer,
      walletMutation: "remove_context_rule",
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
      invokeArgs: [nativeToScVal(NETWORK.spenderRuleId, { type: "u32" }), spenderSigner],
      ruleId: NETWORK.ownerRuleId,
      signer: args.signer,
      walletMutation: "add_signer",
    });
  }
  // Pause needs the on-chain signer id.
  const readTx = await build(
    args.relayerPublicKey,
    Operation.invokeContractFunction({
      contract: args.account,
      function: "get_signer_id",
      args: [spenderSigner],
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
    invokeArgs: [nativeToScVal(NETWORK.spenderRuleId, { type: "u32" }), signerId],
    ruleId: NETWORK.ownerRuleId,
    signer: args.signer,
    walletMutation: "remove_signer",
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
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(
      Operation.changeTrust({ asset: new Asset("USDC", NETWORK.usdcIssuer) }),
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
      contract: NETWORK.usdcSac,
      function: "balance",
      args: [Address.fromString(address).toScVal()],
    }),
  );
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) return 0n;
  return BigInt(scValToNative(sim.result.retval) as bigint);
}
