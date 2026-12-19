import { rpc } from "@stellar/stellar-sdk";
import { activeNetwork } from "./network";
import { explorerTxUrl as explorerTxUrlFor } from "./explorer";

const network = activeNetwork();
export const networkPassphrase = network.passphrase;
export function stellarRpc() { return new rpc.Server(network.rpcUrl); }
export function explorerTxUrl(hash: string): string {
  return explorerTxUrlFor(hash, network.name);
}
