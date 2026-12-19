import { activeNetwork } from "@/lib/stellar/network";

const network = activeNetwork();

export const env = {
  NEXT_PUBLIC_STELLAR_NETWORK: network.name,
  NEXT_PUBLIC_STELLAR_RPC_URL: network.rpcUrl,
  NEXT_PUBLIC_USDC_SAC_ADDRESS: network.usdcSac,
} as const;
