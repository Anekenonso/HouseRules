# Recorded-refusal probe footprint

Unapproved and over-cap probes are deliberately submitted failed
transactions; their hashes are recorded-refusal proof only if the
transaction actually reaches the recipient-guard / spending-limit
policy and is refused with 4108 / 3221.

## The bug

Recording-mode simulation does not run the smart account's
`__check_auth`, so its footprint misses every key the auth path
reads: `ContextRuleData`, `PolicyData`, `SignerData`, the
recipient-guard allowlist entry, the spending-limit history entry,
and the external signer's verifier instance/code. Assembling a probe
from that footprint alone makes the submitted transaction trap with
`sceStorage:scecExceededLimit` inside `__check_auth` before either
policy can refuse.

Austin's 2026-12-16 phone probes failed exactly that way —
`03c28102fb4fa8c3d3d438d68c788004420ccfd5847fb85e800f2c9e79511d2c`
(unapproved) and
`af5e5b450157b9c0572507e9da513ecddb6d88bad33d26a001c2c0e8f6710df6`
(over-cap) — so they do not prove guard enforcement. A successful
payment's footprint (14 read-only / 4 read-write keys) shows the
missing set; the failed probes carried only 3 / 3.

## The fix

`src/lib/stellar/refusal-footprint.ts` merges footprints from:

- the payment simulation,
- read simulations touching the auth storage
  (`get_context_rule`, guard `get_recipients`,
  spending-limit `get_spending_limit_data`), gathered before signing,
- any footprint the enforcing re-simulation error response carries,
- manually built verifier instance/code keys for external signers
  (no read call touches the verifier),
- the spending-limit per-account entry promoted to read-write, as in
  a successful payment's footprint.

Declared resources are generous on instructions (auth verification
needs far more than the recording simulation reports) while the
resource fee stays within the relayer's 0.5 XLM envelope cap.
Both the browser payment path (`chain-client.ts`) and the kit
adapter (`kit-adapter.ts`) assemble refusals this way.

## Spike evidence (2026-12-16)

`bun scripts/probe-footprint-spike.ts` deploys a throwaway ruled
account (external Ed25519 payer/spender, cap 2 testnet USDC, one
approved seller), funds 10 testnet USDC, and runs both probes plus an
approved payment through the production envelope builder:

- Ruled account:
  `CAKDQFPM3OUYZVLFYIM7HTIMKCJMG332HBKW244G4MD6ET24K2LSPSLO`
- Unapproved probe 0.1 USDC: FAILED, code **4108**, ledger 6280795,
  envelope fee 3,098,607 stroops,
  `e1a82117c94cc6a703bf622ec098af4c1a360fa3885c71a2c72e5e5530cbc586`
- Over-cap probe 2.1 USDC: FAILED, code **3221**, ledger 6280796,
  envelope fee 3,098,612 stroops,
  `bb4732c860af14b21d16a06683068ecf84f66db465dd38e81d4ce5e93ba013df`
- Approved payment 1 USDC: SUCCESS, ledger 6280797,
  `952be6a224987a0e099263e95dbf499ba33dcccb38537bd68f395d4d03fdaddd`

Codes are decoded from on-chain diagnostic events
(`"error":{"contract":4108}`), not from simulation. Real-phone probe
after merge/deploy remains the final verification; passkey (WebAuthn
verifier) footprint uses the same merged path but is UNVERIFIED until
Austin runs it.

<!-- Preview retriggered 2026-12-16 after Neon preview-branch cleanup. -->
