# Verifier contracts — provenance, trust path, limits

The two verifier contracts every `Signer::External` depends on are now
vendored in this workspace, stock and unmodified in logic:

| Path | Package | Upstream source (v0.8.0) |
|---|---|---|
| `contracts/ed25519-verifier/` | `ed25519-verifier` | `examples/multisig-smart-account/ed25519-verifier/` |
| `contracts/webauthn-verifier/` | `webauthn-verifier` | `examples/multisig-smart-account/webauthn-verifier/` |

- Upstream: OpenZeppelin `stellar-contracts`, tag `v0.8.0`
  (commit `ddc327eb92d63709436da3a8455f641c2d5476c5`), MIT,
  Copyright (c) 2024 OpenZeppelin. The vendored `contract.rs` bodies
  are verbatim; only a provenance paragraph was added to each module
  header, package names/versions follow this workspace, and
  HouseRules tests were added. No HouseRules logic may be added to
  either crate: a change is a re-vendor from a pinned upstream tag,
  reviewed as a diff against that tag, recorded here.
- Pins (exact, workspace root): `stellar-accounts = "=0.8.0"`,
  `soroban-sdk = "=28.0.0"`. Build with Stellar CLI **30.0.1**
  exactly; record `stellar --version` and `rustc --version` in the
  deploy manifest (`scripts/deploy-contracts.sh` does this).
- Why vendor instead of trusting a shared ecosystem deployment: a
  `Signer::External(verifier, key_data)` trusts whatever code lives
  at `verifier`. With a third-party shared deployment HouseRules
  would have to prove, per network, that the contract ID's code entry
  hash equals a WASM built from the pinned stock source — and keep
  proving it, since the ID alone proves nothing about the code.
  Vendoring + deploying our own instances makes the trust path
  short and auditable: pinned source in this repo → reproducible
  build → WASM SHA-256 in the manifest → on-chain code hash read
  back and compared before any account names the verifier
  (`scripts/deploy-contracts.sh verify` / `docs/CONTRACTS-MAINNET.md`
  §3). The cost is one deploy + TTL rent per verifier per network;
  verifiers are stateless and shared by all households, so that cost
  is paid once, not per user.
- Verifiers hold **no state and no admin**: there is no owner, no
  upgrade entry point, and nothing to pause. If a verifier bug were
  ever found, the remedy is deploying a fixed verifier and rotating
  signers (`add_signer`/`remove_signer` under the owner rule) — plan
  signer rotation before balances grow, do not improvise it after.

## What each verifier checks — and does not

**Ed25519** (`KeyData = BytesN<32>`, `SigData = BytesN<64>`): host
`ed25519_verify` over the signature payload (the v0.8.0 auth digest).
Invalid signature **panics**; it never returns `false`. Canonical
key = the 32 key bytes.

**WebAuthn** (`KeyData = 65-byte uncompressed secp256r1 key ||
credential ID`, `SigData = XDR(WebAuthnSigData)`): checks
`clientDataJSON.type == "webauthn.get"`, challenge == base64url of
the first 32 payload bytes, authenticator-data length/flags
(user-present and user-verified bits), and the P-256 signature over
`authenticatorData || sha256(clientDataJSON)`. Canonical key = the
65-byte public key, credential ID stripped, so one passkey cannot
register as two distinct signers.

Deliberately **not** checked on-chain by the stock WebAuthn verifier
(upstream documents each omission): origin, RP ID hash, signature
counter, extension outputs, attestation. Consequences HouseRules
must own off-chain, before mainnet money:

1. **RP ID / origin binding is enrolment-time, client-side.** A
   passkey only signs for its RP ID because the platform enforces
   it; the contract cannot tell which RP produced an assertion. The
   frozen production origin (`docs/DOMAIN-FREEZE.md`) is therefore a
   security parameter, not branding: enrol only on the frozen
   origin, never a preview URL, and treat any origin change as a
   re-enrolment event for every passkey signer.
2. **Challenge freshness** comes from the auth payload itself
   (host nonce + signature expiration ledger in the auth entry).
   Clients must set short auth-entry validity; a captured assertion
   is replayable only inside that window and only for the exact
   invocation it authorized.
3. **User verification is required** (UV bit) — a passkey ceremony
   that skips biometric/PIN will be refused on-chain. Enrolment UX
   must not promise a no-PIN path the verifier will reject.
4. Credential-ID suffix in `key_data` is client bookkeeping, not
   identity; two enrolments of the same passkey with different
   credential IDs are the same signer on-chain.

## Deploy + trust checklist (per network)

1. Build all five packages with the pinned toolchain; record WASM
   SHA-256 + sizes (`deploy-contracts.sh build`).
2. Upload WASMs, deploy the four shared contracts (both verifiers,
   `recipient-guard`, `spending-limit-policy`); smart-account WASM
   is uploaded once and instantiated per household by the app.
3. Read back each deployed contract's code hash
   (`stellar contract info hash --id <id>`) and compare with the
   manifest. Mismatch = stop; do not enrol signers against it.
4. Extend instance + code TTLs to the network maximum and register
   every ID/hash in the TTL keeper manifest
   (`docs/CONTRACTS-MAINNET.md` §4).
5. Only then configure the app with the verifier/policy IDs.
   Configuration is the trust decision: review it like a key
   ceremony, with the manifest hashes in front of the approver.

Status: vendored + unit tests written. Build/test/deploy of the
vendored crates is **UNVERIFIED** in the environment that authored
this change (no Rust/Stellar toolchain); exact commands are in
`docs/CONTRACTS-MAINNET.md` §2 and CI
(`docs/contracts-ci.workflow.yml`, to be moved to `.github/workflows/contracts.yml`) runs them on every PR.
