import { TestnetFlow } from "@/components/testnet-flow";

/**
 * Canonical household route. /testnet remains as a legacy alias for
 * existing links; passkey RP ID is the domain, so the path change does
 * not affect enrolled passkeys.
 */
export default function Page() {
  return <TestnetFlow />;
}
