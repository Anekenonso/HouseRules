/** Server-only testnet chain actions. Secrets stay in deployment env. */
import { createHash } from "node:crypto";
import {
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  hash,
  nativeToScVal,
  rpc,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { signerToScVal } from "smart-account-kit";
import { contractSigner } from "@/lib/auth/signer-identity";
import { recipientScVal } from "@/lib/stellar/kit-adapter";
import { feeWithinCap } from "@/lib/stellar/payment";
import { TESTNET, type SignerIdentity } from "./constants";
import {
  assertClaimSandwichTx,
  buildClaimSandwichTx,
  hasSellerSignature,
} from "@/lib/seller/sponsored-claim";

const server = new rpc.Server(TESTNET.rpcUrl);

export function relayerKeypair(): Keypair {
  const secret = process.env.RELAYER_SECRET_KEY;
  if (!secret) throw new Error("RELAYER_SECRET_KEY is not configured");
  return Keypair.fromSecret(secret);
}

export function sponsorKeypair(): Keypair {
  const secret = process.env.SPONSOR_SECRET_KEY;
  if (!secret) throw new Error("SPONSOR_SECRET_KEY is not configured");
  return Keypair.fromSecret(secret);
}

async function build(source: Keypair, op: Parameters<TransactionBuilder["addOperation"]>[0]) {
  return new TransactionBuilder(await server.getAccount(source.publicKey()), {
    fee: "2000000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(120)
    .build();
}

async function send(tx: Transaction, signer: Keypair, label: string) {
  tx.sign(signer);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`${label} send failed: ${sent.hash}`);
  for (let i = 0; i < 40; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") {
      if (got.status !== "SUCCESS") throw new Error(`${label} failed on-chain: ${sent.hash}`);
      return { hash: sent.hash, ledger: got.ledger };
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`${label} transaction ${sent.hash} not found after polling`);
}

async function invokeAndSend(args: {
  source: Keypair;
  contract: string;
  fn: string;
  invokeArgs: xdr.ScVal[];
  label: string;
}) {
  const tx = await build(
    args.source,
    Operation.invokeContractFunction({
      contract: args.contract,
      function: args.fn,
      args: args.invokeArgs,
    }),
  );
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${args.label}: ${sim.error}`);
  return send(rpc.assembleTransaction(tx, sim).build(), args.source, args.label);
}

export function deriveSmartAccount(householdId: string, deployer: string): string {
  const salt = createHash("sha256").update(`houserules:${householdId}`).digest();
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(Networks.TESTNET)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(deployer).toScAddress(),
          salt,
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXDR()));
}

async function contractExists(account: string): Promise<boolean> {
  try {
    await server.getContractData(account, xdr.ScVal.scvLedgerKeyContractInstance());
    return true;
  } catch {
    return false;
  }
}

/**
 * Extend a contract instance + code TTL so a household is never born
 * with the default 7-day archival clock. Relayer pays rent; anyone
 * may extend. Failure is non-fatal (keeper script can retry) but is
 * surfaced in logs via the returned hash being null.
 */
export async function extendContractTtl(
  contractId: string,
  extendToLedgers = 1_000_000,
): Promise<string | null> {
  try {
    const relayer = relayerKeypair();
    const instanceKey = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: Address.fromString(contractId).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
    const entries = await server.getLedgerEntries(instanceKey);
    const entry = entries.entries[0] as unknown as {
      val: { contractData: { val: { instance: { executable: { wasmHash: Buffer } } } } };
    };
    const wasmHash = entry.val.contractData.val.instance.executable.wasmHash;
    const codeKey = xdr.LedgerKey.contractCode(
      new xdr.LedgerKeyContractCode({ hash: wasmHash }),
    );
    const data = new xdr.SorobanTransactionData({
      ext: xdr.SorobanTransactionDataExt.v0(),
      resources: new xdr.SorobanResources({
        footprint: new xdr.LedgerFootprint({
          readOnly: [instanceKey, codeKey],
          readWrite: [],
        }),
        instructions: 1_000_000,
        diskReadBytes: 100_000,
        writeBytes: 100_000,
      }),
      resourceFee: 20_000_000n,
    });
    const tx = new TransactionBuilder(
      await server.getAccount(relayer.publicKey()),
      { fee: "21000000", networkPassphrase: Networks.TESTNET },
    )
      .addOperation(Operation.extendFootprintTtl({ extendTo: extendToLedgers }))
      .setSorobanData(data)
      .setTimeout(120)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) return null;
    const result = await send(
      rpc.assembleTransaction(tx, sim).build(),
      relayer,
      "extend contract TTL",
    );
    return result.hash;
  } catch {
    return null;
  }
}

export async function deployHouseholdAccount(args: {
  householdId: string;
  payer: SignerIdentity;
  spender: SignerIdentity;
  capStroops: bigint;
  sellerAddresses: string[];
}): Promise<{ account: string; deployTxHash: string | null }> {
  const relayer = relayerKeypair();
  const account = deriveSmartAccount(args.householdId, relayer.publicKey());
  if (await contractExists(account)) return { account, deployTxHash: null };
  const salt = createHash("sha256").update(`houserules:${args.householdId}`).digest();
  const constructorArgs = [
    signerToScVal(contractSigner(args.payer)),
    signerToScVal(contractSigner(args.spender)),
    Address.fromString(TESTNET.usdcSac).toScVal(),
    Address.fromString(TESTNET.spendingLimit).toScVal(),
    Address.fromString(TESTNET.recipientGuard).toScVal(),
    nativeToScVal(args.capStroops, { type: "i128" }),
    nativeToScVal(TESTNET.periodLedgers, { type: "u32" }),
    nativeToScVal(TESTNET.validForLedgers, { type: "u32" }),
    xdr.ScVal.scvVec(args.sellerAddresses.map((address) => recipientScVal(address))),
  ];
  const tx = await build(
    relayer,
    Operation.createCustomContract({
      address: Address.fromString(relayer.publicKey()),
      wasmHash: Buffer.from(TESTNET.accountWasmHash, "hex"),
      salt,
      constructorArgs,
    }),
  );
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`deploy simulation: ${sim.error}`);
  const result = await send(rpc.assembleTransaction(tx, sim).build(), relayer, "deploy");
  // Never leave a newborn household on the 7-day archival clock.
  await extendContractTtl(account);
  return { account, deployTxHash: result.hash };
}

async function horizonAccount(address: string) {
  const response = await fetch(`${TESTNET.horizonUrl}/accounts/${address}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Horizon account read failed (${response.status})`);
  return response.json() as Promise<{
    balances: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }>;
  }>;
}

function usdcBalance(account: Awaited<ReturnType<typeof horizonAccount>>): bigint {
  const row = account?.balances.find(
    (b) => b.asset_code === "USDC" && b.asset_issuer === TESTNET.usdcIssuer,
  );
  if (!row) return 0n;
  const [whole, fraction = ""] = row.balance.split(".");
  return BigInt(whole) * 10_000_000n + BigInt(fraction.padEnd(7, "0").slice(0, 7) || "0");
}

async function classicAndSend(source: Keypair, op: Parameters<TransactionBuilder["addOperation"]>[0], label: string) {
  const tx = await build(source, op);
  return send(tx, source, label);
}

/** Ensure sponsor holds testnet USDC, then fund the smart account. */
export async function fundHouseholdAccount(account: string): Promise<string | null> {
  const sponsor = sponsorKeypair();
  let sponsorAccount = await horizonAccount(sponsor.publicKey());
  if (!sponsorAccount) throw new Error("sponsor testnet account is not funded");
  const hasTrustline = sponsorAccount.balances.some(
    (b) => b.asset_code === "USDC" && b.asset_issuer === TESTNET.usdcIssuer,
  );
  if (!hasTrustline) {
    await classicAndSend(
      sponsor,
      Operation.changeTrust({ asset: new Asset("USDC", TESTNET.usdcIssuer) }),
      "sponsor trustline",
    );
    sponsorAccount = await horizonAccount(sponsor.publicKey());
  }
  if (usdcBalance(sponsorAccount) < TESTNET.fundUsdcStroops) {
    await classicAndSend(
      sponsor,
      Operation.pathPaymentStrictSend({
        sendAsset: Asset.native(),
        sendAmount: "20",
        destination: sponsor.publicKey(),
        destAsset: new Asset("USDC", TESTNET.usdcIssuer),
        destMin: "10",
        path: [],
      }),
      "sponsor USDC swap",
    );
  }
  const result = await invokeAndSend({
    source: sponsor,
    contract: TESTNET.usdcSac,
    fn: "transfer",
    invokeArgs: [
      Address.fromString(sponsor.publicKey()).toScVal(),
      Address.fromString(account).toScVal(),
      nativeToScVal(TESTNET.fundUsdcStroops, { type: "i128" }),
    ],
    label: "fund smart account",
  });
  return result.hash;
}

/**
 * Prepare the sponsored seller claim sandwich (0 XLM seller) for the
 * seller phone to sign. Returns null when the account already exists
 * (legacy funded account: trustline step handles readiness).
 */
export async function prepareSellerClaimSandwich(
  address: string,
): Promise<{ envelopeXdr: string } | null> {
  if (await horizonAccount(address)) return null;
  const sponsor = sponsorKeypair();
  const account = await server.getAccount(sponsor.publicKey());
  const tx = buildClaimSandwichTx({
    sponsorAccount: account,
    sponsorAddress: sponsor.publicKey(),
    sellerAddress: address,
    usdcIssuer: TESTNET.usdcIssuer,
  });
  return { envelopeXdr: tx.toXDR() };
}

/**
 * Validate the seller-signed sandwich, co-sign as sponsor, submit.
 * The validator pins the exact 4-op shape, so the sponsor signature
 * can never be repurposed against the seller principal.
 */
export async function submitSellerClaimSandwich(
  envelopeXdr: string,
  address: string,
): Promise<{ hash: string; ledger: number }> {
  const sponsor = sponsorKeypair();
  const tx = TransactionBuilder.fromXDR(envelopeXdr, Networks.TESTNET) as Transaction;
  assertClaimSandwichTx(tx, {
    sponsorAddress: sponsor.publicKey(),
    sellerAddress: address,
    usdcIssuer: TESTNET.usdcIssuer,
  });
  if (!hasSellerSignature(tx, address)) {
    throw new Error("claim envelope is not signed by the seller phone key");
  }
  return send(tx, sponsor, "sponsored seller claim");
}

/** Legacy: account already exists (pre-sponsorship sellers). No-op. */
export async function createSellerClaimAccount(address: string): Promise<string | null> {
  if (await horizonAccount(address)) return null;
  throw new Error(
    "seller claim account must be created via the sponsored sandwich (0 XLM)",
  );
}

export async function submitSellerTrustline(envelopeXdr: string, sellerAddress: string) {
  const tx = TransactionBuilder.fromXDR(envelopeXdr, Networks.TESTNET) as Transaction;
  if (tx.source !== sellerAddress || tx.operations.length !== 1) {
    throw new Error("trustline envelope does not match seller");
  }
  const op = tx.operations[0];
  if (op.type !== "changeTrust") throw new Error("only a USDC trustline is accepted");
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`trustline send failed: ${sent.hash}`);
  for (let i = 0; i < 40; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status !== "NOT_FOUND") {
      if (got.status !== "SUCCESS") throw new Error(`trustline failed on-chain: ${sent.hash}`);
      return { hash: sent.hash, ledger: got.ledger };
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error("trustline transaction not found after polling");
}

const ADMIN_FUNCTIONS = new Set([
  "remove_signer",
  "add_signer",
  "remove_context_rule",
  "add_recipient",
  "remove_recipient",
]);

/** Validate + submit a payer-signed admin envelope; relayer pays fee only. */
export async function submitAdminEnvelope(args: {
  envelopeXdr: string;
  account: string;
}) {
  const relayer = relayerKeypair();
  const tx = TransactionBuilder.fromXDR(args.envelopeXdr, Networks.TESTNET) as Transaction;
  if (tx.source !== relayer.publicKey() || tx.operations.length !== 1) {
    throw new Error("admin envelope source/operation mismatch");
  }
  if (!feeWithinCap(tx.fee)) throw new Error("admin fee exceeds testnet cap");
  const op = tx.operations[0];
  if (op.type !== "invokeHostFunction") throw new Error("admin operation must be a contract invoke");
  const func = (op as { func: xdr.HostFunction }).func;
  if (func.type !== "hostFunctionTypeInvokeContract") throw new Error("admin invoke malformed");
  const invoke = (func as unknown as { invokeContract: xdr.InvokeContractArgs }).invokeContract;
  const contract = Address.fromScAddress(invoke.contractAddress).toString();
  const fn = invoke.functionName.toString();
  if (!ADMIN_FUNCTIONS.has(fn)) throw new Error(`admin function ${fn} is not allowed`);
  const allowedContracts = new Set([args.account, TESTNET.recipientGuard]);
  if (!allowedContracts.has(contract)) throw new Error("admin contract mismatch");
  const auth = (op as { auth?: xdr.SorobanAuthorizationEntry[] }).auth ?? [];
  const hasAccountAuth = auth.some((entry) => {
    const creds =
      (entry.credentials as unknown as { address?: xdr.SorobanAddressCredentials; addressV2?: xdr.SorobanAddressCredentials })
        .address ??
      (entry.credentials as unknown as { addressV2?: xdr.SorobanAddressCredentials }).addressV2;
    return creds && Address.fromScAddress(creds.address).toString() === args.account;
  });
  if (!hasAccountAuth) throw new Error("admin envelope lacks smart-account authorization");
  return send(tx, relayer, `admin ${fn}`);
}
