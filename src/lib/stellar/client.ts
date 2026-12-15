import { rpc, Networks } from "@stellar/stellar-sdk";
import { env } from "@/lib/env";
export const networkPassphrase = env.NEXT_PUBLIC_STELLAR_NETWORK === "public" ? Networks.PUBLIC : Networks.TESTNET;
export function stellarRpc() { return new rpc.Server(env.NEXT_PUBLIC_STELLAR_RPC_URL); }
export function explorerTxUrl(hash: string): string {
  const net = env.NEXT_PUBLIC_STELLAR_NETWORK === "public" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/tx/${hash}`;
}
