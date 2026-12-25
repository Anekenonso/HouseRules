#![no_std]
// Vendored from OpenZeppelin stellar-contracts v0.8.0
// examples/multisig-smart-account/webauthn-verifier (MIT, (c) 2024
// OpenZeppelin). Stock code only: do not add HouseRules logic here.
// Any change must be a re-vendor from a pinned upstream tag, recorded
// in docs/VERIFIERS.md, because deployed verifier WASM hashes are a
// trust anchor for every Signer::External that names this contract.
pub mod contract;

#[cfg(test)]
mod test;
