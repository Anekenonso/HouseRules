# Mainnet-ready code — what changed, what Austin approves

Code slice only. **No mainnet deploy, spend, or keys in this PR.**
Merging it does not flip the live deployment: the default network
stays testnet until the env sheet below is applied at migration.

## Network config (single source: `src/lib/stellar/network.ts`)

- `NEXT_PUBLIC_STELLAR_NETWORK=testnet` (default) or **exactly
  `public`** for mainnet — the same value the copy label gate
  (`src/lib/network-labels.ts`, PR #37) keys on. Do not put `mainnet`
  in deployment env: code accepts it as an alias, but labels would
  stay test-preview.
- Mainnet pins: USDC issuer
  `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`, SAC
  `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`, Horizon
  `https://horizon.stellar.org`, RPC provider-configurable (default
  `https://mainnet.sorobanrpc.com`). Cross-network endpoints refuse.
- Mainnet contracts (smart-account WASM hash, recipient guard,
  spending-limit policy, WebAuthn + Ed25519 verifiers) come from the
  `NEXT_PUBLIC_*` env names in `.env.example`. Until Austin approves
  the deployed mainnet addresses, chain actions fail closed naming
  the missing vars — never a silent testnet fallback.
- Explorer links are per row/transaction network (`public` vs
  `testnet`); archived testnet rows keep testnet links forever.

## Money flow

- Payer-funded households: activation deploys the ruled account and
  returns deposit instructions (address, USDC issuer, balance read).
  The sponsor never funds households or holds a USDC float; its only
  funding role is creating a seller claim account with **2 XLM**.
- Caps: max payment **20 USDC**, tester household daily-cap guidance
  **2–5 USDC/day**, fee cap **0.5 XLM**/envelope, relayer daily
  **20 XLM / 100 submissions** (env may only lower).

## Routes

- Canonical `/household` + `/household/invite` and `/api/household/*`;
  legacy `/testnet` + `/api/testnet/*` keep working. Passkey RP ID is
  the domain `houserules-pay.vercel.app` — path changes do not affect
  enrolled passkeys. Invite links now point at `/household/invite`.

## Database (migration `0002_mainnet_ready.sql`)

- `households.network` (existing rows stay `testnet`, new rows default
  `mainnet`; app always writes the active network explicitly),
  `households.pilot_approved`, proof/alert network check widened to
  `testnet|mainnet` with `mainnet` default, proof disclosure columns
  (funding source, seeded amount, pair label, repeat-of hash,
  seller-exit gross/fee/exact-net/app), network indexes.
- Proof API/page filter by network; counts never blend. Seeded rows
  without an amount are rejected; seller-exit net must equal
  gross − fee.

## Security blockers closed here (PR #36 F-02/F-07/F-09/F-11)

- F-02: mainnet household creation needs an Austin-issued pilot code
  (env holds SHA-256 hashes only); activation requires a
  pilot-approved household; per-day caps on activations (5) and
  seller claim creations (10 × 2 XLM), env may only lower.
- F-07: all routes use the streaming body cap and the trusted-proxy
  rate-limit bucket (platform header / last forwarded hop).
- F-09: bundle signer material is role-scoped — own row only, payer
  additionally sees the spender's for admin envelopes; unauthenticated
  invite preview sees none.
- F-11: per-actor rate limits on activate/admin/trustline/invites/
  household creation.

## Austin approvals / funding remaining (exact)

1. Approve mainnet contract deployments + addresses (verifier slice)
   and set the five `NEXT_PUBLIC_*` contract env vars.
2. Fund mainnet relayer (fees; daily ceiling 20 XLM) and sponsor
   (2 XLM per seller claim; daily ceiling 10 claims) accounts; set
   `RELAYER_SECRET_KEY` / `SPONSOR_SECRET_KEY` in Vercel only.
3. Issue pilot codes; put only their SHA-256 hashes in
   `HOUSERULES_PILOT_CODES_SHA256`.
4. Apply migration 0002 to Neon, then set
   `NEXT_PUBLIC_STELLAR_NETWORK=public` + mainnet RPC/Horizon env and
   redeploy — in that order, once, at migration.
5. First-household rehearsal: payer deposit lands, approved payment,
   unapproved probe (mainnet probe pays the recipient-guard contract —
   verify 4108 on first run), over-cap probe, seller exit exact net.

Checks 2026-12-19 on this tree: lint 0 errors, typecheck clean, 280 unit tests pass, production build pass.

<!-- preview retrigger 2026-12-19: Neon preview branches cleaned -->
