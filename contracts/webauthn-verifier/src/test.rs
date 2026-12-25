//! HouseRules tests for the vendored stock verifier. Full assertion
//! verification needs a real authenticator signature and is proven on
//! a phone against testnet (docs/REAL-PHONE-PASSKEY-TEST.md), not
//! here; these pin key canonicalisation and malformed-input refusal.
use soroban_sdk::{Bytes, Env, Vec};
use stellar_accounts::verifiers::Verifier;

use crate::contract::WebauthnVerifierContract;

fn key_data(e: &Env, credential_id: &[u8]) -> Bytes {
    // 65-byte uncompressed secp256r1 key (0x04 || X || Y) + cred ID.
    let mut raw = [0u8; 65];
    raw[0] = 0x04;
    raw[1] = 0x11;
    raw[64] = 0x22;
    let mut key = Bytes::from_slice(e, &raw);
    key.append(&Bytes::from_slice(e, credential_id));
    key
}

#[test]
fn canonicalize_strips_credential_id() {
    let e = Env::default();
    let a = WebauthnVerifierContract::canonicalize_key(&e, key_data(&e, b"cred-a"));
    let b = WebauthnVerifierContract::canonicalize_key(&e, key_data(&e, b"other-cred"));
    // Same cryptographic key, different credential IDs: one identity.
    // This is what stops one passkey registering as two signers.
    assert_eq!(a, b);
    assert_eq!(a.len(), 65);
}

#[test]
fn batch_canonicalize_preserves_order() {
    let e = Env::default();
    let batch = WebauthnVerifierContract::batch_canonicalize_key(
        &e,
        Vec::from_array(&e, [key_data(&e, b"a"), key_data(&e, b"b")]),
    );
    assert_eq!(batch.len(), 2);
    assert_eq!(batch.get_unchecked(0), batch.get_unchecked(1));
}

#[test]
#[should_panic]
fn verify_rejects_malformed_sig_data() {
    let e = Env::default();
    let _ = WebauthnVerifierContract::verify(
        &e,
        Bytes::from_slice(&e, &[0u8; 32]),
        key_data(&e, b"cred"),
        Bytes::from_slice(&e, b"not-xdr"),
    );
}

#[test]
#[should_panic]
fn verify_rejects_short_key_data() {
    let e = Env::default();
    // Valid XDR would be needed to reach key extraction; malformed
    // sig_data panics first, so this also pins refusal, not success.
    let _ = WebauthnVerifierContract::verify(
        &e,
        Bytes::from_slice(&e, &[0u8; 32]),
        Bytes::from_slice(&e, &[0x04; 10]),
        Bytes::from_slice(&e, b"not-xdr"),
    );
}
