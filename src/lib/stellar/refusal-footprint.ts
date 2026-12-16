/**
 * Footprint assembly for deliberately submitted refusal transactions.
 *
 * Why this exists (verified on testnet 2026-12-16): the first
 * (recording-mode, unsigned) simulation does not run the smart
 * account's `__check_auth`, so its footprint misses every key the
 * auth path reads — ContextRuleData, PolicyData, SignerData, the
 * recipient-guard allowlist, the spending-limit history, and the
 * external signer's verifier instance/code. Assembling a refusal
 * from that footprint alone (the old behaviour) makes the submitted
 * transaction fail with `sceStorage:scecExceededLimit` inside
 * `__check_auth` before either policy can refuse, so the hash proves
 * nothing about the rules. The spike scripts solved this by merging
 * footprints from read simulations that touch the auth storage; this
 * module is that merge, shared by the browser payment path and the
 * kit adapter.
 */
import { Address, nativeToScVal, xdr, type rpc } from "@stellar/stellar-sdk";

/** Ledger key for a contract's instance entry. */
export function contractInstanceKey(contract: string): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(contract).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}

/** Ledger key for a contract's WASM code entry. */
export function contractCodeKey(wasmHashHex: string): xdr.LedgerKey {
  return xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHashHex, "hex") }),
  );
}

/**
 * Ledger key for a policy's per-(account, rule) storage. Both the
 * recipient guard and the stock spending-limit policy key their data
 * `AccountContext(smart_account, context_rule_id)`.
 */
export function accountContextKey(
  policy: string,
  account: string,
  ruleId: number,
): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(policy).toScAddress(),
      key: xdr.ScVal.scvVec([
        xdr.ScVal.scvSymbol("AccountContext"),
        Address.fromString(account).toScVal(),
        nativeToScVal(ruleId, { type: "u32" }),
      ]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}

function findWasmHash(node: unknown): string | null {
  // SDK XDR values expose fields through getters/toJSON, not enumerable
  // properties, so search the JSON form for the executable WASM hash.
  try {
    const json = JSON.stringify(node);
    const match = json?.match(/"wasm":"([0-9a-f]{64})"/i);
    if (match) return match[1].toLowerCase();
  } catch {
    // fall through
  }
  return null;
}

/**
 * Read-only footprint keys for an external signer's verifier contract
 * (instance + code). No read call touches the verifier — it is only
 * invoked from `__check_auth` — so the keys are built directly, with
 * the code hash read from the verifier's instance entry. Returns []
 * if the instance cannot be read; the caller still merges every
 * other footprint source.
 */
export async function verifierFootprintKeys(
  server: rpc.Server,
  verifier: string,
): Promise<xdr.LedgerKey[]> {
  const instanceKey = contractInstanceKey(verifier);
  try {
    const { entries } = await server.getLedgerEntries(instanceKey);
    const wasmHash = entries.length ? findWasmHash(entries[0].val) : null;
    return wasmHash
      ? [instanceKey, contractCodeKey(wasmHash)]
      : [instanceKey];
  } catch {
    return [instanceKey];
  }
}

/** Verifier address of an External signer, or null for Delegated. */
export function externalVerifierOf(signer: unknown): string | null {
  const s = signer as { tag?: string; values?: unknown[] } | null;
  if (s?.tag !== "External" || typeof s.values?.[0] !== "string") return null;
  return s.values[0];
}

export interface MergeSorobanDataOptions {
  extraReadOnly?: xdr.LedgerKey[];
  /** Keys that must be read-write even if a source listed them read-only. */
  extraReadWrite?: xdr.LedgerKey[];
}

/**
 * Merge simulation footprints into one SorobanTransactionData for a
 * submitted-failure transaction. Keys are deduplicated; read-write
 * wins over read-only. Declared resources are generous (the spike
 * formula): declaring too little rejects the transaction before
 * inclusion or traps it outside the footprint, destroying the
 * refusal evidence; unused resource fee is refunded.
 */
export function mergeSorobanData(
  datas: xdr.SorobanTransactionData[],
  options: MergeSorobanDataOptions = {},
): xdr.SorobanTransactionData {
  if (!datas.length) throw new Error("no footprint source for submitted refusal");
  const readWrite = new Map<string, xdr.LedgerKey>();
  const readOnly = new Map<string, xdr.LedgerKey>();
  let instructions = 0;
  let diskReadBytes = 0;
  let writeBytes = 0;
  let resourceFee = 0n;
  for (const data of datas) {
    const resources = data.resources;
    instructions = Math.max(instructions, resources.instructions);
    diskReadBytes = Math.max(diskReadBytes, resources.diskReadBytes);
    writeBytes = Math.max(writeBytes, resources.writeBytes);
    // The largest single simulation fee is the best estimate of the
    // refusal's execution cost (similar path until the policy
    // refuses); summing every source double-counts instance/rent
    // fees and breaches the relayer fee cap.
    resourceFee = resourceFee > data.resourceFee ? resourceFee : data.resourceFee;
    for (const key of resources.footprint.readWrite) {
      readWrite.set(key.toXdr("base64"), key);
    }
    for (const key of resources.footprint.readOnly) {
      readOnly.set(key.toXdr("base64"), key);
    }
  }
  for (const key of options.extraReadOnly ?? []) {
    readOnly.set(key.toXdr("base64"), key);
  }
  for (const key of options.extraReadWrite ?? []) {
    readWrite.set(key.toXdr("base64"), key);
  }
  for (const encoded of readWrite.keys()) readOnly.delete(encoded);
  return new xdr.SorobanTransactionData({
    ext: datas[0].ext,
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({
        readOnly: [...readOnly.values()],
        readWrite: [...readWrite.values()],
      }),
      instructions: Math.min(instructions * 2 + 5_000_000, 400_000_000),
      diskReadBytes: diskReadBytes * 2 + 10_000,
      writeBytes: writeBytes * 2 + 10_000,
    }),
    resourceFee: resourceFee + 500_000n,
  });
}

/**
 * Transaction data carried by a simulation response, success or
 * error. Error responses may or may not carry a footprint; callers
 * merge whatever is present and never rely on it alone.
 */
export function simulationData(
  sim: rpc.Api.SimulateTransactionResponse,
): xdr.SorobanTransactionData | null {
  const builder = (sim as { transactionData?: { build(): xdr.SorobanTransactionData } })
    .transactionData;
  if (!builder) return null;
  try {
    return builder.build();
  } catch {
    return null;
  }
}
