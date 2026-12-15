# HouseRules contracts (spike)

Ruled smart-account contracts for HouseRules: a payer-owned account
where a spender can only pay approved sellers, under a rolling cap,
before an expiry, revocable by the payer. Built on OpenZeppelin
`stellar-accounts` **0.8.0** with `soroban-sdk` **28.0.0** (exact pins;
do not silently upgrade).

> **Unaudited.** `recipient_guard` and the account composition are
> custom HouseRules code. The bypass test suites are a spike gate, not
> an audit. Small caps while any custom component holds funds.

## Layout

| Path | What |
|---|---|
| `contracts/recipient-guard/` | Custom policy: mutable seller allowlist keyed by (smart account, context rule); `transfer`-only, exact address + muxed-ID matching, full rule-signer enforcement, payer-only admin. |
| `contracts/spending-limit-policy/` | Deployable wrapper around the stock OpenZeppelin `spending_limit` policy (rolling-window cap). No HouseRules logic. |
| `contracts/smart-account/` | Ruled account: owner `Default` rule + spender `CallContract(token)` rule with both policies stacked, expiry, lockout/composition guards. |
| `docs/DESIGN.md` | Admin-auth analysis, design decisions, error-code map, UNVERIFIED items, spike-gate next steps. |

Verifier contracts (WebAuthn passkey, Ed25519 device key) are stock
OpenZeppelin examples and are **not** in this workspace yet; deploy
them from `stellar-contracts` v0.8.0 examples or vendor them in a
follow-up. Signers are passed to the account constructor as
`Signer::External(verifier, key_data)` (or `Signer::Delegated(address)`).

## Build and test

Requires Rust (see `rust-toolchain.toml`; spike used rustc 1.100.1)
and Stellar CLI ≥ 25.2.0 for WASM builds (spike used 30.0.1;
`soroban-sdk` 28 refuses plain `cargo build` for contracts).

```bash
cargo test --workspace
stellar contract build --package recipient-guard
stellar contract build --package spending-limit-policy
stellar contract build --package smart-account
# WASMs land in target/wasm32v1-none/release/
```

## Deployment order (testnet spike)

1. Deploy `recipient-guard` and `spending-limit-policy` once (shared
   policy contracts; state is keyed per account + rule).
2. Deploy verifier contract(s) (stock examples, see above).
3. Deploy one `smart-account` per spender/household with constructor
   args: `owner`, `spender`, `token` (USDC SAC), both policy
   addresses, `spending_limit`, `period_ledgers` (17280 ≈ 1 day),
   `valid_for_ledgers`, `initial_recipients`.
4. Fund the account with USDC; payer adds/removes sellers via
   `recipient_guard.add_recipient(smart_account, spender_rule_id, …)`
   authorized by the owner rule. Cap history is unaffected.
5. Pause = `remove_signer` (spender) on the account; reinstate =
   `add_signer` the same spender signer. Revoke =
   `remove_context_rule(spender_rule_id)` (final; policy state deleted).

Record contract IDs, deploy transaction hashes, and WASM hashes
together at deploy time. Nothing here has been deployed yet.
