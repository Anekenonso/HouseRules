# Kit signing — smart-account-kit 0.11.1 against the HouseRules account

Gate A evidence, 2026-12-15, testnet only. Pins: `smart-account-kit@0.11.1`,
`smart-account-kit-bindings@0.6.0`, `@stellar/stellar-sdk@17.4.0`.
Script: `scripts/kit-signing-spike.mjs` (resumable; throwaway keys in a
gitignored `keys.json`, public results in `state.json`).
Adapter: `src/lib/stellar/kit-adapter.ts`. Tests: `tests/kit-adapter.test.ts`.

## Verdict

Kit **wallet management** cannot drive this account; kit **signing
primitives** can, and did, on testnet. The adapter is therefore kit
primitives + stellar-sdk assembly, labelled as such. Do not pitch this as
"built on Smart Account Kit wallet" without that qualifier.

## Why wallet management does not fit (proven, not assumed)

1. **Constructor mismatch.** The ruled account WASM
   `f433bcdd…66cf3` is a custom HouseRules wrapper, not the stock OZ
   account. Its `__constructor` is
   `(owner: Signer, spender: Signer, token, spending_limit_policy,
   recipient_guard_policy, spending_limit: i128, period_ledgers: u32,
   valid_for_ledgers: u32, initial_recipients: Vec<Recipient>)`
   (read from the on-chain contract spec). `kit.createWallet()` deploys
   `(signers, policies)`; simulating that shape against this WASM fails
   with `MismatchingParameterLen`. Deploy must be stellar-sdk
   `Operation.createCustomContract` (or bindings generated from this WASM;
   stock `smart-account-kit-bindings` deploy also fails against it).
2. **Unknown WASM hash.** `f433bcdd…` is not in the kit's
   `KNOWN_AUTH_DIGEST_SCHEMES` (canonical 0.8.0 is `c514d35e…` →
   `preimage-v1`). The kit refuses to sign for unmapped hashes. Fix, in
   config: `authDigestSchemes: { [wasmHash]: "preimage-v1" }` plus
   `acceptedWasmHashes` / `acceptedBirthWasmHashes` containing the hash.
   Pin hash + scheme together; a rebuilt WASM needs a new entry.
3. **Passkey-connected managers.** `kit.rules`, `kit.policies`,
   `kit.signers`, `kit.multiSigners`, `kit.sign/signAndSubmit`,
   `kit.transfer` all require a wallet connected via WebAuthn
   (`createWallet` / `connectWallet`). There is no headless/delegated-only
   connection. `kit.buildPoliciesScVal` throws `Wallet not connected`
   before connection (observed); the adapter encodes the policies map
   itself. `kit.convertPolicyParams("spending_limit", …)` works
   unconnected (observed) and is used.
4. **Existing spike account** `CDFFHGKO…NBUYM`: read-only check shows
   `get_config` owner `Delegated(GD5YUSOD…OF5M)`, spender
   `Delegated(GCHBURN7…DOAJ2V)`, `spender_rule_id = 4294967295` (none),
   token = native SAC, rule count 1 (owner only). No keys for it were
   available to this spike, so nothing was signed against it; it was not
   mutated. A fresh account with identical WASM/policies was used instead.

## What the kit does provide (API facts, from installed 0.11.1 types)

- Config: `SmartAccountConfig { rpcUrl, networkPassphrase, accountWasmHash,
  acceptedWasmHashes?, acceptedBirthWasmHashes?, authDigestSchemes?,
  webauthnVerifierAddress (required even if unused), ed25519VerifierAddress?,
  defaultPolicies?, storage?, indexerUrl?, relayerUrl?,
  signatureExpirationLedgers? }`.
- Wallet: `createWallet(app, user, {autoSubmit, autoFund, policies})`,
  `connectWallet({credentialId?, contractId?, prompt?, fresh?})`,
  `disconnect()`, `authenticatePasskey()`, `discoverContractsByCredential/
  ByAddress`, `fundWallet()`, `transfer(token, recipient, amount)`,
  `execute/executeAndSubmit`, `upgrade()`.
- Signing: `sign(tx, {credentialId, expiration, resolveContextRuleIds})`,
  `signAndSubmit`, `signAdmin/signAndSubmitAdmin` (admin mutations),
  `signAuthEntry(entry, {credentialId, expiration, contextRuleIds})`.
  Generic signing refuses wallet-mutation functions; admin path required.
- Managers (connected only): `kit.rules.add(contextType, name, signers,
  policies: Map<address, params>, validUntil?)`, `.get/.list/.remove/
  .updateExpiration`; `kit.policies.add(ruleId, policy, installParams)`,
  `.remove`, `.idOf`; `kit.signers.addPasskey/addDelegated/addBatch/
  .remove/.idOf`; `kit.multiSigners.operation/adminOperation/transfer`
  with `SelectedSigner[]` (`passkey | wallet | ed25519`).
- Custom policies: `PolicyConfig { address, type: "custom", installParams:
  xdr.ScVal }`; known types `threshold | spending_limit |
  weighted_threshold` are converted by the kit. Guard params are custom:
  `RecipientGuardAccountParams { recipients: [{address, muxed_id}] }`
  (from the deployed guard's spec; token comes from the rule's
  `CallContract` target).
- Exported primitives used by the adapter: `computeEntryAuthDigest`
  (returns `delegatedAuthArgs`: `[preimage]` for `preimage-v1`),
  `signAuthEntryWithSigners` + `Ed25519Signer` (External signers only;
  refuses admin mutations and AddressWithDelegates),
  `kit.externalSigners.addFromSecret / addEd25519FromSecret /
  signAuthEntry(preimageXdr, address)`, builders
  `createDelegatedSigner/createExternalSigner/createWebAuthnSigner/
  createEd25519Signer/createCallContractContext/createSpendingLimitParams`,
  `signerToScVal`, `MemoryStorage`, `KNOWN_AUTH_DIGEST_SCHEMES`.
- Delegated signing shape (same as kit multiSigners internally): account
  entry signature = `AuthPayload { context_rule_ids, signers:
  { Delegated(addr): empty bytes } }`; plus a nested entry for the G
  address whose root invocation is `__check_auth(delegatedAuthArgs)` on
  the account, signed as a normal address-credential entry. Simulation on
  Protocol 30 returns **AddressV2** credentials — preserve the variant.

Sources: installed package `dist/*.d.ts`/`dist/**/*.js` (0.11.1, primary);
Stellar docs guestbook frontend (create/connect/transfer flow);
OpenZeppelin docs context-rules + signers-and-verifiers (Delegated =
`require_auth_for_args(preimage)`, entries not returned by simulation).

## Testnet proof (fresh account, native SAC as token)

Account `CA3G664HVBIX5HK4N4PKCCESMK73SU3S3SYUYTBG34K5GFPYU7EU6WZH`,
owner rule 0 (Delegated payer), spender rule 1 (Delegated spender,
guard `CB35EQNL…54CB` + spending `CCC4SB7Q…AJZ3Q`, cap 10 XLM/17280
ledgers, seller allowlisted at construction). Relayer sources/fees every
tx; auth TTL 12 ledgers.

| Step | Hash | Status |
|---|---|---|
| Deploy HouseRules account | `42bf8af1151026262889b35210d82fe52ec79b685192d22dad3ea716407ad027` | SUCCESS |
| Fund 100 XLM (payer → account) | `edc5c0b39ad97404910bbd792cbcac0ae95e1319cffa8e716a22c2eb5e373548` | SUCCESS |
| Spender pays approved seller 1 XLM | `763a3eff069d5ed18c44d1a20755fa36e8b4a19cd37aa35b17fa0da3b1f4968c` | SUCCESS |
| Spender pays unapproved 1 XLM | `57b331ba71a2f667dd8a37c425e0f225ce89935c5cb0b07048e2f28e30c731ad` | FAILED (recorded refusal) |
| Spender pays approved 20 XLM (over cap) | `eed024e389c92cabb7b846cefd7e25c52565f53ec314a1763961629115d4772b` | FAILED (recorded refusal) |
| Payer adds probe rule with both policies | `b9f313496345722c3b7dc5bbf7f088a3513e7841d6c744d59b2c98d99d4aa89a` | SUCCESS |
| Payer removes probe rule | `669dc0671916ffae60d7763e21f616023b30ebcaf36a6f7338fa476ccfc43056` | SUCCESS |

Statuses re-verified via RPC `getTransaction` after the run. Refusals were
deliberately submitted after re-simulation failed (`Auth, InvalidAction`),
assembled from the first simulation's footprint — fee charged, hash public.
A spender-signed second rule is blocked by the account itself:
`WeakerSpenderRuleBlocked (4206)` observed in simulation; the probe rule
was payer-signed. Other account guards in spec: 4202–4208 (owner-rule
removal/expiry, last-owner-signer, spender-policy removal, spender signer
change, signerless rule).

What this proves: delegated payer/spender signing via kit primitives
against the real WASM + both real policies, approved payment, two recorded
refusals, rule add/remove with custom policy. What it does not prove:
passkey signing, USDC SAC (native SAC used; guard derives token from rule
target so mechanism is identical, but the USDC path itself is untested),
seller claim enrolment, mainnet anything.

## UNVERIFIED / blockers for the product path

- **Passkey owner/spender** via `kit.connectWallet/sign/signAdmin` against
  this WASM: UNVERIFIED. Birth-provenance checks expect the kit
  constructor shape; expect friction. Needs a browser + real WebAuthn
  verifier address + device test (handoff §7A matrix). Until then payer
  passkey is a claim, not a fact. Fallback if it fails: External
  WebAuthn signer signed through `signAuthEntryWithSigners`-style custom
  `AuthDigestSigner` (kit exports the interface) — also UNVERIFIED.
- **Ed25519 External spender** (`Ed25519Signer` + verifier contract):
  UNVERIFIED; no verifier address was in scope.
- **USDC SAC payment/refusal**: UNVERIFIED (see above).
- **`webauthnVerifierAddress`**: required by kit constructor; spike used a
  placeholder. Production must pass the real deployed verifier or the kit
  instance is only good for primitives.
- Indexer/relayer services: disabled/unused here; kit defaults point at
  hosted indexers — decide explicitly before shipping.

## Copy-into-repo map

- `scripts/kit-signing-spike.mjs` → `scripts/kit-signing-spike.mjs`
  (needs `keys.json`/`state.json` gitignored; delete both to re-run fresh)
- `src/lib/stellar/kit-adapter.ts` → same path (typechecks strict;
  `Buffer` comes from stellar-sdk/Next — confirm in app build)
- `tests/kit-adapter.test.ts` → `tests/unit/kit-adapter.test.ts`
  (fix import path to `@/lib/stellar/kit-adapter`)
- this file → `docs/KIT-SIGNING.md`
