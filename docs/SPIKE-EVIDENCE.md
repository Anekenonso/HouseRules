# HouseRules testnet spike — evidence (2026-12-15)

Policy-spike execution for handoff §7A, run by `scripts/testnet-spike.mjs`
(2026-12-15T13:02:21.587Z → 2026-12-15T13:03:58.871Z, Stellar **testnet only**).
Machine-readable record: `scripts/spike-result.json` (public data only).

## Scope and limits

- Owner and spender are **Delegated G-account signers**. Passkey (WebAuthn)
  and Ed25519 device-key enrolment remain **UNVERIFIED** — no verifier
  contracts were deployed in this spike.
- Token is the **native XLM SAC**
  (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`), not testnet USDC
  (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`): no testnet
  USDC funding path was available to the spike, and the policy stack is
  token-agnostic (rule is `CallContract(token)`). USDC-SAC behaviour is
  therefore **UNVERIFIED** by this run.
- Throwaway keys were generated locally (friendbot-funded); secrets live
  only in gitignored `scripts/.spike-keys.json` and were never printed.
- Fees are testnet stroops and include rent/TTL extension where entries
  are first written; they are not a mainnet fee quote.

## Deployment

| Contract | ID |
|---|---|
| recipient_guard | `CB35EQNL2TBNADVRKGUQC7UD35DAGKBALCNAVWVI756WK3KT5ZHD54CB` |
| spending_limit_policy | `CCC4SB7Q64CR6UBKZ2VW4BQCPZJBER6CZONRMBNVHX6DP2LVUJ3AJZ3Q` |
| smart_account | `CDFFHGKO55B3YHCTJ52KE3UVDGLPIQZPEEOB4TXQSEBBAJULY7ANBUYM` |

| Account | Address |
|---|---|
| deployer | `GC57GLNYVBC4TPSB7X557VGHDLYKCOCJMXOAJ3SOGVS55TO5RHIXLLNU` |
| owner | `GD5YUSODQLE3S6ITQEDPLUOZGLMPCVQZHCONC5F3MV55DBXPEIQNOF5M` |
| spender | `GCHBURN75XZNVTX5J2YES2PL3BIGLWCDDLZVI2IBNNUZLLCGUXDOAJ2V` |
| approvedSeller | `GCIK4PL33MSQLCFXMRJ5ZF5HGNZV34DA3P2S2Y6GQXSZKAYIBXYEGFLI` |
| unapprovedSeller | `GB2BJL5AJUSNW2GF24PKOUIEJJQOJFAI5J57IS7XHSIFTT5OBAH4TQD3` |

Smart-account constructor: owner Delegated (rule 0, `Default`), spender
Delegated (rule 1, `CallContract(XLM SAC)`), both policies stacked,
cap 50000000 stroops (5 XLM) per 17280 ledgers,
spender rule valid 7 days of ledgers, initial allowlist = approvedSeller
(plain address, no muxed ID). Account funded with 10 XLM via SAC transfer.

WASM hashes (sha256, matching `docs/DESIGN.md`):

- recipient_guard: `bea24b95d9dd947d873abe2c7768d42f716a31794e68fd02eb080ea4cbc80853` (18294 B)
- spending_limit_policy: `e0c1bc1d1b9bcce962d32b845644f6b9e5bab4d818beea083487c74c7e475da7` (16223 B)
- smart_account: `f433bcddac259064a0af1288ebb12cbbc87c07eaeb5a4dcc9796f58c6a466cf3` (41715 B)

Note: upload fees in this run are small because the code entries already
existed from earlier spike attempts the same day. First-upload rent
observed then: spending_limit_policy 28,230,018 stroops, smart_account
88,774,336 stroops (~8.9 XLM); recipient_guard code already existed.

## Transactions

| Step | Status | Ledger | Fee charged (stroops) | Error code | Hash |
|---|---|---|---|---|---|
| Upload recipient_guard WASM | SUCCESS | 6263223 | 46355 (0.0046355 XLM) | — | [0b6b56d385a9…](https://stellar.expert/explorer/testnet/tx/0b6b56d385a972fc4e7f36bd77bf6ca6fa20697634fbf862ed19017dcd6e94ab) |
| Upload spending_limit_policy WASM | SUCCESS | 6263224 | 41294 (0.0041294 XLM) | — | [7654e4b034cd…](https://stellar.expert/explorer/testnet/tx/7654e4b034cdd28107318358f0a6f35b3c8421c214df8c3b5302c831e2d196ba) |
| Upload smart_account WASM | SUCCESS | 6263225 | 103560 (0.010356 XLM) | — | [56a46daceed5…](https://stellar.expert/explorer/testnet/tx/56a46daceed5e880daa99192e5bab435510ecc31be4fe193150556141905aedd) |
| Deploy recipient_guard | SUCCESS | 6263226 | 40368 (0.0040368 XLM) | — | [4dd8ae4951fe…](https://stellar.expert/explorer/testnet/tx/4dd8ae4951fe5b135e20e8a11ec157b519226c39aa57a34dca02562917edccca) |
| Deploy spending_limit_policy | SUCCESS | 6263227 | 40357 (0.0040357 XLM) | — | [176c93d8fe23…](https://stellar.expert/explorer/testnet/tx/176c93d8fe235ba60407960417997af086d1de863eba437401b2206792212a8a) |
| Deploy smart_account (rules + policies) | SUCCESS | 6263228 | 1579440 (0.157944 XLM) | — | [f107c6c4e1bc…](https://stellar.expert/explorer/testnet/tx/f107c6c4e1bce23d1817bd2ba1c82f81573c2a4374ba991d3f75e2edeb69e368) |
| Fund smart account 10 XLM | SUCCESS | 6263229 | 335829 (0.0335829 XLM) | — | [11d47c74ab4c…](https://stellar.expert/explorer/testnet/tx/11d47c74ab4cdb0947c9005b1666c836bbce40d1cb11d504a5a16aa67e72d09e) |
| Spender pays **unapproved** seller 1 XLM | FAILED | 6263230 | 83730 (0.008373 XLM) | 4108 | [56a50de5eee7…](https://stellar.expert/explorer/testnet/tx/56a50de5eee799e0f40e9c617f69f9b89a3069cd78b6d61df72d9bce942a88c6) |
| Spender pays approved seller 1 XLM | SUCCESS | 6263231 | 1559731 (0.1559731 XLM) | — | [58334b716192…](https://stellar.expert/explorer/testnet/tx/58334b716192ff839556bfbb99f3f3900bd0f83e951903906f5dfb73586ab6e6) |
| Spender pays approved seller 5 XLM (1 already spent, cap 5) | FAILED | 6263233 | 91541 (0.0091541 XLM) | 3221 | [f1bb4a7088b1…](https://stellar.expert/explorer/testnet/tx/f1bb4a7088b18538480fad9169d113aa3d40c0a848c56d26e1816f70020c867e) |
| Owner pauses (remove_signer spender) | SUCCESS | 6263234 | 589616 (0.0589616 XLM) | — | [2de61c97522b…](https://stellar.expert/explorer/testnet/tx/2de61c97522bf8c2e41218e129798c88d6b694016199de4af7a0a6e9f3e2031d) |
| Spender pays approved seller 1 XLM while paused | FAILED | 6263235 | 99287 (0.0099287 XLM) | 3016 | [2b97cbbb3608…](https://stellar.expert/explorer/testnet/tx/2b97cbbb360844b37f6242bdae47011df64550586a9e4c30f21e14036631226f) |
| Owner revokes (remove_context_rule spender) | SUCCESS | 6263236 | 25235 (0.0025235 XLM) | — | [d5a4fc3789dd…](https://stellar.expert/explorer/testnet/tx/d5a4fc3789ddcdf031840ca1a79f80dd4c32c5bc03ddc17990badbaa6b6eb714) |
| Spender pays approved seller 1 XLM after revoke | FAILED | 6263237 | 110410 (0.011041 XLM) | 3000 | [c5ea9e6b9420…](https://stellar.expert/explorer/testnet/tx/c5ea9e6b9420b63493a3795d26786c8706e28ce3e708205427418d81f814df9b) |

Full hashes:

- Upload recipient_guard WASM: `0b6b56d385a972fc4e7f36bd77bf6ca6fa20697634fbf862ed19017dcd6e94ab`
- Upload spending_limit_policy WASM: `7654e4b034cdd28107318358f0a6f35b3c8421c214df8c3b5302c831e2d196ba`
- Upload smart_account WASM: `56a46daceed5e880daa99192e5bab435510ecc31be4fe193150556141905aedd`
- Deploy recipient_guard: `4dd8ae4951fe5b135e20e8a11ec157b519226c39aa57a34dca02562917edccca`
- Deploy spending_limit_policy: `176c93d8fe235ba60407960417997af086d1de863eba437401b2206792212a8a`
- Deploy smart_account (rules + policies): `f107c6c4e1bce23d1817bd2ba1c82f81573c2a4374ba991d3f75e2edeb69e368`
- Fund smart account 10 XLM: `11d47c74ab4cdb0947c9005b1666c836bbce40d1cb11d504a5a16aa67e72d09e`
- Spender pays **unapproved** seller 1 XLM: `56a50de5eee799e0f40e9c617f69f9b89a3069cd78b6d61df72d9bce942a88c6`
- Spender pays approved seller 1 XLM: `58334b716192ff839556bfbb99f3f3900bd0f83e951903906f5dfb73586ab6e6`
- Spender pays approved seller 5 XLM (1 already spent, cap 5): `f1bb4a7088b18538480fad9169d113aa3d40c0a848c56d26e1816f70020c867e`
- Owner pauses (remove_signer spender): `2de61c97522bf8c2e41218e129798c88d6b694016199de4af7a0a6e9f3e2031d`
- Spender pays approved seller 1 XLM while paused: `2b97cbbb360844b37f6242bdae47011df64550586a9e4c30f21e14036631226f`
- Owner revokes (remove_context_rule spender): `d5a4fc3789ddcdf031840ca1a79f80dd4c32c5bc03ddc17990badbaa6b6eb714`
- Spender pays approved seller 1 XLM after revoke: `c5ea9e6b9420b63493a3795d26786c8706e28ce3e708205427418d81f814df9b`

## What this proves

- **Unapproved seller refused on-chain**: submitted tx FAILED, fee
  83730 stroops charged, balances unchanged
  (smart 100000000 → 100000000 stroops).
  Enforcing resimulation diagnostic code 4108 (`RecipientNotAllowlisted`).
- **Approved seller paid**: SUCCESS, smart 100,000,000 → 90,000,000 stroops,
  approved seller +10,000,000 stroops.
- **Over-cap refused on-chain**: submitted tx FAILED, fee 91541
  stroops, balances unchanged. Diagnostic code 3221
  (`SpendingLimitExceeded`, stock policy).
- **Pause bites**: after owner `remove_signer`, approved payment FAILED
  (fee 99287, balances unchanged, code 3016
  `UnauthorizedSigner` — spender signer no longer in the rule).
- **Revoke bites**: after owner `remove_context_rule`, payment FAILED
  (fee 110410, balances unchanged, code 3000
  `ContextRuleNotFound`).
- All five payment hashes were re-checked on Horizon testnet
  (`successful` flag, `fee_charged`, ledger match this table).
- Refusal hashes prove the transaction failed and the fee was charged;
  the plain-language reason is app-decoded from the diagnostic error
  code (4108/3221/3016/3000), per handoff honesty rules.

## Signing path exercised

OpenZeppelin `stellar-accounts` 0.8.0 auth ("preimage-v1", as in
smart-account-kit 0.11.1): `AuthPayload { context_rule_ids, signers:
{ Delegated(G): "" } }` on the smart-account auth entry, plus a nested
auth entry where the Delegated G account authorizes
`smart_account.__check_auth(AuthDigestPreimage { account,
context_rule_ids, signature_payload })` via `require_auth_for_args`.
Auth entries expire 12 ledgers after signing. Submitted failures were
built by signing first, resimulating in enforcing mode (which refuses),
then merging footprints from the record-mode sim, storage-touching read
calls and earlier successful invokes, and submitting anyway — the policy
panic inside `__check_auth` is an execution failure, so the tx is
included with fee charged and balances unchanged.

## Not proven here (still UNVERIFIED)

- Passkey owner / Ed25519 spender enrolment on real phones; recovery flow.
- Testnet USDC SAC as the ruled token; seller claim/exit legs.
- Remaining §7A bypass cases on-chain (approve/transfer_from, burn,
  second token, muxed-ID mismatch, zero/negative, tamper/replay,
  spender selecting owner rule, spender admin attempts, expired auth
  replay after seller add) — covered by unit tests, not yet by hashes.
- Mainnet fees/rent, TTL behaviour over time, reproducible builds.

## Rerun

```bash
stellar contract build --package recipient-guard
stellar contract build --package spending-limit-policy
stellar contract build --package smart-account
cd scripts && npm install && node testnet-spike.mjs   # testnet only
```

Each run generates fresh throwaway keys and fresh contracts and rewrites
`scripts/spike-result.json`; update this doc from that file after a rerun.
