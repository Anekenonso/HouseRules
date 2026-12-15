# HouseRules contracts — design notes (spike, 2026-12-15)

Sources checked live 2026-12-15: OpenZeppelin docs (Policies, Agent
Wallet, Context Rules, Authorization Flow) and the exact
`stellar-accounts` 0.8.0 / `soroban-sdk` 28.0.0 crate sources from
crates.io. Every API claim below is from those sources, not memory.

## Toolchain (resolved)

- rustc/cargo 1.100.1 (rustup, user-local; `rust-toolchain.toml`
  mirrors OZ v0.8.0: channel `stable` + `wasm32v1-none`. Pin an exact
  channel before mainnet for reproducible builds.)
- Stellar CLI 30.0.1 (prebuilt release, user-local). Required:
  `soroban-sdk` 28 refuses plain `cargo build` for contract WASMs.
- Pins: `stellar-accounts = "=0.8.0"`, `soroban-sdk = "=28.0.0"`;
  `Cargo.lock` committed.

## OZ 0.8.0 facts the design rests on

- `Policy` trait: `enforce / install / uninstall`, each taking
  `(e, …, context_rule: ContextRule, smart_account: Address)`;
  `AccountParams: FromVal<Env, Val>`. Rejection = panic
  (`panic_with_error!` with distinct codes).
- Authorization: caller selects exactly one rule per auth context via
  `AuthPayload.context_rule_ids`; rule must match context type
  (`Default` matches anything, `CallContract(addr)` only that
  contract) and not be expired; then every policy's `enforce` runs.
- **Signer-validation deferral (critical):** if a rule has policies,
  `do_check_auth` does *not* require all rule signers — it passes
  *matched* signers to policies and defers. Stock `spending_limit`
  only checks matched is non-empty. Therefore `recipient_guard`
  requires the full rule signer set (n-of-n, no duplicates), or
  adding a signer to the spender rule would silently make it 1-of-n.
- Stock `spending_limit`: `CallContract`-only install, rolling window,
  rejects non-`transfer` and negative amounts, **allows zero**
  (guard rejects zero, so the stack rejects zero), history cap 815,
  `set_spending_limit` via `smart_account.require_auth()`.
- All stock management functions require the account's own auth
  (context `CallContract(account)`); no lockout guard in stock
  `remove_context_rule`.
- SEP-41 `transfer(from: Address, to: MuxedAddress, amount: i128)`;
  `MuxedAddress::address()` / `id()` split exact destination.
- v0.8.0 auth digest: `sha256(XDR(AuthDigestPreimage { account,
  context_rule_ids, signature_payload }))`. Client must support it
  (smart-account-kit ≥ 0.9 per handoff; prove at spike gate).

## Admin-auth analysis (payer-only seller administration)

`add_recipient` / `remove_recipient` call
`smart_account.require_auth()` (same pattern as stock
`set_spending_limit`). The auth context is
`CallContract(recipient_guard)`. The spender rule is
`CallContract(USDC)` and cannot match it; selecting the owner
`Default` rule requires the owner signer, which the spender does not
hold. A third party naming their own account only edits an allowlist
keyed to themselves; naming the victim's account triggers the
victim's `__check_auth`, which the spender signature cannot satisfy.
Admin also requires an existing installation (no pre-seeding an
allowlist for an account that has not installed the guard).

Soundness condition: no other rule may let the spender authorize
`Default` or `CallContract(recipient_guard)` contexts. The account
contract enforces composition (below); the app must never create
such a rule through another path. Pinned by
`seller_admin_and_management_are_owner_only` at `__check_auth` level.
Note the account has **no `execute` entry point**, so the spender
also cannot make the account the invoker of a guard admin call
(invoker-authorized `require_auth` bypass).

## Composition guards in the account contract

Overrides on stock management functions (all still owner-authorized):

- Owner rule cannot be removed, given an expiry, or stripped of its
  last signer (lockout guard; stock has none).
- Policies cannot be removed from the spender rule (removal loosens;
  revoke the whole rule instead).
- Spender signer can only sit on a `CallContract(token)` rule carrying
  **both** policies; no second spender rule may coexist (cap history
  is per-rule, so two rules would double the cap). After revoke, a
  fresh bounded spender rule may be created and is recorded in config.
- No signer other than the original spender can join the spender
  rule; spender signer cannot join the owner or any other rule.
- Signer-less (policy-only) rules cannot be created.
- Constructor rejects owner == spender, non-positive
  cap/period/validity, identical policy addresses (would collapse the
  policies map and silently drop one policy), policy == token.

Known deliberate allowance: payer may add a recovery signer and/or a
threshold policy to the **owner** rule (1-of-2 recovery needs
`simple_threshold(1)`; without a policy, owner-rule signers are
n-of-n). App must bundle that correctly and test it before balances
grow; a mis-set threshold can lock the owner rule. UNVERIFIED flow.

## Pause / revoke / expiry semantics

- Pause: `remove_signer(spender)` — rule, allowlist, and cap history
  survive; payments fail (guard requires full signer set).
  Reinstate: `add_signer` same spender signer. Pre-pause spend still
  counts against the cap (tested).
- Revoke: `remove_context_rule(spender_rule)` — policies uninstalled,
  state deleted, effective next ledger. Final: re-delegation starts
  with fresh cap history and allowlist (tested). Config records
  `spender_rule_id = u32::MAX` until a fresh rule is created.
- Expiry: spender rule `valid_until = deploy_ledger + valid_for`;
  payer may extend/shorten. Expired rule rejects; owner unaffected
  (tested).

## Error-code map (app refusal reasons; hash proves failure, not reason)

| Code | Meaning | Plain reason |
|---|---|---|
| 4108 | RecipientNotAllowlisted | Seller not approved |
| 3221 | SpendingLimitExceeded (stock) | Over the cap for now |
| 4107 | InvalidAmount (zero/negative) | Amount must be above zero |
| 4104 / 3223 | NotAllowedFunction / stock NotAllowed | Only payments are allowed |
| 4105 | WrongToken | Wrong token |
| 4106 | WrongFrom | Not from this account |
| 4109 | MalformedTransfer | Malformed payment |
| 4110 | SignersNotSatisfied | Spender signature missing/incomplete |
| 3002 | UnvalidatedContext (stock) | Rule expired / wrong rule / paused-revoked path |
| 3000 | ContextRuleNotFound (stock) | Delegation revoked |
| 4201–4208 | HouseRules composition guards | Management blocked (see lib docs) |

## Test evidence (2026-12-15, this workspace)

- `cargo test --workspace`: **42 passed, 0 failed, 0 ignored**
  (recipient-guard 22, smart-account 20, spending-limit wrapper 0 —
  stock logic covered through smart-account tests).
- `stellar contract build` for all three packages: success.
  WASM sizes/hashes at spike commit: recipient_guard 18,294 B
  `bea24b95…`, spending_limit_policy 16,223 B `e0c1bc1d…`,
  smart_account 41,715 B `f433bcdd…` (rebuild to verify; hashes move
  with any source/toolchain change).
- Clippy `--workspace --all-targets`: clean. `cargo fmt`: applied.
- Tests use `Signer::Delegated` + mocked auth: they pin composition,
  context matching, expiry, and policy enforcement — **not** passkey
  or Ed25519 signature verification, client signing, or live-network
  behaviour.

## UNVERIFIED / spike-gate next steps

1. Testnet deploy of all contracts + stock verifier(s); app/kit
   client creates rules and signs spender payment with correct
   `context_rule_ids` under the v0.8.0 digest (kit WASM-hash
   allowlist must include this account WASM — self-built account).
2. Submitted-failure refusal hashes (unapproved, over-cap) with fee
   charged and balances unchanged; explorer-decodable.
3. Passkey (WebAuthn verifier) owner + spender device-key
   (Ed25519 verifier) enrolment on real phones; recovery-signer flow.
4. Direct-contract-call bypass attempts against deployed contracts
   (not just `__check_auth` unit contexts), incl. auth-entry expiry
   replay after seller add / cap raise.
5. Fees, rent/TTL behaviour, deploy cost from live testnet runs.
6. `add_policy` on owner rule / threshold recovery: design + test
   before any balance grows.
7. Exact rustc channel pin + reproducible-build check before mainnet.
