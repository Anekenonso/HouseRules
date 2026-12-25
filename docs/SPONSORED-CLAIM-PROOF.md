# Sponsored seller claim — testnet proof (0 XLM, platform cannot move principal)

**Run:** 2026-12-19 08:43–08:44 UTC, Stellar **testnet only**,
`scripts/sponsored-claim-proof.mjs` (throwaway keys in memory, never
written or printed; friendbot-funded platform + relayer).
**Result: 23/23 assertions PASS.** Re-run any time from `scripts/`:
`node sponsored-claim-proof.mjs --out evidence.json` (exit 0 only if
every assertion holds; the script has no mainnet mode).

Addresses (throwaway, testnet): platform/sponsor
`GAF7ZUM2VUSETYOHI6ZVFWSQY5CZEMCSV4XSRA7J3IIDIKMLQJFZJ5UJ`, relayer
`GBUDA7JF6T2LHSOIVEKDRY4BYONCV4PQREMTK5TNTMKCKBKK72NZF5ZR`, seller
`GAXO2O4SYQVF7BEUUEKCWULFBKM54WDDXKRYYPEANPIWS2S5ZCUO4RYL`,
revocation-demo seller
`GD7CZTCBMGGUMER67OZ7INSADBEK4A3RUM3YUJX4AOY2YIEN7L755BKD`.
USDC = Circle testnet USDC, issuer
`GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, SAC
`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.
`HRTEST` is a test asset issued by the throwaway platform key,
standing in for claim balance where a funded balance is needed; the
seller was **also** funded with 2 real testnet USDC (DEX leg), so
the USDC rows below are the real asset, not the stand-in.

## What was proven

| Step | Hash | Outcome |
|---|---|---|
| Sponsored creation: begin → createAccount(0 XLM) → changeTrust(USDC) → changeTrust(HRTEST) → setOptions(thresholds 1/1/1) → end, signed seller + sponsor | `de47f82056ce6fc1f51c09547d3c26d1de9c904ded1e92ccbcc52c8495017c13` (ledger 6329231) | SUCCESS. Seller: **0.0000000 XLM**, sole signer (weight 1), thresholds 1/1/1, `num_sponsored=4` (account 2 + 2 trustlines; USDC-only seller = 3 reserves = 1.5 XLM locked by sponsor at 0.5 XLM base reserve) |
| Fund seller 10 HRTEST + 2 USDC | `fa96bf119cc0cf58a87524772a3507ac542292ec7bd1758d1e4fc3ea9a3ca8d6`, `3b3af51857867d4ca54559da0a834f3ef44e76d1f172147faf6ebc766e93196c` | SUCCESS |
| Seller pays 1 HRTEST out, seller-signed inner tx, relayer fee-bump | `b6cfcfe363ebf3dc1ac29d0077000f2bfe979d853cd27bdcc22ab05d06c879ae` | SUCCESS, seller still 0 XLM. Fee-bump cannot alter the inner tx |
| Platform tries to pay seller's HRTEST to itself | `d6fba16348dcf14cdc1cb394d660658f0a20dc042bdf3fa939efd8a62cdf7d8c` | `op_bad_auth`, rejected before ledger inclusion (Horizon lookup 404 — recorded, not assumed) |
| Platform tries to add itself as signer | `323ba172b7b20732a7c4e7ec7b13e28ee9055dea18c5c113e233b7886e8c8e0d` | `op_bad_auth`, not included |
| Platform tries account-merge seller → platform | `50cd3139a057f6e559f6bf8650148510f4774c6212059628a8ac5054d8161d13` | `op_bad_auth`, not included |
| Platform tries removing trustline holding a balance | `7213e6adb3725cf506a41a0216b44fe39c62cc1ca97f9830a6d3dca78d00eea1` | `op_bad_auth`, not included |
| Platform tries to pay seller's USDC to itself (classic) | `ca8a04ab2c4e9987fa2a496ec5b92c254e049680324570fe6bb03c644828e631` | `op_bad_auth`, not included |
| Platform invokes USDC SAC `transfer(seller → platform, 1 USDC)` with a platform-signed auth entry for the seller | `e1114ffb525f81e8d52fb99f121c0c0661b942126a6eb161a6c4bc46ae5d0a6a` (ledger 6329238, fee 9357 stroops) | **FAILED on-chain**, fee charged to platform, balances unchanged |
| Sponsor tries to revoke reserve sponsorship under a 0-XLM seller | `d59e1a22906b823b108eea050df423467aef2233a2e72a725463a5b7610c9560` (ledger 6329240) | **FAILED on-chain** `op_low_reserve` — protocol refuses to strand a 0-XLM account |
| Same revocation after that account holds 2 XLM | `e96e5a6a3111ff34c56573015073cd1b17679cfb62a41506464acdf4cd73f3ae` | SUCCESS; reserve liability transfers to the account, its 2 XLM and signers untouched |

Final seller state: 0 XLM, 9 HRTEST, 2 USDC, sole signer,
thresholds 1/1/1, sponsorship intact. Every platform attempt left
principal, signers and trustlines untouched.

## Honest boundaries

- Classic bad-auth transactions are **rejected before inclusion**;
  their hashes above are locally computed and Horizon-404-verified.
  They prove the protocol refused them, not an on-chain refusal
  record. The SAC attempt and the revocation attempt are genuine
  included FAILED transactions with fees charged.
- Sponsorship is reserve liability, not signing authority — but
  sponsor-key custody still matters: a sponsor can revoke once the
  account can cover its own reserves (liability transfer only), can
  refuse future sponsorships, and the relayer can delay/refuse
  fee-bumps (liveness, never redirection). Seller must always have
  an exit that does not need HouseRules: her own key + any Stellar
  tool, plus anyone-can-fund XLM to self-cover reserves.
- Thresholds: creation must include `setOptions` 1/1/1 in the
  sandwich (this script does). Default 0/0/0 is safe only while the
  seller is sole signer; do not ship the default.
- This proves the classic Ed25519 claim account. The smart-passkey
  claim variant (WebAuthn verifier signer on a ruled account) and
  real-phone enrolment timing remain separate gate items
  (`docs/SELLER-CLAIM.md`, `docs/GATE-STATUS.md`); a script with
  throwaway keys does not prove a seller can enrol unaided.
- Testnet USDC/HRTEST are test value. Nothing here proves naira
  landed in a bank/OPay account.
