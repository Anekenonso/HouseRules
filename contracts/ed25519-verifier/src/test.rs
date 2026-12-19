//! HouseRules tests for the vendored stock verifier. These pin the
//! interface the smart account depends on; they do not re-audit the
//! upstream cryptography.
use soroban_sdk::{Bytes, BytesN, Env, Vec};
use stellar_accounts::verifiers::Verifier;

use crate::contract::Ed25519VerifierContract;

// RFC 8032 test vector 1: empty message.
const PK: [u8; 32] = [
    0xd7, 0x5a, 0x98, 0x01, 0x82, 0xb1, 0x0a, 0xb7, 0xd5, 0x4b, 0xfe, 0xd3, 0xc9, 0x64, 0x07, 0x3a,
    0x0e, 0xe1, 0x72, 0xf3, 0xda, 0xa6, 0x23, 0x25, 0xaf, 0x02, 0x1a, 0x68, 0xf7, 0x07, 0x51, 0x1a,
];
const SIG_EMPTY_MSG: [u8; 64] = [
    0xe5, 0x56, 0x43, 0x00, 0xc3, 0x60, 0xac, 0x72, 0x90, 0x86, 0xe2, 0xcc, 0x80, 0x6e, 0x82, 0x8a,
    0x84, 0x87, 0x7f, 0x1e, 0xb8, 0xe5, 0xd9, 0x74, 0xd8, 0x73, 0xe0, 0x65, 0x22, 0x49, 0x01, 0x55,
    0x5f, 0xb8, 0x82, 0x15, 0x90, 0xa3, 0x3b, 0xac, 0xc6, 0x1e, 0x39, 0x70, 0x1c, 0xf9, 0xb4, 0x6b,
    0xd2, 0x5b, 0xf5, 0xf0, 0x59, 0x5b, 0xbe, 0x24, 0x65, 0x51, 0x41, 0x43, 0x8e, 0x7a, 0x10, 0x0b,
];

#[test]
fn verifies_rfc8032_vector() {
    let e = Env::default();
    let ok = Ed25519VerifierContract::verify(
        &e,
        Bytes::new(&e),
        BytesN::from_array(&e, &PK),
        BytesN::from_array(&e, &SIG_EMPTY_MSG),
    );
    assert!(ok);
}

#[test]
#[should_panic]
fn rejects_signature_over_different_payload() {
    // Stock verify panics on an invalid signature (host
    // ed25519_verify); it never returns false. Callers must treat a
    // panic as refusal, which __check_auth does.
    let e = Env::default();
    let _ = Ed25519VerifierContract::verify(
        &e,
        Bytes::from_slice(&e, b"not the signed payload"),
        BytesN::from_array(&e, &PK),
        BytesN::from_array(&e, &SIG_EMPTY_MSG),
    );
}

#[test]
fn canonicalize_is_identity_and_batch_preserves_order() {
    let e = Env::default();
    let key = BytesN::from_array(&e, &PK);
    assert_eq!(
        Ed25519VerifierContract::canonicalize_key(&e, key.clone()),
        Bytes::from_slice(&e, &PK)
    );
    let other = BytesN::from_array(&e, &[7u8; 32]);
    let batch = Ed25519VerifierContract::batch_canonicalize_key(
        &e,
        Vec::from_array(&e, [key, other]),
    );
    assert_eq!(batch.len(), 2);
    assert_eq!(batch.get_unchecked(0), Bytes::from_slice(&e, &PK));
    assert_eq!(batch.get_unchecked(1), Bytes::from_slice(&e, &[7u8; 32]));
}
