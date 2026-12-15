//! Bypass suite for `recipient_guard` (handoff §7A / §9).
//!
//! Every case that must fail asserts the specific guard error code, so a
//! regression that rejects for the wrong reason still shows up. Auth is
//! mocked (`mock_all_auths`) except in the explicit admin-auth test:
//! these tests pin the policy logic; who may authorize which context is
//! pinned end-to-end in the smart-account tests via `__check_auth`.

use soroban_sdk::{
    auth::{Context, ContractContext, CreateContractHostFnContext},
    symbol_short,
    testutils::{Address as _, MuxedAddress as _},
    vec, Address, BytesN, ContractExecutable, Env, IntoVal, MuxedAddress, String, Symbol, Val, Vec,
};
use stellar_accounts::smart_account::{ContextRule, ContextRuleType, Signer};

use crate::{
    Recipient, RecipientGuardAccountParams, RecipientGuardContract, RecipientGuardContractClient,
    RecipientGuardError, MAX_RECIPIENTS,
};

/// Generated-client `try_` result shape for `()`-returning functions:
/// contract errors surface as `Err(Ok(Error))` with the error code.
type TryResult = Result<
    Result<(), soroban_sdk::ConversionError>,
    Result<soroban_sdk::Error, soroban_sdk::InvokeError>,
>;

fn assert_ok(result: TryResult) {
    assert_eq!(result, Ok(Ok(())));
}

fn assert_err(result: TryResult, expected: RecipientGuardError) {
    match result {
        Err(Ok(e)) => assert_eq!(e.get_code(), expected as u32, "wrong guard error code"),
        Err(Err(soroban_sdk::InvokeError::Contract(code))) => {
            assert_eq!(code, expected as u32, "wrong guard error code")
        }
        other => panic!("expected guard error {expected:?}, got {other:?}"),
    }
}

const RULE_ID: u32 = 1;

struct Fixture {
    e: Env,
    guard: Address,
    account: Address,
    token: Address,
    /// Plain (contract-address) approved seller.
    seller: Address,
    /// Account-address seller used for muxed cases, with its muxed ID.
    muxed_seller: Address,
    muxed_id: u64,
    spender: Signer,
    rule: ContextRule,
}

fn make_rule(e: &Env, token: &Address, signers: Vec<Signer>, guard: &Address) -> ContextRule {
    ContextRule {
        id: RULE_ID,
        context_type: ContextRuleType::CallContract(token.clone()),
        name: String::from_str(e, "spender"),
        signer_ids: Vec::from_array(e, [0]),
        signers,
        policies: Vec::from_array(e, [guard.clone()]),
        policy_ids: Vec::from_array(e, [0]),
        valid_until: Some(999_999),
    }
}

fn setup() -> Fixture {
    let e = Env::default();
    e.mock_all_auths();
    let guard = e.register(RecipientGuardContract, ());
    let account = Address::generate(&e);
    let token = Address::generate(&e);
    let seller = Address::generate(&e);
    let muxed = MuxedAddress::generate(&e);
    let muxed_seller = muxed.address();
    let muxed_id = muxed.id().expect("generated muxed address has an id");
    let spender = Signer::Delegated(Address::generate(&e));
    let rule = make_rule(&e, &token, Vec::from_array(&e, [spender.clone()]), &guard);

    let client = RecipientGuardContractClient::new(&e, &guard);
    client.install(
        &RecipientGuardAccountParams {
            recipients: Vec::from_array(
                &e,
                [
                    Recipient {
                        address: seller.clone(),
                        muxed_id: None,
                    },
                    Recipient {
                        address: muxed_seller.clone(),
                        muxed_id: Some(muxed_id),
                    },
                ],
            ),
        },
        &rule,
        &account,
    );

    Fixture {
        e,
        guard,
        account,
        token,
        seller,
        muxed_seller,
        muxed_id,
        spender,
        rule,
    }
}

impl Fixture {
    fn client(&self) -> RecipientGuardContractClient<'_> {
        RecipientGuardContractClient::new(&self.e, &self.guard)
    }

    fn signers(&self) -> Vec<Signer> {
        Vec::from_array(&self.e, [self.spender.clone()])
    }

    fn context(&self, contract: &Address, fn_name: Symbol, args: Vec<Val>) -> Context {
        Context::Contract(ContractContext {
            contract: contract.clone(),
            fn_name,
            args,
        })
    }

    fn transfer_context(&self, from: &Address, to: Val, amount: i128) -> Context {
        self.context(
            &self.token.clone(),
            symbol_short!("transfer"),
            vec![
                &self.e,
                from.clone().into_val(&self.e),
                to,
                amount.into_val(&self.e),
            ],
        )
    }

    fn enforce(&self, context: Context) -> TryResult {
        self.client()
            .try_enforce(&context, &self.signers(), &self.rule, &self.account)
    }
}

fn plain(e: &Env, address: &Address) -> Val {
    address.clone().into_val(e)
}

#[test]
fn approved_plain_transfer_passes() {
    let f = setup();
    let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &f.seller), 1_000);
    assert_ok(f.enforce(ctx));
}

#[test]
fn approved_muxed_transfer_with_exact_id_passes() {
    let f = setup();
    let to = MuxedAddress::new(f.muxed_seller.clone(), f.muxed_id);
    let ctx = f.transfer_context(&f.account.clone(), to.into_val(&f.e), 1_000);
    assert_ok(f.enforce(ctx));
}

#[test]
fn unapproved_recipient_fails() {
    let f = setup();
    let stranger = Address::generate(&f.e);
    let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &stranger), 1_000);
    assert_err(f.enforce(ctx), RecipientGuardError::RecipientNotAllowlisted);
}

#[test]
fn muxed_id_on_plain_entry_fails() {
    // Seller is allowlisted plain; paying a muxed variant of a *different*
    // (account) address must not match, and neither may a muxed payment
    // to the muxed seller under a wrong ID (next test). Here: muxed
    // payment to the muxed seller's address is fine only with exact ID,
    // so a plain payment to that same address must fail.
    let f = setup();
    let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &f.muxed_seller), 1_000);
    assert_err(f.enforce(ctx), RecipientGuardError::RecipientNotAllowlisted);
}

#[test]
fn wrong_muxed_id_fails() {
    let f = setup();
    let to = MuxedAddress::new(f.muxed_seller.clone(), f.muxed_id.wrapping_add(1));
    let ctx = f.transfer_context(&f.account.clone(), to.into_val(&f.e), 1_000);
    assert_err(f.enforce(ctx), RecipientGuardError::RecipientNotAllowlisted);
}

#[test]
fn approve_transfer_from_burn_and_other_functions_fail() {
    let f = setup();
    for fn_name in ["approve", "transfer_from", "burn", "mint", "clawback"] {
        let ctx = f.context(
            &f.token.clone(),
            Symbol::new(&f.e, fn_name),
            vec![
                &f.e,
                f.account.clone().into_val(&f.e),
                plain(&f.e, &f.seller),
                1_000i128.into_val(&f.e),
                999_999u32.into_val(&f.e),
            ],
        );
        assert_err(f.enforce(ctx), RecipientGuardError::NotAllowedFunction);
    }
}

#[test]
fn second_token_transfer_fails() {
    let f = setup();
    let other_token = Address::generate(&f.e);
    let ctx = f.context(
        &other_token,
        symbol_short!("transfer"),
        vec![
            &f.e,
            f.account.clone().into_val(&f.e),
            plain(&f.e, &f.seller),
            1_000i128.into_val(&f.e),
        ],
    );
    assert_err(f.enforce(ctx), RecipientGuardError::WrongToken);
}

#[test]
fn deployment_context_fails() {
    let f = setup();
    let ctx = Context::CreateContractHostFn(CreateContractHostFnContext {
        executable: ContractExecutable::Wasm(BytesN::from_array(&f.e, &[7u8; 32])),
        salt: BytesN::from_array(&f.e, &[9u8; 32]),
    });
    assert_err(f.enforce(ctx), RecipientGuardError::NotAllowedFunction);
}

#[test]
fn transfer_from_other_account_fails() {
    let f = setup();
    let other = Address::generate(&f.e);
    let ctx = f.transfer_context(&other, plain(&f.e, &f.seller), 1_000);
    assert_err(f.enforce(ctx), RecipientGuardError::WrongFrom);
}

#[test]
fn zero_and_negative_amounts_fail() {
    let f = setup();
    for amount in [0i128, -1, i128::MIN] {
        let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &f.seller), amount);
        assert_err(f.enforce(ctx), RecipientGuardError::InvalidAmount);
    }
}

#[test]
fn malformed_transfer_args_fail() {
    let f = setup();
    // Too few args.
    let ctx = f.context(
        &f.token.clone(),
        symbol_short!("transfer"),
        vec![
            &f.e,
            f.account.clone().into_val(&f.e),
            plain(&f.e, &f.seller),
        ],
    );
    assert_err(f.enforce(ctx), RecipientGuardError::MalformedTransfer);
    // Too many args.
    let ctx = f.context(
        &f.token.clone(),
        symbol_short!("transfer"),
        vec![
            &f.e,
            f.account.clone().into_val(&f.e),
            plain(&f.e, &f.seller),
            1_000i128.into_val(&f.e),
            1u32.into_val(&f.e),
        ],
    );
    assert_err(f.enforce(ctx), RecipientGuardError::MalformedTransfer);
    // Amount of the wrong type.
    let ctx = f.context(
        &f.token.clone(),
        symbol_short!("transfer"),
        vec![
            &f.e,
            f.account.clone().into_val(&f.e),
            plain(&f.e, &f.seller),
            Symbol::new(&f.e, "lots").into_val(&f.e),
        ],
    );
    assert_err(f.enforce(ctx), RecipientGuardError::MalformedTransfer);
    // Destination of the wrong type.
    let ctx = f.context(
        &f.token.clone(),
        symbol_short!("transfer"),
        vec![
            &f.e,
            f.account.clone().into_val(&f.e),
            42u32.into_val(&f.e),
            1_000i128.into_val(&f.e),
        ],
    );
    assert_err(f.enforce(ctx), RecipientGuardError::MalformedTransfer);
}

#[test]
fn no_signers_fails() {
    let f = setup();
    let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &f.seller), 1_000);
    let result = f
        .client()
        .try_enforce(&ctx, &Vec::new(&f.e), &f.rule, &f.account);
    assert_err(result, RecipientGuardError::SignersNotSatisfied);
}

#[test]
fn partial_signer_set_fails() {
    // Rule with two signers; only one authenticated. OpenZeppelin defers
    // signer validation to policies, so the guard must reject this
    // itself — otherwise adding a signer silently makes the rule 1-of-n.
    let f = setup();
    let second = Signer::Delegated(Address::generate(&f.e));
    let two_signer_rule = make_rule(
        &f.e,
        &f.token,
        Vec::from_array(&f.e, [f.spender.clone(), second.clone()]),
        &f.guard,
    );
    let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &f.seller), 1_000);
    let result = f
        .client()
        .try_enforce(&ctx, &f.signers(), &two_signer_rule, &f.account);
    assert_err(result, RecipientGuardError::SignersNotSatisfied);

    // Duplicated signer must not fake a full set either.
    let dup = Vec::from_array(&f.e, [f.spender.clone(), f.spender.clone()]);
    let result = f
        .client()
        .try_enforce(&ctx, &dup, &two_signer_rule, &f.account);
    assert_err(result, RecipientGuardError::SignersNotSatisfied);

    // Both signers present passes.
    let both = Vec::from_array(&f.e, [f.spender.clone(), second]);
    assert_ok(
        f.client()
            .try_enforce(&ctx, &both, &two_signer_rule, &f.account),
    );
}

#[test]
fn signer_not_in_rule_fails() {
    let f = setup();
    let outsider = Signer::Delegated(Address::generate(&f.e));
    let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &f.seller), 1_000);
    let result = f.client().try_enforce(
        &ctx,
        &Vec::from_array(&f.e, [outsider]),
        &f.rule,
        &f.account,
    );
    assert_err(result, RecipientGuardError::SignersNotSatisfied);
}

#[test]
fn install_on_default_rule_fails() {
    let e = Env::default();
    e.mock_all_auths();
    let guard = e.register(RecipientGuardContract, ());
    let account = Address::generate(&e);
    let mut rule = make_rule(&e, &Address::generate(&e), Vec::new(&e), &guard);
    rule.context_type = ContextRuleType::Default;
    let client = RecipientGuardContractClient::new(&e, &guard);
    let result = client.try_install(
        &RecipientGuardAccountParams {
            recipients: Vec::new(&e),
        },
        &rule,
        &account,
    );
    assert_err(result, RecipientGuardError::OnlyCallContractAllowed);
}

#[test]
fn install_twice_fails() {
    let f = setup();
    let result = f.client().try_install(
        &RecipientGuardAccountParams {
            recipients: Vec::new(&f.e),
        },
        &f.rule,
        &f.account,
    );
    assert_err(result, RecipientGuardError::AlreadyInstalled);
}

#[test]
fn install_with_duplicates_or_too_many_fails() {
    let e = Env::default();
    e.mock_all_auths();
    let guard = e.register(RecipientGuardContract, ());
    let account = Address::generate(&e);
    let token = Address::generate(&e);
    let seller = Address::generate(&e);
    let rule = make_rule(&e, &token, Vec::new(&e), &guard);
    let client = RecipientGuardContractClient::new(&e, &guard);

    let dup = Recipient {
        address: seller.clone(),
        muxed_id: None,
    };
    let result = client.try_install(
        &RecipientGuardAccountParams {
            recipients: Vec::from_array(&e, [dup.clone(), dup]),
        },
        &rule,
        &account,
    );
    assert_err(result, RecipientGuardError::DuplicateRecipient);

    let mut many = Vec::new(&e);
    for _ in 0..=MAX_RECIPIENTS {
        many.push_back(Recipient {
            address: Address::generate(&e),
            muxed_id: None,
        });
    }
    let result = client.try_install(
        &RecipientGuardAccountParams { recipients: many },
        &rule,
        &account,
    );
    assert_err(result, RecipientGuardError::TooManyRecipients);
}

#[test]
fn add_and_remove_recipient_round_trip() {
    let f = setup();
    let new_seller = Address::generate(&f.e);
    let entry = Recipient {
        address: new_seller.clone(),
        muxed_id: None,
    };

    // Not payable before the payer adds them.
    let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &new_seller), 500);
    assert_err(
        f.enforce(ctx.clone()),
        RecipientGuardError::RecipientNotAllowlisted,
    );

    f.client().add_recipient(&f.account, &RULE_ID, &entry);
    assert!(f.client().is_allowlisted(&f.account, &RULE_ID, &entry));
    assert_ok(f.enforce(ctx.clone()));

    // Idempotent re-add (client retry after a landed transaction).
    f.client().add_recipient(&f.account, &RULE_ID, &entry);
    assert_eq!(f.client().get_recipients(&f.account, &RULE_ID).len(), 3);

    f.client().remove_recipient(&f.account, &RULE_ID, &entry);
    assert!(!f.client().is_allowlisted(&f.account, &RULE_ID, &entry));
    assert_err(f.enforce(ctx), RecipientGuardError::RecipientNotAllowlisted);

    // Idempotent re-remove.
    f.client().remove_recipient(&f.account, &RULE_ID, &entry);
}

#[test]
fn admin_without_installation_fails_no_preseeding() {
    let e = Env::default();
    e.mock_all_auths();
    let guard = e.register(RecipientGuardContract, ());
    let account = Address::generate(&e);
    let entry = Recipient {
        address: Address::generate(&e),
        muxed_id: None,
    };
    let client = RecipientGuardContractClient::new(&e, &guard);
    assert_err(
        client.try_add_recipient(&account, &RULE_ID, &entry),
        RecipientGuardError::NotInstalled,
    );
    assert_err(
        client.try_remove_recipient(&account, &RULE_ID, &entry),
        RecipientGuardError::NotInstalled,
    );
    assert!(!client.is_allowlisted(&account, &RULE_ID, &entry));
}

#[test]
fn allowlists_are_isolated_per_account_and_rule() {
    let f = setup();
    // Same guard contract, different smart account, same rule id.
    let other_account = Address::generate(&f.e);
    let other_rule = f.rule.clone();
    f.client().install(
        &RecipientGuardAccountParams {
            recipients: Vec::new(&f.e),
        },
        &other_rule,
        &other_account,
    );
    // The first account's seller is not payable from the second account.
    let ctx = f.transfer_context(&other_account, plain(&f.e, &f.seller), 1_000);
    let result = f
        .client()
        .try_enforce(&ctx, &f.signers(), &other_rule, &other_account);
    assert_err(result, RecipientGuardError::RecipientNotAllowlisted);

    // Same account, different rule id: not installed there.
    let mut rule2 = f.rule.clone();
    rule2.id = 2;
    let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &f.seller), 1_000);
    let result = f
        .client()
        .try_enforce(&ctx, &f.signers(), &rule2, &f.account);
    assert_err(result, RecipientGuardError::NotInstalled);
}

#[test]
fn uninstall_removes_allowlist_and_enforce_then_fails() {
    let f = setup();
    f.client().uninstall(&f.rule, &f.account);
    let ctx = f.transfer_context(&f.account.clone(), plain(&f.e, &f.seller), 1_000);
    assert_err(f.enforce(ctx), RecipientGuardError::NotInstalled);
    // Second uninstall panics (framework calls via try_uninstall, so rule
    // removal still proceeds; the panic itself is the specified signal).
    assert_err(
        f.client().try_uninstall(&f.rule, &f.account),
        RecipientGuardError::NotInstalled,
    );
}

#[test]
fn admin_requires_smart_account_auth() {
    // No mock_all_auths: add_recipient must demand the smart account's
    // authorization. (Which rule may grant it — owner only — is pinned
    // in the smart-account __check_auth tests.)
    let e = Env::default();
    let guard = e.register(RecipientGuardContract, ());
    let account = Address::generate(&e);
    let entry = Recipient {
        address: Address::generate(&e),
        muxed_id: None,
    };
    let client = RecipientGuardContractClient::new(&e, &guard);
    assert!(client
        .try_add_recipient(&account, &RULE_ID, &entry)
        .is_err());
}
