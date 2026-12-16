/** Pinned Stellar testnet contracts for the real HouseRules flow. */
export const TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  accountWasmHash:
    "f433bcddac259064a0af1288ebb12cbbc87c07eaeb5a4dcc9796f58c6a466cf3",
  recipientGuard: "CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB",
  spendingLimit: "CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  // Shared OpenZeppelin verifier deployments observed on testnet. The
  // Ed25519 verifier was exercised against the HouseRules WASM on
  // 2026-12-16; WebAuthn remains UNVERIFIED until Austin's phone signs a
  // real payment/admin action through it.
  webauthnVerifier: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  ed25519Verifier: "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4",
  ownerRuleId: 0,
  spenderRuleId: 1,
  periodLedgers: 17_280,
  validForLedgers: 172_800,
  fundUsdcStroops: 100_000_000n, // 10 testnet USDC
} as const;

export type SignerKind = "passkey" | "pin-ed25519";

export interface SignerIdentity {
  kind: SignerKind;
  /** base64url public key: 65-byte P-256 (passkey) or 32-byte Ed25519. */
  publicKey: string;
  /** base64url credential id, passkey only. */
  credentialId?: string;
}
