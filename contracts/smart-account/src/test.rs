//! Composition, lockout-guard, and `__check_auth` bypass tests for the
//! HouseRules ruled account (handoff §7A / §9).
//!
//! Signers are `Signer::Delegated` (classic-account) signers and auth
//! is mocked, so these tests pin rule/policy composition and context
//! matching — not passkey/WebAuthn verification, which needs the
//! verifier contracts and a live client (spike gate, UNVERIFIED here).
//! Delegated-signer authentication itself is mocked; what is *not*
//! mocked is `do_check_auth`'s rule selection, signer matching, expiry,
//! and policy enforcement.

use recipient_guard::{Recipient, RecipientGuardContract, RecipientGuardContractClient};
use soroban_sdk::{
    auth::{Context, ContractContext},
    symbol_short,
    testutils::{Address as _, Ledger as _},
    vec, Address, Bytes, BytesN, Env, IntoVal, InvokeError, Map, String, Symbol, Val, Vec,
};
use spending_limit_policy::{SpendingLimitPolicyContract, SpendingLimitPolicyContractClient};
use stellar_accounts::smart_account::{AuthPayload, ContextRuleType, Signer, SmartAccountError};

use crate::{
    HouseRulesAccount, HouseRulesAccountClient, HouseRulesError, Recipient as AccountRecipient,
};

const CAP: i128 = 10_000;
const PERIOD: u32 = 17_280;
const VALID_FOR: u32 = 120_960;
const START_LEDGER: u32 = 1_000;

struct Fixture {
    e: Env,
    account: Address,
    token: Address,
    seller: Address,
    owner: Signer,
    spender: Signer,
    guard: Address,
    spending_policy: Address,
}

fn setup() -> Fixture {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_sequence_number(START_LEDGER);
    let guard = e.register(RecipientGuardContract, ());
    let spending_policy = e.register(SpendingLimitPolicyContract, ());
    let token = Address::generate(&e);
    let seller = Address::generate(&e);
    let owner = Signer::Delegated(Address::generate(&e));
    let spender = Signer::Delegated(Address::generate(&e));
    let account = e.register(
        HouseRulesAccount,
        (
            owner.clone(),
            spender.clone(),
            token.clone(),
            spending_policy.clone(),
            guard.clone(),
            CAP,
            PERIOD,
            VALID_FOR,
            Vec::from_array(
                &e,
                [Recipient {
                    address: seller.clone(),
                    muxed_id: None,
                }],
            ),
        ),
    );
    Fixture {
        e,
        account,
        token,
        seller,
        owner,
        spender,
        guard,
        spending_policy,
    }
}

impl Fixture {
    fn client(&self) -> HouseRulesAccountClient<'_> {
        HouseRulesAccountClient::new(&self.e, &self.account)
    }
    fn guard_client(&self) -> RecipientGuardContractClient<'_> {
        RecipientGuardContractClient::new(&self.e, &self.guard)
    }
    fn spending_client(&self) -> SpendingLimitPolicyContractClient<'_> {
        SpendingLimitPolicyContractClient::new(&self.e, &self.spending_policy)
    }
    fn owner_rule(&self) -> u32 {
        self.client().get_config().owner_rule_id
    }
    fn spender_rule(&self) -> u32 {
        self.client().get_config().spender_rule_id
    }

    fn context(&self, contract: &Address, fn_name: Symbol, args: Vec<Val>) -> Context {
        Context::Contract(ContractContext {
            contract: contract.clone(),
            fn_name,
            args,
        })
    }

    fn transfer(&self, to: &Address, amount: i128) -> Context {
        self.context(
            &self.token.clone(),
            symbol_short!("transfer"),
            vec![
                &self.e,
                self.account.clone().into_val(&self.e),
                to.clone().into_val(&self.e),
                amount.into_val(&self.e),
            ],
        )
    }

    /// Runs `__check_auth` with the given signers present in the payload
    /// and one selected rule per context.
    fn check_auth(
        &self,
        signers: &[Signer],
        rule_ids: &[u32],
        contexts: Vec<Context>,
    ) -> Result<(), Result<SmartAccountError, InvokeError>> {
        let mut signer_map: Map<Signer, Bytes> = Map::new(&self.e);
        for signer in signers {
            signer_map.set(signer.clone(), Bytes::new(&self.e));
        }
        let payload = AuthPayload {
            signers: signer_map,
            context_rule_ids: Vec::from_slice(&self.e, rule_ids),
        };
        self.e.try_invoke_contract_check_auth::<SmartAccountError>(
            &self.account,
            &BytesN::from_array(&self.e, &[1u8; 32]),
            payload.into_val(&self.e),
            &contexts,
        )
    }

    fn spender_pays(
        &self,
        to: &Address,
        amount: i128,
    ) -> Result<(), Result<SmartAccountError, InvokeError>> {
        self.check_auth(
            core::slice::from_ref(&self.spender),
            &[self.spender_rule()],
            Vec::from_array(&self.e, [self.transfer(to, amount)]),
        )
    }
}

fn assert_contract_error(
    result: Result<(), Result<SmartAccountError, InvokeError>>,
    codes: &[u32],
) {
    match result {
        Err(Err(InvokeError::Contract(code))) => {
            assert!(codes.contains(&code), "error code {code} not in {codes:?}")
        }
        other => panic!("expected contract error in {codes:?}, got {other:?}"),
    }
}

fn try_error_code<T>(
    r: Result<Result<T, soroban_sdk::ConversionError>, Result<soroban_sdk::Error, InvokeError>>,
) -> u32 {
    match r {
        Err(Ok(e)) => e.get_code(),
        Err(Err(InvokeError::Contract(c))) => c,
        _ => panic!("expected contract error"),
    }
}

#[test]
fn composition_is_exactly_owner_default_plus_bounded_spender() {
    let f = setup();
    let client = f.client();
    assert_eq!(client.get_context_rules_count(), 2);

    let cfg = client.get_config();
    assert_eq!(cfg.owner, f.owner);
    assert_eq!(cfg.spender, f.spender);
    assert_eq!(cfg.token, f.token);

    let owner_rule = client.get_context_rule(&cfg.owner_rule_id);
    assert_eq!(owner_rule.context_type, ContextRuleType::Default);
    assert_eq!(owner_rule.signers, Vec::from_array(&f.e, [f.owner.clone()]));
    assert!(owner_rule.policies.is_empty());
    assert_eq!(owner_rule.valid_until, None);

    let spender_rule = client.get_context_rule(&cfg.spender_rule_id);
    assert_eq!(
        spender_rule.context_type,
        ContextRuleType::CallContract(f.token.clone())
    );
    assert_eq!(
        spender_rule.signers,
        Vec::from_array(&f.e, [f.spender.clone()])
    );
    assert_eq!(spender_rule.policies.len(), 2);
    assert!(spender_rule.policies.contains(&f.guard));
    assert!(spender_rule.policies.contains(&f.spending_policy));
    assert_eq!(spender_rule.valid_until, Some(START_LEDGER + VALID_FOR));
}

#[test]
fn approved_payment_authorizes_and_records_spend() {
    let f = setup();
    assert_eq!(f.spender_pays(&f.seller.clone(), 4_000), Ok(()));
    let data = f
        .spending_client()
        .get_spending_limit_data(&f.spender_rule(), &f.account);
    assert_eq!(data.cached_total_spent, 4_000);
    assert_eq!(data.spending_limit, CAP);
}

#[test]
fn unapproved_payment_fails() {
    let f = setup();
    let stranger = Address::generate(&f.e);
    // 4108 = recipient_guard RecipientNotAllowlisted.
    assert_contract_error(f.spender_pays(&stranger, 100), &[4108]);
}

#[test]
fn over_cap_fails_cumulatively() {
    let f = setup();
    // 3221 = stock SpendingLimitExceeded.
    assert_contract_error(f.spender_pays(&f.seller.clone(), CAP + 1), &[3221]);
    assert_eq!(f.spender_pays(&f.seller.clone(), 6_000), Ok(()));
    assert_contract_error(f.spender_pays(&f.seller.clone(), 5_000), &[3221]);
    assert_eq!(f.spender_pays(&f.seller.clone(), 4_000), Ok(()));
    assert_contract_error(f.spender_pays(&f.seller.clone(), 1), &[3221]);
}

#[test]
fn approve_and_transfer_from_fail_under_spender_rule() {
    let f = setup();
    for fn_name in ["approve", "transfer_from", "burn"] {
        let ctx = f.context(
            &f.token.clone(),
            Symbol::new(&f.e, fn_name),
            vec![
                &f.e,
                f.account.clone().into_val(&f.e),
                f.seller.clone().into_val(&f.e),
                100i128.into_val(&f.e),
            ],
        );
        // Guard NotAllowedFunction (4104) or stock spending-limit
        // NotAllowed (3223), depending on policy execution order.
        assert_contract_error(
            f.check_auth(
                core::slice::from_ref(&f.spender),
                &[f.spender_rule()],
                Vec::from_array(&f.e, [ctx]),
            ),
            &[4104, 3223],
        );
    }
}

#[test]
fn spender_cannot_select_owner_rule() {
    let f = setup();
    let result = f.check_auth(
        core::slice::from_ref(&f.spender),
        &[f.owner_rule()],
        Vec::from_array(&f.e, [f.transfer(&f.seller, 100)]),
    );
    assert!(
        result.is_err(),
        "spender selecting owner rule must fail: {result:?}"
    );
}

#[test]
fn no_signers_and_outsider_signer_fail() {
    let f = setup();
    let ctx = || Vec::from_array(&f.e, [f.transfer(&f.seller, 100)]);
    assert!(f.check_auth(&[], &[f.spender_rule()], ctx()).is_err());
    let outsider = Signer::Delegated(Address::generate(&f.e));
    assert!(f
        .check_auth(&[outsider], &[f.spender_rule()], ctx())
        .is_err());
}

#[test]
fn second_token_context_fails_under_spender_rule() {
    let f = setup();
    let other_token = Address::generate(&f.e);
    let ctx = f.context(
        &other_token,
        symbol_short!("transfer"),
        vec![
            &f.e,
            f.account.clone().into_val(&f.e),
            f.seller.clone().into_val(&f.e),
            100i128.into_val(&f.e),
        ],
    );
    let result = f.check_auth(
        core::slice::from_ref(&f.spender),
        &[f.spender_rule()],
        Vec::from_array(&f.e, [ctx]),
    );
    assert_eq!(result, Err(Ok(SmartAccountError::UnvalidatedContext)));
}

#[test]
fn seller_admin_and_management_are_owner_only() {
    // The authorization contexts behind guard add_recipient and account
    // management: spender signature can never authorize them, under
    // either rule; owner signature under the owner rule can.
    let f = setup();
    let new_seller = Address::generate(&f.e);
    let admin_ctx = f.context(
        &f.guard.clone(),
        Symbol::new(&f.e, "add_recipient"),
        vec![
            &f.e,
            f.account.clone().into_val(&f.e),
            f.spender_rule().into_val(&f.e),
            Recipient {
                address: new_seller,
                muxed_id: None,
            }
            .into_val(&f.e),
        ],
    );
    let mgmt_ctx = f.context(
        &f.account.clone(),
        Symbol::new(&f.e, "remove_context_rule"),
        vec![&f.e, f.spender_rule().into_val(&f.e)],
    );
    for ctx in [admin_ctx, mgmt_ctx] {
        for rule in [f.spender_rule(), f.owner_rule()] {
            let result = f.check_auth(
                core::slice::from_ref(&f.spender),
                &[rule],
                Vec::from_array(&f.e, [ctx.clone()]),
            );
            assert!(
                result.is_err(),
                "spender must not authorize admin/management"
            );
        }
        assert_eq!(
            f.check_auth(
                core::slice::from_ref(&f.owner),
                &[f.owner_rule()],
                Vec::from_array(&f.e, [ctx])
            ),
            Ok(())
        );
    }
}

#[test]
fn owner_can_pay_anyone_and_sweep() {
    // Owner rule is unrestricted by design (funding, sweep, recovery).
    let f = setup();
    let stranger = Address::generate(&f.e);
    assert_eq!(
        f.check_auth(
            core::slice::from_ref(&f.owner),
            &[f.owner_rule()],
            Vec::from_array(&f.e, [f.transfer(&stranger, CAP * 10)]),
        ),
        Ok(())
    );
}

#[test]
fn expired_spender_rule_fails_owner_still_works() {
    let f = setup();
    f.e.ledger()
        .set_sequence_number(START_LEDGER + VALID_FOR + 1);
    assert_eq!(
        f.spender_pays(&f.seller.clone(), 100),
        Err(Ok(SmartAccountError::UnvalidatedContext))
    );
    assert_eq!(
        f.check_auth(
            core::slice::from_ref(&f.owner),
            &[f.owner_rule()],
            Vec::from_array(&f.e, [f.transfer(&f.seller, 100)]),
        ),
        Ok(())
    );
}

#[test]
fn multi_context_bundling_cannot_smuggle() {
    let f = setup();
    let stranger = Address::generate(&f.e);
    // Approved + unapproved in one authorization: whole thing fails.
    let result = f.check_auth(
        core::slice::from_ref(&f.spender),
        &[f.spender_rule(), f.spender_rule()],
        Vec::from_array(
            &f.e,
            [f.transfer(&f.seller, 100), f.transfer(&stranger, 100)],
        ),
    );
    assert!(result.is_err());
    // Two approved transfers that sum over the cap: second enforcement
    // sees the first one's recorded spend.
    let result = f.check_auth(
        core::slice::from_ref(&f.spender),
        &[f.spender_rule(), f.spender_rule()],
        Vec::from_array(
            &f.e,
            [f.transfer(&f.seller, 6_000), f.transfer(&f.seller, 6_000)],
        ),
    );
    assert_contract_error(result, &[3221]);
}

#[test]
fn seller_add_preserves_cap_history() {
    let f = setup();
    assert_eq!(f.spender_pays(&f.seller.clone(), 6_000), Ok(()));
    let new_seller = Address::generate(&f.e);
    f.guard_client().add_recipient(
        &f.account,
        &f.spender_rule(),
        &Recipient {
            address: new_seller.clone(),
            muxed_id: None,
        },
    );
    // Cap history untouched by the seller add...
    let data = f
        .spending_client()
        .get_spending_limit_data(&f.spender_rule(), &f.account);
    assert_eq!(data.cached_total_spent, 6_000);
    // ...new seller payable immediately, up to the remaining cap only.
    assert_eq!(f.spender_pays(&new_seller, 4_000), Ok(()));
    assert_contract_error(f.spender_pays(&new_seller, 1), &[3221]);
}

#[test]
fn pause_and_reinstate_preserve_cap_and_allowlist() {
    let f = setup();
    assert_eq!(f.spender_pays(&f.seller.clone(), 6_000), Ok(()));
    let rule = f.client().get_context_rule(&f.spender_rule());
    let spender_signer_id = rule.signer_ids.get_unchecked(0);

    // Pause: remove the spender signer; rule + policies stay installed.
    f.client()
        .remove_signer(&f.spender_rule(), &spender_signer_id);
    assert!(f.spender_pays(&f.seller.clone(), 100).is_err());
    let data = f
        .spending_client()
        .get_spending_limit_data(&f.spender_rule(), &f.account);
    assert_eq!(data.cached_total_spent, 6_000);
    assert!(f.guard_client().is_allowlisted(
        &f.account,
        &f.spender_rule(),
        &Recipient {
            address: f.seller.clone(),
            muxed_id: None
        },
    ));

    // Reinstate the same signer; pre-pause spend still counts.
    f.client().add_signer(&f.spender_rule(), &f.spender);
    assert_eq!(f.spender_pays(&f.seller.clone(), 4_000), Ok(()));
    assert_contract_error(f.spender_pays(&f.seller.clone(), 1), &[3221]);
}

#[test]
fn revoke_removes_rule_and_policy_state() {
    let f = setup();
    assert_eq!(f.spender_pays(&f.seller.clone(), 100), Ok(()));
    let spender_rule = f.spender_rule();
    f.client().remove_context_rule(&spender_rule);
    assert_eq!(f.client().get_context_rules_count(), 1);
    assert_eq!(f.client().get_config().spender_rule_id, u32::MAX);
    // Payment under the revoked rule fails; policy state is gone.
    let result = f.check_auth(
        core::slice::from_ref(&f.spender),
        &[spender_rule],
        Vec::from_array(&f.e, [f.transfer(&f.seller, 100)]),
    );
    assert_eq!(result, Err(Ok(SmartAccountError::ContextRuleNotFound)));
    assert!(!f.guard_client().is_allowlisted(
        &f.account,
        &spender_rule,
        &Recipient {
            address: f.seller.clone(),
            muxed_id: None
        },
    ));
    assert!(f
        .spending_client()
        .try_get_spending_limit_data(&spender_rule, &f.account)
        .is_err());
}

#[test]
fn lockout_guards_block_owner_rule_destruction() {
    let f = setup();
    let client = f.client();
    assert_eq!(
        try_error_code(client.try_remove_context_rule(&f.owner_rule())),
        HouseRulesError::OwnerRuleRemovalBlocked as u32
    );
    assert_eq!(
        try_error_code(
            client.try_update_context_rule_valid_until(&f.owner_rule(), &Some(START_LEDGER + 10),)
        ),
        HouseRulesError::OwnerRuleExpiryBlocked as u32
    );
    let owner_signer_id = client
        .get_context_rule(&f.owner_rule())
        .signer_ids
        .get_unchecked(0);
    assert_eq!(
        try_error_code(client.try_remove_signer(&f.owner_rule(), &owner_signer_id)),
        HouseRulesError::LastOwnerSignerRemovalBlocked as u32
    );
    // Removing a policy from the spender rule loosens it: blocked.
    let guard_policy_id = client.get_policy_id(&f.guard);
    assert_eq!(
        try_error_code(client.try_remove_policy(&f.spender_rule(), &guard_policy_id)),
        HouseRulesError::SpenderPolicyRemovalBlocked as u32
    );
}

#[test]
fn weaker_spender_compositions_are_blocked() {
    let f = setup();
    let client = f.client();
    let name = String::from_str(&f.e, "sneaky");
    let spender_signers = Vec::from_array(&f.e, [f.spender.clone()]);

    // Default rule containing the spender.
    assert_eq!(
        try_error_code(client.try_add_context_rule(
            &ContextRuleType::Default,
            &name,
            &None,
            &spender_signers,
            &Map::new(&f.e),
        )),
        HouseRulesError::WeakerSpenderRuleBlocked as u32
    );
    // CallContract(token) spender rule with no policies.
    assert_eq!(
        try_error_code(client.try_add_context_rule(
            &ContextRuleType::CallContract(f.token.clone()),
            &name,
            &None,
            &spender_signers,
            &Map::new(&f.e),
        )),
        HouseRulesError::WeakerSpenderRuleBlocked as u32
    );
    // Bounded but coexisting with the current spender rule: cap would
    // double (per-rule history), so blocked until revoke.
    let mut policies: Map<Address, Val> = Map::new(&f.e);
    policies.set(
        f.spending_policy.clone(),
        stellar_accounts::policies::spending_limit::SpendingLimitAccountParams {
            spending_limit: CAP,
            period_ledgers: PERIOD,
        }
        .into_val(&f.e),
    );
    policies.set(
        f.guard.clone(),
        recipient_guard::RecipientGuardAccountParams {
            recipients: Vec::new(&f.e),
        }
        .into_val(&f.e),
    );
    assert_eq!(
        try_error_code(client.try_add_context_rule(
            &ContextRuleType::CallContract(f.token.clone()),
            &name,
            &None,
            &spender_signers,
            &policies,
        )),
        HouseRulesError::WeakerSpenderRuleBlocked as u32
    );
    // Signer-less rule.
    assert_eq!(
        try_error_code(client.try_add_context_rule(
            &ContextRuleType::Default,
            &name,
            &None,
            &Vec::new(&f.e),
            &policies,
        )),
        HouseRulesError::SignerlessRuleBlocked as u32
    );
    // Spender signer joining the owner rule.
    let add_code = match client.try_add_signer(&f.owner_rule(), &f.spender) {
        Err(Ok(e)) => e.get_code(),
        Err(Err(InvokeError::Contract(c))) => c,
        other => panic!("expected error, got {other:?}"),
    };
    assert_eq!(add_code, HouseRulesError::WeakerSpenderRuleBlocked as u32);
    // Stranger signer joining the spender rule.
    let stranger = Signer::Delegated(Address::generate(&f.e));
    let add_code = match client.try_add_signer(&f.spender_rule(), &stranger) {
        Err(Ok(e)) => e.get_code(),
        Err(Err(InvokeError::Contract(c))) => c,
        other => panic!("expected error, got {other:?}"),
    };
    assert_eq!(
        add_code,
        HouseRulesError::SpenderRuleSignerChangeBlocked as u32
    );

    // None of the attempts created a rule.
    assert_eq!(client.get_context_rules_count(), 2);
}

#[test]
fn fresh_bounded_spender_rule_allowed_after_revoke() {
    let f = setup();
    f.client().remove_context_rule(&f.spender_rule());
    let mut policies: Map<Address, Val> = Map::new(&f.e);
    policies.set(
        f.spending_policy.clone(),
        stellar_accounts::policies::spending_limit::SpendingLimitAccountParams {
            spending_limit: CAP,
            period_ledgers: PERIOD,
        }
        .into_val(&f.e),
    );
    policies.set(
        f.guard.clone(),
        recipient_guard::RecipientGuardAccountParams {
            recipients: Vec::from_array(
                &f.e,
                [Recipient {
                    address: f.seller.clone(),
                    muxed_id: None,
                }],
            ),
        }
        .into_val(&f.e),
    );
    let rule = f.client().add_context_rule(
        &ContextRuleType::CallContract(f.token.clone()),
        &String::from_str(&f.e, "spender"),
        &Some(START_LEDGER + VALID_FOR),
        &Vec::from_array(&f.e, [f.spender.clone()]),
        &policies,
    );
    assert_eq!(f.client().get_config().spender_rule_id, rule.id);
    assert_eq!(f.spender_pays(&f.seller.clone(), 100), Ok(()));
}

#[test]
#[should_panic]
fn constructor_rejects_owner_equal_spender() {
    let e = Env::default();
    e.mock_all_auths();
    let guard = e.register(RecipientGuardContract, ());
    let spending_policy = e.register(SpendingLimitPolicyContract, ());
    let same = Signer::Delegated(Address::generate(&e));
    e.register(
        HouseRulesAccount,
        (
            same.clone(),
            same,
            Address::generate(&e),
            spending_policy,
            guard,
            CAP,
            PERIOD,
            VALID_FOR,
            Vec::<AccountRecipient>::new(&e),
        ),
    );
}

#[test]
#[should_panic]
fn constructor_rejects_duplicate_policy_address() {
    // Same address for both policies would collapse the policies map to
    // one entry and silently drop a policy.
    let e = Env::default();
    e.mock_all_auths();
    let guard = e.register(RecipientGuardContract, ());
    e.register(
        HouseRulesAccount,
        (
            Signer::Delegated(Address::generate(&e)),
            Signer::Delegated(Address::generate(&e)),
            Address::generate(&e),
            guard.clone(),
            guard,
            CAP,
            PERIOD,
            VALID_FOR,
            Vec::<AccountRecipient>::new(&e),
        ),
    );
}
