/** Server-only chain actions on the active network. Secrets stay in deployment env. */
import { createHash } from "node:crypto";
import {
  Address,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { signerToScVal } from "smart-account-kit";
import { contractSigner } from "@/lib/auth/signer-identity";
import { recipientScVal } from "@/lib/stellar/kit-adapter";
import { feeWithinCap } from "@/lib/stellar/payment";
import { NETWORK, contracts, type SignerIdentity } from "./constants";
import {
  assertClaimSandwichTx,
  buildClaimSandwichTx,
  hasSellerSignature,
} from "@/lib/seller/sponsored-claim";

const server = new rpc.Server(NETWORK.rpcUrl);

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
    networkPassphrase: NETWORK.passphrase,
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

export function deriveSmartAccount(householdId: string, deployer: string): string {
  const salt = createHash("sha256").update(`houserules:${householdId}`).digest();
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(NETWORK.passphrase)),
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
    Address.fromString(NETWORK.usdcSac).toScVal(),
    Address.fromString(contracts().spendingLimit).toScVal(),
    Address.fromString(contracts().recipientGuard).toScVal(),
    nativeToScVal(args.capStroops, { type: "i128" }),
    nativeToScVal(NETWORK.periodLedgers, { type: "u32" }),
    nativeToScVal(NETWORK.validForLedgers, { type: "u32" }),
    xdr.ScVal.scvVec(args.sellerAddresses.map((address) => recipientScVal(address))),
  ];
  const tx = await build(
    relayer,
    Operation.createCustomContract({
      address: Address.fromString(relayer.publicKey()),
      wasmHash: Buffer.from(contracts().accountWasmHash, "hex"),
      salt,
      constructorArgs,
    }),
  );
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`deploy simulation: ${sim.error}`);
  const result = await send(rpc.assembleTransaction(tx, sim).build(), relayer, "deploy");
  return { account, deployTxHash: result.hash };
}

async function horizonAccount(address: string) {
  const response = await fetch(`${NETWORK.horizonUrl}/accounts/${address}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Horizon account read failed (${response.status})`);
  return response.json() as Promise<{
    balances: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }>;
  }>;
}

/**
 * Household USDC balance (SAC balance simulation). Funding is
 * payer-funded only: the payer deposits their own USDC to the smart
 * account; the sponsor never funds households or holds a USDC float.
 * Returns null when the read fails — do not guess a balance.
 */
export async function householdUsdcBalance(account: string): Promise<bigint | null> {
  try {
    const relayer = relayerKeypair();
    const tx = await build(
      relayer,
      Operation.invokeContractFunction({
        contract: NETWORK.usdcSac,
        function: "balance",
        args: [Address.fromString(account).toScVal()],
      }),
    );
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) return null;
    return BigInt(scValToNative(sim.result.retval) as bigint);
  } catch {
    return null;
  }
}

async function classicAndSend(source: Keypair, op: Parameters<TransactionBuilder["addOperation"]>[0], label: string) {
  const tx = await build(source, op);
  return send(tx, source, label);
}

/** Sponsor's only funding role: create the seller claim G account with 2 XLM for reserves/fees. */
export async function createSellerClaimAccount(address: string): Promise<string | null> {
  if (await horizonAccount(address)) return null;
  const sponsor = sponsorKeypair();
  const result = await classicAndSend(
    sponsor,
    Operation.createAccount({ destination: address, startingBalance: NETWORK.caps.sellerClaimStartingBalanceXlm }),
    "create seller claim account",
  );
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
    usdcIssuer: NETWORK.usdcIssuer,
    networkPassphrase: NETWORK.passphrase,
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
  const tx = TransactionBuilder.fromXDR(envelopeXdr, NETWORK.passphrase) as Transaction;
  assertClaimSandwichTx(tx, {
    sponsorAddress: sponsor.publicKey(),
    sellerAddress: address,
    usdcIssuer: NETWORK.usdcIssuer,
  });
  if (!hasSellerSignature(tx, address)) {
    throw new Error("claim envelope is not signed by the seller phone key");
  }
  return send(tx, sponsor, "sponsored seller claim");
}

export async function submitSellerTrustline(envelopeXdr: string, sellerAddress: string) {
  const tx = TransactionBuilder.fromXDR(envelopeXdr, NETWORK.passphrase) as Transaction;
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
  const tx = TransactionBuilder.fromXDR(args.envelopeXdr, NETWORK.passphrase) as Transaction;
  if (tx.source !== relayer.publicKey() || tx.operations.length !== 1) {
    throw new Error("admin envelope source/operation mismatch");
  }
  if (!feeWithinCap(tx.fee)) throw new Error("admin fee exceeds the 0.5 XLM fee cap");
  const op = tx.operations[0];
  if (op.type !== "invokeHostFunction") throw new Error("admin operation must be a contract invoke");
  const func = (op as { func: xdr.HostFunction }).func;
  if (func.type !== "hostFunctionTypeInvokeContract") throw new Error("admin invoke malformed");
  const invoke = (func as unknown as { invokeContract: xdr.InvokeContractArgs }).invokeContract;
  const contract = Address.fromScAddress(invoke.contractAddress).toString();
  const fn = invoke.functionName.toString();
  if (!ADMIN_FUNCTIONS.has(fn)) throw new Error(`admin function ${fn} is not allowed`);
  const allowedContracts = new Set([args.account, contracts().recipientGuard]);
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
