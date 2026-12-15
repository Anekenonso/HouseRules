# HouseRules testnet USDC + bypass evidence (2026-12-15)

Gate sprint B run by `scripts/testnet-usdc-bypass-spike.mjs`
(2026-12-15T13:22:55.374Z → 2026-12-15T13:27:23.047Z, Stellar **testnet only**).
Machine-readable record: `scripts/usdc-bypass-result.json` (public data only).
This closes the two gaps left by `docs/SPIKE-EVIDENCE.md`: the ruled token
is now **testnet USDC SAC**, and the remaining §7A bypass cases have
submitted-transaction hashes.

## Scope and limits

- Owner/spender are **Delegated G-account signers**; passkey/Ed25519
  enrolment remains UNVERIFIED (unchanged from the XLM spike).
- USDC SAC verified two ways: `Asset(USDC, issuer).contractId(testnet)`
  and Horizon `/assets` `contract_id` both give
  `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`.
- No Circle faucet / signup used. USDC acquired legitimately on testnet:
  friendbot XLM → USDC trustlines → Horizon path-payment strict-send
  (SDEX/AMM). Quote at run start: 20 XLM → 46.9180308 USDC;
  actual received 46.9180236 USDC.
  Both sellers also took trustlines first, so seller refusals are policy
  refusals, not missing-trustline failures.
- Contracts deployed **from the already-uploaded WASM hashes** (no
  re-upload): guard `bea24b95d9dd947d873abe2c7768d42f716a31794e68fd02eb080ea4cbc80853`,
  spending `e0c1bc1d1b9bcce962d32b845644f6b9e5bab4d818beea083487c74c7e475da7`,
  account `f433bcddac259064a0af1288ebb12cbbc87c07eaeb5a4dcc9796f58c6a466cf3`.
- Throwaway keys generated locally (friendbot-funded), stored only in
  gitignored `scripts/.usdc-bypass-keys.json` (0600), never printed.
- Refusal hashes prove the transaction failed and the fee was charged;
  the plain-language reason is app-decoded from the enforcing-resimulation
  diagnostic code, per handoff honesty rules. Balances (smart/approved/
  unapproved USDC + smart XLM) were read before/after every attempt.

## Deployment

| Contract | ID |
|---|---|
| recipient_guard | `CBDA5OUEPCBRDR2A6ZKJNN22SCKZS23KF4FX4XVXPN3EDJ7WEQ23DSCG` |
| spending_limit_policy | `CAIYARCIUNNJJAO2IGFIJRQFX2DL6C6QYYD5YXZT52BENWNNR4FXSYST` |
| smart_account | `CBIBAV6FG3ZDA5IOOXSRMEBT3M35JIEJ6AM6LYPP7GSLNSTXEEIJIP6B` |

| Account | Address |
|---|---|
| deployer | `GBMOO2RUWIRBRFTU2Q5SN2XSP7RWQIC2UQEQ7RK3JORZWBACGLGKY2HD` |
| owner | `GCMBWNHRQQLVD5JSL2R4VFRCMQZWOYFAUCCONNXEPH5OIYCB2TDPVQHJ` |
| spender | `GCZ2QGUQPDAA6VHAPTPJ4T4PPVBQ7A565GYFANUTLZ6HCRAQ6E6MAN3M` |
| approvedSeller | `GATACGYVRO4ZJ5VFADUGD7RPKDT6EL3IDF4BPQXMCBCRW57CFL7XTLP4` |
| unapprovedSeller | `GAB6MGTGHMJ4PO2KCX2AQPKQD3PINXQEAX3URQWHCVKDO3U2AI3G2UV3` |

Muxed approved-seller address used for the mismatch case: `MATACGYVRO4ZJ5VFADUGD7RPKDT6EL3IDF4BPQXMCBCRW57CFL7XSAAAAAAAAABQHELRG`
(allowlist entry is the plain approved G, `muxed_id: None`).

Constructor: owner Delegated (rule 0, `Default`), spender Delegated
(rule 1, `CallContract(USDC SAC)`), both policies stacked, cap
50,000,000 stroops (5 USDC) per 17280 ledgers, spender rule valid
7 days of ledgers, initial allowlist = approved seller (plain).
Smart account funded 10 USDC + 2 XLM (XLM is second-token bait, so the
second-token refusal is not a balance failure).

## Transactions

| Step | Status | Ledger | Fee (stroops) | Diagnostic code | Balances unchanged | Hash |
|---|---|---|---|---|---|---|

| Trustline deployer (USDC) | SUCCESS | 6263470 | 100 | — | — | [b68e686e7ce5…](https://stellar.expert/explorer/testnet/tx/b68e686e7ce58fd0c5fb8024c80dd79cefd2d0bf47e98dee3e2d02a8de2f1925) |
| Trustline approved seller | SUCCESS | 6263471 | 100 | — | — | [d2f9df6c4185…](https://stellar.expert/explorer/testnet/tx/d2f9df6c41858e16ad4a32c589a07c6419eb92359f88ed85c16888b07781fe66) |
| Trustline unapproved seller | SUCCESS | 6263472 | 100 | — | — | [60d073cb7df2…](https://stellar.expert/explorer/testnet/tx/60d073cb7df2f161fae8d124462ec34b0c4256626195a9d829ae924aa1ac0885) |
| Acquire USDC: path payment 20 XLM → USDC (destMin 10) | SUCCESS | 6263473 | 100 | — | — | [5eaa65b7f5b2…](https://stellar.expert/explorer/testnet/tx/5eaa65b7f5b278cc831eb930e1803470b0c8cd573979d44db4f155e34ed0b447) |
| Deploy recipient_guard (existing WASM hash) | SUCCESS | 6263474 | 40479 | — | — | [37e2b1b6a0a3…](https://stellar.expert/explorer/testnet/tx/37e2b1b6a0a340d45f85f936be69babdcfe12c91d4f96f0df3bbde50edf04de7) |
| Deploy spending_limit_policy (existing WASM hash) | SUCCESS | 6263475 | 40468 | — | — | [5d275039481c…](https://stellar.expert/explorer/testnet/tx/5d275039481c785cc7b188fe5ad0a63207cf783c1c0660bd1f13ec7a10249196) |
| Deploy smart_account (USDC ruled token) | SUCCESS | 6263476 | 1584228 | — | — | [2741d335621b…](https://stellar.expert/explorer/testnet/tx/2741d335621b50271a6f6da7796ad7fe027b018be5d7d68359580fc2c8509459) |
| Fund smart account 10 USDC | SUCCESS | 6263477 | 337987 | — | — | [00e2555b9fda…](https://stellar.expert/explorer/testnet/tx/00e2555b9fda4c3361911c2d205c91602faac1bfd0c5abfc66d7bf9598639052) |
| Fund smart account 2 XLM (second-token bait) | SUCCESS | 6263478 | 336856 | — | — | [42120a3a6fe5…](https://stellar.expert/explorer/testnet/tx/42120a3a6fe5e91beecec8392eb2cf330fe8ea19d1bda5e76d1cef8f1a6fbea8) |
| Spender pays unapproved seller 1 USDC | FAILED | 6263480 | 82514 | 4108 RecipientNotAllowlisted | yes | [040a00711567…](https://stellar.expert/explorer/testnet/tx/040a00711567be4f3f6b5ecadcd8f462d57da7e79e6793f7dd002e6ee71e1dd2) |
| Spender pays approved seller 1 USDC | SUCCESS | 6263482 | 1564757 | — | no (moved) | [02f818cda700…](https://stellar.expert/explorer/testnet/tx/02f818cda70024948a99c71bd0598842207bd39bcd635742578df83da5ed87a0) |
| Spender pays approved 5 USDC (1 spent, cap 5) | FAILED | 6263484 | 90336 | 3221 SpendingLimitExceeded | yes | [14ab4a03d608…](https://stellar.expert/explorer/testnet/tx/14ab4a03d6082058e3aba0d85cac1578c4b749419c5bba6a85d158ee74e27ca8) |
| Bypass: approve(smart → spender, 5 USDC) | FAILED | 6263486 | 91622 | 3223 stock spending-limit NotAllowed (non-transfer) | yes | [074c088bb16b…](https://stellar.expert/explorer/testnet/tx/074c088bb16bca85fc6f5952070692c5add5b0883641fe22fe396c818a349d7d) |
| Bypass: transfer_from(spender, smart → unapproved, 0.1) | FAILED | 6263488 | 88180 | 9 SAC error #9 (no allowance) | yes | [22a4025944f5…](https://stellar.expert/explorer/testnet/tx/22a4025944f5b0079022fd529d3bb7d91a75f01abaa7fca6f7a93a3f6395d06d) |
| Bypass: burn(smart, 0.1 USDC) | FAILED | 6263490 | 90127 | 3223 stock spending-limit NotAllowed (non-transfer) | yes | [97af372cb0ec…](https://stellar.expert/explorer/testnet/tx/97af372cb0ecebd6fbe35d822057a7476d34d67dc1fd3e16ce4ada95b5c2b735) |
| Bypass: second token — XLM SAC transfer 0.1 to approved | FAILED | 6263492 | 93704 | 3002 UnvalidatedContext (rule/context mismatch) | yes | [4e0fd3e26eb9…](https://stellar.expert/explorer/testnet/tx/4e0fd3e26eb9ea3bc1ba8cd6e4047ffd47a97b8c182bca73d8a7c53de9dcc298) |
| Bypass: muxed mismatch — approved G, muxed id 12345, 0.1 | FAILED | 6263494 | 90354 | 4108 RecipientNotAllowlisted | yes | [56d91dc4aa98…](https://stellar.expert/explorer/testnet/tx/56d91dc4aa988c7c96a23599963bd6838b774de849203a85f58c25388f270a1e) |
| Bypass: zero-amount transfer to approved | FAILED | 6263496 | 90336 | 4107 InvalidAmount (zero) | yes | [b65dc506a19a…](https://stellar.expert/explorer/testnet/tx/b65dc506a19a37929ba17897b9ee0750262fb009ab751a2f4386ce726a1a9a8a) |
| Bypass: spender selects owner rule (0) | FAILED | 6263498 | 90336 | 3002 UnvalidatedContext (rule/context mismatch) | yes | [a5814525fd23…](https://stellar.expert/explorer/testnet/tx/a5814525fd23c76d9c8491d3a7721f7291ec709ca8da885e8ce3fab9b412ec63) |
| Bypass admin: spender add_recipient(unapproved) | FAILED | 6263500 | 91778 | 3002 UnvalidatedContext (rule/context mismatch) | yes | [faae1a357bd1…](https://stellar.expert/explorer/testnet/tx/faae1a357bd1da32ca2d75823839079a1207414abb5907b99708167fc583f17a) |
| Bypass admin: spender add_signer(accomplice) | FAILED | 6263502 | 88895 | 3002 UnvalidatedContext (rule/context mismatch) | yes | [dbdd301c7155…](https://stellar.expert/explorer/testnet/tx/dbdd301c7155e911810d5d9b2ca591cccc84cdce0da916b498fbe32bc3b410f6) |
| Bypass admin: spender remove_policy(recipient_guard) | FAILED | 6263504 | 88616 | 3002 UnvalidatedContext (rule/context mismatch) | yes | [0f12760e899e…](https://stellar.expert/explorer/testnet/tx/0f12760e899e3c3608f4a6da7237e281f94c357e2df40620f0d564d43f4368eb) |
| Bypass admin: spender add_context_rule(Default, self) | FAILED | 6263506 | 89173 | 3002 UnvalidatedContext (rule/context mismatch) | yes | [7c584ff216d0…](https://stellar.expert/explorer/testnet/tx/7c584ff216d0e761221449ec5d76dfcc7e0c106d1689d1459fdb0b326a3325e4) |
| Bypass admin: spender set_spending_limit(100 USDC) | FAILED | 6263508 | 92289 | 3002 UnvalidatedContext (rule/context mismatch) | yes | [5d4f29a38992…](https://stellar.expert/explorer/testnet/tx/5d4f29a389926b0f8d97da953a7b345b99a797d274468c5c5c07ae8e85c5f8e2) |
| Bypass: expired-auth replay (approved 0.1, auth exp. ledger 6263512) | FAILED | 6263515 | 15571 | — | yes | [991231aee139…](https://stellar.expert/explorer/testnet/tx/991231aee1398fe59147877432eac3e841e66679314d41b4b2db25b0d16e076c) |
| Final approved payment 0.1 USDC (rules intact) | SUCCESS | 6263517 | 138487 | — | no (moved) | [b35ce5022fc0…](https://stellar.expert/explorer/testnet/tx/b35ce5022fc0e1b64e675080c2ca687b5ffe50c064e702e5dc7e7cf4c00ba72b) |

Full hashes:

- Trustline deployer (USDC): `b68e686e7ce58fd0c5fb8024c80dd79cefd2d0bf47e98dee3e2d02a8de2f1925`
- Trustline approved seller: `d2f9df6c41858e16ad4a32c589a07c6419eb92359f88ed85c16888b07781fe66`
- Trustline unapproved seller: `60d073cb7df2f161fae8d124462ec34b0c4256626195a9d829ae924aa1ac0885`
- Acquire USDC: path payment 20 XLM → USDC (destMin 10): `5eaa65b7f5b278cc831eb930e1803470b0c8cd573979d44db4f155e34ed0b447`
- Deploy recipient_guard (existing WASM hash): `37e2b1b6a0a340d45f85f936be69babdcfe12c91d4f96f0df3bbde50edf04de7`
- Deploy spending_limit_policy (existing WASM hash): `5d275039481c785cc7b188fe5ad0a63207cf783c1c0660bd1f13ec7a10249196`
- Deploy smart_account (USDC ruled token): `2741d335621b50271a6f6da7796ad7fe027b018be5d7d68359580fc2c8509459`
- Fund smart account 10 USDC: `00e2555b9fda4c3361911c2d205c91602faac1bfd0c5abfc66d7bf9598639052`
- Fund smart account 2 XLM (second-token bait): `42120a3a6fe5e91beecec8392eb2cf330fe8ea19d1bda5e76d1cef8f1a6fbea8`
- Spender pays unapproved seller 1 USDC: `040a00711567be4f3f6b5ecadcd8f462d57da7e79e6793f7dd002e6ee71e1dd2`
- Spender pays approved seller 1 USDC: `02f818cda70024948a99c71bd0598842207bd39bcd635742578df83da5ed87a0`
- Spender pays approved 5 USDC (1 spent, cap 5): `14ab4a03d6082058e3aba0d85cac1578c4b749419c5bba6a85d158ee74e27ca8`
- Bypass: approve(smart → spender, 5 USDC): `074c088bb16bca85fc6f5952070692c5add5b0883641fe22fe396c818a349d7d`
- Bypass: transfer_from(spender, smart → unapproved, 0.1): `22a4025944f5b0079022fd529d3bb7d91a75f01abaa7fca6f7a93a3f6395d06d`
- Bypass: burn(smart, 0.1 USDC): `97af372cb0ecebd6fbe35d822057a7476d34d67dc1fd3e16ce4ada95b5c2b735`
- Bypass: second token — XLM SAC transfer 0.1 to approved: `4e0fd3e26eb9ea3bc1ba8cd6e4047ffd47a97b8c182bca73d8a7c53de9dcc298`
- Bypass: muxed mismatch — approved G, muxed id 12345, 0.1: `56d91dc4aa988c7c96a23599963bd6838b774de849203a85f58c25388f270a1e`
- Bypass: zero-amount transfer to approved: `b65dc506a19a37929ba17897b9ee0750262fb009ab751a2f4386ce726a1a9a8a`
- Bypass: spender selects owner rule (0): `a5814525fd23c76d9c8491d3a7721f7291ec709ca8da885e8ce3fab9b412ec63`
- Bypass admin: spender add_recipient(unapproved): `faae1a357bd1da32ca2d75823839079a1207414abb5907b99708167fc583f17a`
- Bypass admin: spender add_signer(accomplice): `dbdd301c7155e911810d5d9b2ca591cccc84cdce0da916b498fbe32bc3b410f6`
- Bypass admin: spender remove_policy(recipient_guard): `0f12760e899e3c3608f4a6da7237e281f94c357e2df40620f0d564d43f4368eb`
- Bypass admin: spender add_context_rule(Default, self): `7c584ff216d0e761221449ec5d76dfcc7e0c106d1689d1459fdb0b326a3325e4`
- Bypass admin: spender set_spending_limit(100 USDC): `5d4f29a389926b0f8d97da953a7b345b99a797d274468c5c5c07ae8e85c5f8e2`
- Bypass: expired-auth replay (approved 0.1, auth exp. ledger 6263512): `991231aee1398fe59147877432eac3e841e66679314d41b4b2db25b0d16e076c`
- Final approved payment 0.1 USDC (rules intact): `b35ce5022fc0e1b64e675080c2ca687b5ffe50c064e702e5dc7e7cf4c00ba72b`

## What this proves

- **USDC funding path works without a faucet signup**: 20 testnet XLM
  swapped to 46.9180236 USDC via path payment; smart account
  funded with 10 USDC through the SAC.
- **Core trio on USDC**: unapproved seller FAILED (4108, fee charged,
  balances unchanged); approved seller paid 1 USDC (smart
  100,000,000 → 90,000,000 stroops); over-cap +5 USDC FAILED (3221).
- **approve / burn refused**: FAILED, diagnostic 3223 — the stock
  spending-limit policy's non-transfer refusal fires in the stack
  (guard's 4104 is the same shape; first refusal wins). Because approve
  never landed, **transfer_from** by the spender (own G auth) FAILED
  with SAC error #9: no allowance exists to spend.
- **Second token refused**: XLM SAC transfer to the approved seller
  FAILED 3002 — spender rule is `CallContract(USDC)` only, despite the
  account holding 2 XLM.
- **Muxed mismatch refused**: payment to the approved G with muxed id
  12345 FAILED 4108 (plain entry does not authorize muxed payment).
- **Zero amount refused**: FAILED 4107.
- **Spender selecting owner rule refused**: FAILED 3002.
- **Spender admin attempts all refused** (FAILED, fee charged, balances
  unchanged, diagnostic 3002 rule/context mismatch): add seller,
  add signer, remove recipient-guard policy, create weaker `Default`
  rule for self, raise cap via `set_spending_limit`. (Record-mode sims
  additionally hit the composition guards 4207/4205/4206 for
  add-signer/remove-policy/weaker-rule; enforcing auth refuses first.)
- **Expired-auth replay refused on-chain**: an approved 0.1 USDC payment
  signed with auth expiration ledger 6263512, submitted after expiry,
  was **included FAILED** at ledger 6263515 with fee
  15571 stroops and balances unchanged — not merely
  rejected pre-inclusion.
- **Rules intact afterwards**: final allowlist still exactly the plain
  approved seller; final approved 0.1 USDC payment SUCCESS
  (smart 90,000,000 → 89,000,000 stroops).
- **Every hash re-checked on Horizon testnet**: `successful` flag,
  `fee_charged`, and ledger match this table for all 26 steps
  (`horizonVerified: true` in the JSON).

## Still UNVERIFIED

- Passkey owner / Ed25519 spender enrolment on real phones; recovery.
- Seller claim/exit legs (USDC → naira); mainnet fees/rent; TTL over time.
- Negative amount (zero covered here; negative is guard 4107 by the same
  check, unit-tested, no hash — SAC amounts are i128 and the policy
  check precedes execution).

## Rerun

```bash
cd scripts && npm install && node testnet-usdc-bypass-spike.mjs  # testnet only
```

Fresh throwaway keys and contracts each run; rewrites
`scripts/usdc-bypass-result.json`. Requires the three WASM hashes above
to already exist on testnet (they do; first upload was the XLM spike).
