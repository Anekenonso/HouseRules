/**
 * HouseRules adapter over smart-account-kit 0.11.1.
 *
 * Why this exists (proven on testnet, see docs/KIT-SIGNING.md):
 * - The HouseRules account WASM is a custom wrapper around OpenZeppelin
 *   stellar-accounts 0.8.0. Its constructor is
 *   (owner, spender, token, spending_limit_policy, recipient_guard_policy,
 *    spending_limit, period_ledgers, valid_for_ledgers, initial_recipients),
 *   so kit.createWallet() — which deploys the stock account with a
 *   (signers, policies) constructor — cannot deploy it.
 * - The self-built WASM hash is not in the kit's KNOWN_AUTH_DIGEST_SCHEMES,
 *   so the kit refuses to sign for it unless the hash is mapped to
 *   "preimage-v1" and added to the accepted-hash lists (houseRulesKitConfig).
 * - kit.multiSigners / kit.rules / kit.policies require a passkey-connected
 *   wallet. Delegated (G-address) payer/spender signing therefore uses the
 *   kit's exported primitives — computeEntryAuthDigest +
 *   kit.externalSigners.signAuthEntry — exactly as multiSigners does
 *   internally. This module is that path, labelled honestly: it is kit
 *   signing primitives plus stellar-sdk assembly, not kit wallet management.
 *
 * Passkey (External/WebAuthn) signing through kit.sign / kit.signAdmin /
 * kit.connectWallet against this WASM is UNVERIFIED.
 */
import {
  Address, Operation, StrKey, TransactionBuilder, hash, nativeToScVal, rpc, xdr,
} from "@stellar/stellar-sdk";
import {
  MemoryStorage, SmartAccountKit, computeEntryAuthDigest,
  createDelegatedSigner, signerToScVal,
  type AuthDigestScheme, type SmartAccountConfig,
} from "smart-account-kit";
import {
  accountContextKey,
  mergeSorobanData,
  simulationData,
} from "./refusal-footprint";

export const AUTH_DIGEST_SCHEME: AuthDigestScheme = "preimage-v1";
export const DEFAULT_AUTH_TTL_LEDGERS = 12;

export interface HouseRulesKitParams {
  rpcUrl: string;
  networkPassphrase: string;
  /** Self-built HouseRules account WASM hash (hex). Pin with the scheme. */
  accountWasmHash: string;
  /** Real deployed WebAuthn verifier. Required by the kit constructor. */
  webauthnVerifierAddress: string;
  ed25519VerifierAddress?: string;
  relayerUrl?: string;
}

/** Kit config that accepts the self-built HouseRules WASM and can sign for it. */
export function houseRulesKitConfig(p: HouseRulesKitParams): SmartAccountConfig {
  const wasmHash = p.accountWasmHash.toLowerCase();
  return {
    rpcUrl: p.rpcUrl,
    networkPassphrase: p.networkPassphrase,
    accountWasmHash: wasmHash,
    acceptedWasmHashes: [wasmHash],
    acceptedBirthWasmHashes: [wasmHash],
    authDigestSchemes: { [wasmHash]: AUTH_DIGEST_SCHEME },
    webauthnVerifierAddress: p.webauthnVerifierAddress,
    ed25519VerifierAddress: p.ed25519VerifierAddress,
    relayerUrl: p.relayerUrl,
    storage: new MemoryStorage(),
    indexerUrl: false,
    signatureExpirationLedgers: DEFAULT_AUTH_TTL_LEDGERS,
  };
}

export function createHouseRulesKit(p: HouseRulesKitParams): SmartAccountKit {
  return new SmartAccountKit(houseRulesKitConfig(p));
}

// ---------- ScVal encoders (shapes proven against deployed contracts) ----------

/** recipient_guard Recipient { address, muxed_id: Option<u64> }. */
export function recipientScVal(address: string, muxedId?: bigint): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("address"),
      val: Address.fromString(address).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("muxed_id"),
      val: muxedId === undefined
        ? xdr.ScVal.scvVoid()
        : nativeToScVal(muxedId, { type: "u64" }),
    }),
  ]);
}

/** recipient_guard install params: RecipientGuardAccountParams { recipients }. */
export function recipientGuardParamsScVal(
  recipients: Array<{ address: string; muxedId?: bigint }>,
): xdr.ScVal {
  return xdr.ScVal.scvMap([new xdr.ScMapEntry({
    key: xdr.ScVal.scvSymbol("recipients"),
    val: xdr.ScVal.scvVec(recipients.map((r) => recipientScVal(r.address, r.muxedId))),
  })]);
}

/**
 * Policies map for add_context_rule / constructor, host-sorted by address.
 * kit.buildPoliciesScVal does this but throws "Wallet not connected" before
 * a passkey connection exists, so the adapter encodes it directly.
 * Stock spending-limit params should come from kit.convertPolicyParams.
 */
export function policiesMapScVal(policies: Map<string, xdr.ScVal>): xdr.ScVal {
  const entries = [...policies.entries()]
    .sort(([a], [b]) => Buffer.compare(
      Buffer.from(Address.fromString(a).toScVal().toXdr()),
      Buffer.from(Address.fromString(b).toScVal().toXdr()),
    ))
    .map(([addr, params]) => new xdr.ScMapEntry({
      key: Address.fromString(addr).toScVal(), val: params,
    }));
  return xdr.ScVal.scvMap(entries);
}

/** ContextRuleType::CallContract(token) as an ScVal. */
export function callContractContextScVal(contract: string): xdr.ScVal {
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("CallContract"),
    Address.fromString(contract).toScVal(),
  ]);
}

/** AuthPayload { context_rule_ids, signers: { Delegated(addr): empty } }. */
export function authPayloadScVal(
  ruleIds: number[], delegatedAddresses: string[],
): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("context_rule_ids"),
      val: xdr.ScVal.scvVec(ruleIds.map((id) => xdr.ScVal.scvU32(id))),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signers"),
      val: xdr.ScVal.scvMap(delegatedAddresses.map((addr) => new xdr.ScMapEntry({
        key: signerToScVal(createDelegatedSigner(addr)),
        val: xdr.ScVal.scvBytes(Buffer.alloc(0)),
      }))),
    }),
  ]);
}

function addressSignatureScVal(publicKey: string, signature: Buffer): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("public_key"),
      val: xdr.ScVal.scvBytes(StrKey.decodeEd25519PublicKey(publicKey)),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signature"),
      val: xdr.ScVal.scvBytes(signature),
    }),
  ])]);
}

// ---------- Delegated signing via kit primitives ----------

/** Address credentials of an auth entry, either variant, if present. */
export function addressCredentialsOf(
  entry: xdr.SorobanAuthorizationEntry,
): xdr.SorobanAddressCredentials | undefined {
  const c = entry.credentials as unknown as {
    address?: xdr.SorobanAddressCredentials;
    addressV2?: xdr.SorobanAddressCredentials;
  };
  return c.address ?? c.addressV2;
}

export interface SignDelegatedParams {
  kit: SmartAccountKit;
  networkPassphrase: string;
  /** Unsigned auth entry for the smart account, from simulation. */
  entry: xdr.SorobanAuthorizationEntry;
  contextRuleIds: number[];
  /** G-addresses; each must be registered via kit.externalSigners first. */
  delegatedAddresses: string[];
  expirationLedger: number;
}

/**
 * Sign a smart-account auth entry for Delegated signers.
 * Returns [signedEntry, ...nestedEntries]; attach all to the operation.
 * Preserves Address vs AddressV2 credential variant from simulation.
 */
export async function signDelegatedAuthEntry(
  p: SignDelegatedParams,
): Promise<xdr.SorobanAuthorizationEntry[]> {
  const creds = addressCredentialsOf(p.entry);
  if (!creds) throw new Error("auth entry has no address credentials");
  const fields = {
    address: creds.address,
    nonce: creds.nonce,
    signatureExpirationLedger: p.expirationLedger,
    signature: authPayloadScVal(p.contextRuleIds, p.delegatedAddresses),
  };
  const signed = new xdr.SorobanAuthorizationEntry({
    credentials: p.entry.credentials.type === "sorobanCredentialsAddressV2"
      ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(
          new xdr.SorobanAddressCredentials(fields))
      : xdr.SorobanCredentials.sorobanCredentialsAddress(
          new xdr.SorobanAddressCredentials(fields)),
    rootInvocation: p.entry.rootInvocation,
  });
  const { delegatedAuthArgs } = computeEntryAuthDigest(
    p.networkPassphrase, signed, p.expirationLedger,
    p.contextRuleIds, AUTH_DIGEST_SCHEME,
  );
  const accountId = Address.fromScAddress(creds.address).toString();
  const nested: xdr.SorobanAuthorizationEntry[] = [];
  for (const addr of p.delegatedAddresses) {
    const nonceBytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
    const nonce = BigInt("0x" + Buffer.from(nonceBytes).toString("hex")) & ((1n << 63n) - 1n);
    const invocation = new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction
        .sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(accountId).toScAddress(),
          functionName: "__check_auth",
          args: delegatedAuthArgs,
        })),
      subInvocations: [],
    });
    const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
      new xdr.HashIdPreimageSorobanAuthorization({
        networkId: hash(Buffer.from(p.networkPassphrase)),
        nonce,
        signatureExpirationLedger: p.expirationLedger,
        invocation,
      }));
    const { signedAuthEntry } = await p.kit.externalSigners.signAuthEntry(
      preimage.toXdr("base64"), addr,
    );
    nested.push(new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: Address.fromString(addr).toScAddress(),
          nonce,
          signatureExpirationLedger: p.expirationLedger,
          signature: addressSignatureScVal(
            addr, Buffer.from(signedAuthEntry, "base64")),
        })),
      rootInvocation: invocation,
    }));
  }
  return [signed, ...nested];
}

// ---------- Invoke-as-account (simulate, sign, re-simulate, submit) ----------

export interface InvokeAsAccountParams {
  kit: SmartAccountKit;
  server: rpc.Server;
  networkPassphrase: string;
  /** Fee-paying source account (relayer). Cannot move principal. */
  sourcePublicKey: string;
  signEnvelope: (tx: ReturnType<TransactionBuilder["build"]>) => void;
  accountId: string;
  contract: string;
  fn: string;
  args: xdr.ScVal[];
  contextRuleIds: number[];
  delegatedAddresses: string[];
  authTtlLedgers?: number;
  /**
   * Submit even when re-simulation fails. This is the recorded-refusal
   * path: a deliberately submitted failed transaction with a public
   * hash. The refusal is assembled from a merged footprint (payment
   * simulation + auth-storage read simulations), never from the
   * recording-mode simulation alone — that footprint lacks the
   * __check_auth storage and the transaction would trap on
   * sceStorage:scecExceededLimit instead of being refused by policy.
   */
  submitRefusal?: boolean;
  /** Policy contracts whose per-account storage __check_auth reads. */
  footprintPolicies?: { recipientGuard?: string; spendingLimit?: string };
}

export interface InvokeResult {
  hash: string;
  status: string;
  ledger?: number;
}

export async function invokeAsAccount(
  p: InvokeAsAccountParams,
): Promise<InvokeResult> {
  const build = async (auth: xdr.SorobanAuthorizationEntry[]) => {
    const source = await p.server.getAccount(p.sourcePublicKey);
    return new TransactionBuilder(source, {
      fee: "1000000", networkPassphrase: p.networkPassphrase,
    }).addOperation(Operation.invokeContractFunction({
      contract: p.contract, function: p.fn, args: p.args, auth,
    })).setTimeout(120).build();
  };
  const tx0 = await build([]);
  const sim0 = await p.server.simulateTransaction(tx0);
  if (rpc.Api.isSimulationError(sim0)) {
    throw new Error(`simulation failed: ${sim0.error}`);
  }
  const accountEntry = (sim0.result?.auth ?? []).find((e) => {
    const c = addressCredentialsOf(e);
    return c && Address.fromScAddress(c.address).toString() === p.accountId;
  });
  if (!accountEntry) throw new Error("no auth entry for smart account in simulation");
  // Auth-storage footprint sources for a submitted refusal, gathered
  // before signing (see refusal-footprint.ts). Read simulations that
  // touch ContextRuleData/PolicyData/SignerData and each policy's
  // per-account entry; failures are skipped.
  const footprintDatas: xdr.SorobanTransactionData[] = [];
  if (p.submitRefusal) {
    const ruleId = p.contextRuleIds[0] ?? 0;
    const readOps = [
      Operation.invokeContractFunction({
        contract: p.accountId, function: "get_context_rule",
        args: [nativeToScVal(ruleId, { type: "u32" })], auth: [],
      }),
      ...(p.footprintPolicies?.recipientGuard
        ? [Operation.invokeContractFunction({
            contract: p.footprintPolicies.recipientGuard,
            function: "get_recipients",
            args: [Address.fromString(p.accountId).toScVal(),
              nativeToScVal(ruleId, { type: "u32" })],
            auth: [],
          })]
        : []),
      ...(p.footprintPolicies?.spendingLimit
        ? [Operation.invokeContractFunction({
            contract: p.footprintPolicies.spendingLimit,
            function: "get_spending_limit_data",
            args: [nativeToScVal(ruleId, { type: "u32" }),
              Address.fromString(p.accountId).toScVal()],
            auth: [],
          })]
        : []),
    ];
    for (const op of readOps) {
      try {
        const source = await p.server.getAccount(p.sourcePublicKey);
        const readTx = new TransactionBuilder(source, {
          fee: "1000000", networkPassphrase: p.networkPassphrase,
        }).addOperation(op).setTimeout(120).build();
        const sim = await p.server.simulateTransaction(readTx);
        const data = simulationData(sim);
        if (data && !rpc.Api.isSimulationError(sim)) footprintDatas.push(data);
      } catch {
        // Skip: merged footprint keeps the other sources.
      }
    }
  }
  const expiration = (await p.server.getLatestLedger()).sequence +
    (p.authTtlLedgers ?? DEFAULT_AUTH_TTL_LEDGERS);
  const auth = await signDelegatedAuthEntry({
    kit: p.kit, networkPassphrase: p.networkPassphrase, entry: accountEntry,
    contextRuleIds: p.contextRuleIds,
    delegatedAddresses: p.delegatedAddresses, expirationLedger: expiration,
  });
  const tx1 = await build(auth);
  const sim1 = await p.server.simulateTransaction(tx1);
  let tx;
  if (rpc.Api.isSimulationError(sim1)) {
    if (!p.submitRefusal) throw new Error(`re-simulation failed: ${sim1.error}`);
    const datas = [
      simulationData(sim0),
      ...footprintDatas,
      simulationData(sim1),
    ].filter((data): data is xdr.SorobanTransactionData => data !== null);
    const merged = mergeSorobanData(datas, {
      extraReadWrite: p.footprintPolicies?.spendingLimit
        ? [accountContextKey(
            p.footprintPolicies.spendingLimit,
            p.accountId,
            p.contextRuleIds[0] ?? 0,
          )]
        : [],
    });
    const source = await p.server.getAccount(p.sourcePublicKey);
    tx = new TransactionBuilder(source, {
      fee: "1000000", // inclusion only; builder adds merged.resourceFee
      networkPassphrase: p.networkPassphrase,
    }).addOperation(Operation.invokeContractFunction({
      contract: p.contract, function: p.fn, args: p.args, auth,
    })).setSorobanData(merged).setTimeout(120).build();
  } else {
    tx = rpc.assembleTransaction(tx1, sim1).build();
  }
  p.signEnvelope(tx);
  const sent = await p.server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`send failed: ${sent.hash}`);
  for (let i = 0; i < 30; i++) {
    const got = await p.server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") {
      return { hash: sent.hash, status: got.status, ledger: got.ledger };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`transaction ${sent.hash} not found after polling`);
}
