# Contracts — complete-before-mainnet package

Austin's rule: finish every detail under the hood **before**
mainnet; no returning to testnet to fix things afterwards. This doc
is the contracts slice of that package: what is now in the repo,
what was actually verified, the exact remaining commands, cost
envelopes, and the approvals/funding only Austin can give. Nothing
here authorises a mainnet deploy by itself.

## 1. Inventory (all five contracts, one workspace)

| Package | Role | Logic owner |
|---|---|---|
| `contracts/recipient-guard` | Seller allowlist policy (4108 etc.) | HouseRules custom |
| `contracts/spending-limit-policy` | Rolling-cap policy wrapper | Stock OZ, no local logic |
| `contracts/smart-account` | Ruled account (owner + spender rules) | HouseRules composition on stock OZ |
| `contracts/ed25519-verifier` | Device-key verifier | Vendored stock OZ example v0.8.0 |
| `contracts/webauthn-verifier` | Passkey verifier | Vendored stock OZ example v0.8.0 |

Pins: `stellar-accounts = "=0.8.0"`, `soroban-sdk = "=28.0.0"`
(workspace `Cargo.toml`), Stellar CLI **30.0.1** exactly
(deploy script and CI both refuse anything else). Verifier
provenance/trust path: `docs/VERIFIERS.md`. Sponsored-claim proof:
`docs/SPONSORED-CLAIM-PROOF.md`. Operations:
`scripts/deploy-contracts.sh`, `scripts/ttl-keeper.mjs`,
`scripts/sponsored-claim-proof.mjs`, CI workflow (`docs/contracts-ci.workflow.yml` — move to `.github/workflows/contracts.yml`; the GitHub App used to author this PR lacks workflows permission, verified by a 403 on push).

Still custom/unaudited: `recipient-guard` + account composition.
Vendoring verifiers does not audit HouseRules code; small caps
while any custom component holds funds (unchanged from
`docs/CONTRACTS.md`).

## 2. Verification status (honest)

Verified in the authoring environment (2026-12-19, testnet):

- Sponsored seller claim at 0 XLM + platform-principal attempts:
  **23/23 assertions PASS**, hashes in
  `docs/SPONSORED-CLAIM-PROOF.md`.
- TTL keeper `--check` against live testnet entries, and `--extend`
  end-to-end: throwaway ruled-account instance extended
  70,164 → 535,679 ledgers remaining, hash
  `9c6c8d87ce3ffe996c650e99da67efb41034e13aafda08bd4c5da763579e3142`,
  fee charged 2,019,273 stroops (0.202 XLM testnet). That run also
  measured the core TTL risk: instance had ~4.1 days left while
  persistent rule data had ~27 days — instance/code are the weak
  link, hence deploy-time extension + keeper.
- Deploy script dry-run plan + mainnet guard refusal; script syntax
  checks (`bash -n`, `node --check`).
- App production build (`pnpm build`) on the merged-with-main tree,
  verified locally 2026-12-19 (this PR touches no app code).

**UNVERIFIED** (no Rust/Stellar toolchain in authoring
environment): contract build/test/clippy/fmt including the two new
verifier crates, `Cargo.lock` regeneration for the new workspace
members, WASM sizes/hashes for verifiers, deploy-script execute
path against a real CLI, mainnet rent/fee actuals. Exact commands,
in order, on a machine with the pinned toolchain (CI runs the same
on every PR — do not merge on red):

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace            # regenerates Cargo.lock; commit it
stellar --version                 # must report 30.0.1
scripts/deploy-contracts.sh build # all 5 WASMs + SHA-256/sizes
# Testnet rehearsal (friendbot-funded identity), then verify each:
scripts/deploy-contracts.sh deploy-shared --network testnet --source <identity> --execute
scripts/deploy-contracts.sh verify --network testnet --id <id> --wasm target/wasm32v1-none/release/<name>.wasm
node scripts/ttl-keeper.mjs --manifest scripts/ttl-manifest.testnet.json --check
node scripts/sponsored-claim-proof.mjs --out /tmp/evidence.json
```

Also pin the exact rustc channel in `rust-toolchain.toml` before
mainnet (currently `stable`, mirroring upstream; reproducible
builds need an exact version — record the one CI used).

## 3. Deploy sequence (per network, testnet rehearsal first)

1. Build (§2), record WASM SHA-256 + sizes + git commit + tool
   versions. Two independent builds must match hashes, or stop.
2. `deploy-shared --execute`: deploys both verifiers,
   recipient-guard, spending-limit-policy; uploads smart-account
   WASM; extends every instance + code entry to 535,679 ledgers
   immediately; writes `deploy-manifest.<network>.log`.
3. `verify` every deployed ID against its local WASM. Mismatch =
   stop, never configure the app against it. This read-back is the
   trust path for `Signer::External` verifier IDs.
4. Fill `scripts/ttl-manifest.<network>.json` (from the example;
   IDs/hashes only), run keeper `--check` — all OK, none WARN.
5. Configure app env with verifier/policy IDs + smart-account WASM
   hash. Treat this config change as the trust decision: approver
   sees manifest hashes while approving.
6. Per household: app instantiates smart-account from the uploaded
   WASM hash with constructor args, then the account is added to
   the keeper manifest (rule/signer/policy IDs from
   `get_context_rule`) **before** funding it. No funded account
   exists outside the keeper manifest — that is the rule that
   prevents dormant-account archival.
7. Seller claim accounts: sponsored sandwich incl. thresholds
   1/1/1 (`docs/SPONSORED-CLAIM-PROOF.md`); sponsor balance alert
   below N sellers × 1.5 XLM locked reserves.

Rollback reality: deployed contracts are immutable and there is no
admin/upgrade path in verifiers or policies. A bad deploy is
abandoned (new IDs, reconfigure, rotate signers under owner rule),
never patched in place. That is why steps 1–4 precede any funding.

## 4. TTL / rent operations

Entries that archive independently — keeper covers all of them:
shared contract instances + code (×4), smart-account code, per
household: account instance, `ContextRuleData`, `SignerData`,
`PolicyData`, `PolicyLookup`, `SignerLookup`, guard allowlist
entry, spending-limit state entry. Contract-internal
`extend_ttl` on access (guard/policy/account storage, ~30-day
amounts) helps active households; the keeper is the dormant
backstop and the only thing extending instance/code on schedule.

- Schedule: keeper `--check` daily (alert on exit ≠ 0);
  `--extend` weekly or on WARN (below 7 days). Extension is
  permissionless; keeper key holds no authority, only XLM for
  rent/fees — separate it from sponsor/relayer/deployer keys.
- Extension cannot restore an archived entry. Keeper refuses and
  names missing entries; restore first
  (`stellar contract restore --id/--wasm-hash`, then extend), and
  treat any archival as an incident: a payment path was down.
- Revoked-rule entries are deleted, not archived; remove them from
  the manifest at revoke time or the keeper will report
  MISSING forever (measured behaviour on the throwaway account).
- USDC SAC instance/code are Circle/protocol-maintained; monitor
  read-only if desired, do not budget rent for it.

## 5. Cost envelope (estimate — measure, then fund)

Mainnet actuals are **UNVERIFIED** until simulated/deployed;
testnet-measured anchors: instance TTL extension ≈ 0.202 XLM for
+~465k ledgers (small entry); SAC refusal fee 9,357 stroops;
classic ops 100 stroops/op base fee. Rent scales with entry size ×
ledgers, so code entries (guard ~18 KB, spending ~16 KB,
smart-account ~42 KB at spike commit; verifiers TBD at build) cost
more than instances. Budget envelopes to fund against, then true-up
from the testnet rehearsal manifest + mainnet simulation:

| Item | Envelope | Notes |
|---|---|---|
| Shared deploy: 4 deploys + 1 upload + initial instance/code TTL to max | 5–15 XLM one-off | Dominated by code-entry rent |
| Per household account: instantiate + initial TTL + keeper registration | 1–3 XLM | App deploy path; measure in rehearsal |
| Keeper: monthly extension, shared contracts | 1–3 XLM/mo | 6 code/instance entries at max TTL |
| Keeper: monthly extension, per household | 0.2–1 XLM/mo | Dormant accounts; active ones self-extend on access |
| Seller sponsorship | 1.5 XLM locked per USDC-only seller + ~0.001 XLM fees | Locked, not spent; released only if entries removed/revoked when coverable |
| Relayer fee-bumps | ~0.00002 XLM classic; Soroban payments measured 0.3–0.5 XLM max-fee reservation, charged less | Existing app fee caps apply |

Fund deployer, keeper, sponsor and relayer as four separate keys
with separate balances/alerts. No key that can move user principal
exists in this design; do not create one for convenience.

## 6. Exact Austin approvals / funding remaining

Nothing below is done by merging this package:

1. **Approve the package + CI green**: merge only with
   the contracts CI workflow passing (after moving `docs/contracts-ci.workflow.yml` to `.github/workflows/contracts.yml`) (build/test/clippy/
   fmt + WASM hashes) and `Cargo.lock` regenerated/committed.
2. **Pin rustc**: approve the exact channel version CI used;
   commit it in `rust-toolchain.toml`.
3. **Testnet rehearsal sign-off**: deploy-shared + verify + keeper
   check on testnet, manifest reviewed; sponsored-claim script
   re-run green. (No real money; friendbot.)
4. **Mainnet keys**: create deployer / keeper / sponsor / relayer
   identities in the Stellar CLI keystore + platform secret store
   (never chat/repo), fund per §5 envelopes with buffer, set
   balance alerts. Austin holds/approves custody for each.
5. **Mainnet deploy approval**: explicit go, with WASM hashes +
   manifest in front of him; run with
   `HR_MAINNET_CONFIRM=deploy-mainnet`. Then verify read-backs
   before app config changes.
6. **App config approval**: verifier/policy IDs + smart-account
   WASM hash into production env; keeper manifest + daily check
   scheduled (cron/host decision) before first funded household.
7. **Caps + roster gates unchanged**: small caps while custom
   contracts hold funds; seller/household onboarding only under
   the existing gate checklist (`docs/GATE-CHECKLIST.md`) — this
   package closes the contracts/verifier/TTL/sponsored-claim slice,
   not the roster, phone-matrix, or willingness-to-pay gates.

<!-- preview retrigger 2026-12-19: Neon preview branches cleaned -->
