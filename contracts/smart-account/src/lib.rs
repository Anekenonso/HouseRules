//! # HouseRules ruled smart account
//!
//! One dedicated payer-owned account per spender/household (never the
//! spender's own wallet with rules attached). Composition is fixed at
//! construction and defended by overrides on the stock OpenZeppelin
//! `SmartAccount` management functions:
//!
//! - **Rule 0 — `Default`, "owner"**: the payer's signer only, no
//!   policies, no expiry. Authorizes everything, including funding,
//!   rule management, seller administration, pause/revoke, and sweeping
//!   unused funds back. This is the recovery path.
//! - **Rule 1 — `CallContract(token)`, "spender"**: the spender's signer
//!   only, `valid_until` expiry, and two stacked policies that must both
//!   pass: stock `spending_limit` (rolling cap) and HouseRules
//!   `recipient_guard` (approved sellers only, `transfer` only).
//!
//! ## Why the spender cannot escape the rules
//!
//! Every stock management function (`add_context_rule`, `add_signer`,
//! `remove_policy`, …) requires the account's own authorization, i.e. an
//! authorization context of `CallContract(this account)`. The spender
//! rule only matches `CallContract(token)`, so a spender signature can
//! never authorize management — the spender cannot remove a policy, add
//! a signer, add a seller, or create a weaker second rule, and selecting
//! the owner rule fails because the owner signer is absent. The same
//! argument makes `recipient_guard` seller administration payer-only:
//! its context is `CallContract(recipient_guard)`.
//!
//! The overrides below additionally defend against payer-side footguns
//! and composition drift:
//!
//! - the owner rule cannot be removed, given an expiry, or stripped of
//!   its last signer (permanent-lockout guard);
//! - policies cannot be removed from the spender rule (removing a policy
//!   loosens; revoke the whole rule instead);
//! - the spender signer cannot be added to any rule other than a
//!   `CallContract(token)` rule carrying both policies, no second
//!   spender rule can coexist with the first (each rule has its own cap
//!   history, so two rules would double the cap), and no other signer
//!   can be added to the spender rule (pause/reinstate re-adds the
//!   original spender signer only); after a revoke, a fresh bounded
//!   spender rule may be created and becomes the recorded spender rule;
//! - signer-less (policy-only) rules cannot be created.
//!
//! ## Pause, revoke, reinstate
//!
//! - **Pause**: `remove_signer(spender_rule, spender_signer_id)`. The
//!   rule and both policies stay installed, so cap history and the
//!   allowlist survive. **Reinstate**: `add_signer` the same spender
//!   signer back. Payments fail while paused because the guard requires
//!   the full rule signer set.
//! - **Revoke**: `remove_context_rule(spender_rule)`. Policies are
//!   uninstalled and their state deleted; a later delegation is a fresh
//!   rule with fresh cap history and allowlist. That reset is exactly
//!   why pause (above) is the reversible path and revoke is final.
//! - **Expiry**: the spender rule's `valid_until`; the payer may extend
//!   or shorten it with `update_context_rule_valid_until`.
//!
//! There is deliberately **no `execute` entry point**: clients invoke
//! target contracts directly with account authorization entries, so the
//! account never becomes the invoker of arbitrary calls.
//!
//! Unaudited. OpenZeppelin `stellar-accounts` 0.8.0 provides the rule
//! engine; HouseRules adds this composition, the overrides, and
//! `recipient_guard`.
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype, panic_with_error, Address, Env, IntoVal,
    Map, String, Val, Vec,
};
use stellar_accounts::{
    policies::spending_limit::SpendingLimitAccountParams,
    smart_account::{
        self, do_check_auth, AuthDigestPreimage, AuthPayload, ContextRule, ContextRuleType, Signer,
        SmartAccount, SmartAccountError,
    },
};

/// One approved destination for the guard allowlist. Defined locally
/// (instead of depending on the `recipient-guard` crate) so the guard's
/// contract entry points are not re-exported from this account's WASM;
/// the `#[contracttype]` encoding (field names/types) is identical to
/// `recipient_guard::Recipient`, which is what the guard decodes.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Recipient {
    pub address: Address,
    pub muxed_id: Option<u64>,
}

/// Guard install parameters, encoding-identical to
/// `recipient_guard::RecipientGuardAccountParams`. See [`Recipient`].
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct RecipientGuardInstallParams {
    pub recipients: Vec<Recipient>,
}

/// Account composition recorded at construction, exposed via
/// `get_config` so clients and judges can enumerate exactly which rules
/// and policies bound the spender (no second, weaker rule can hide).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct HouseRulesConfig {
    pub owner: Signer,
    pub spender: Signer,
    pub token: Address,
    pub spending_limit_policy: Address,
    pub recipient_guard_policy: Address,
    pub owner_rule_id: u32,
    /// `u32::MAX` after the spender rule has been revoked and before a
    /// fresh one is created.
    pub spender_rule_id: u32,
}

#[contracttype]
enum DataKey {
    Config,
}

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum HouseRulesError {
    /// Constructor parameters are inconsistent (owner == spender,
    /// non-positive cap/period/validity, duplicate or token-equal
    /// policy addresses, validity overflow).
    InvalidConstructorParams = 4201,
    /// Removing the owner (Default) rule would lock the account.
    OwnerRuleRemovalBlocked = 4202,
    /// Giving the owner rule an expiry would eventually lock the account.
    OwnerRuleExpiryBlocked = 4203,
    /// Removing the last signer of the owner rule would lock the account.
    LastOwnerSignerRemovalBlocked = 4204,
    /// Removing a policy from the spender rule loosens it; revoke the
    /// whole rule instead.
    SpenderPolicyRemovalBlocked = 4205,
    /// The spender signer may only ever sit on a `CallContract(token)`
    /// rule carrying both the spending-limit and recipient-guard policies.
    WeakerSpenderRuleBlocked = 4206,
    /// Only the original spender signer may be (re-)added to the spender
    /// rule (pause/reinstate); other signers change its meaning.
    SpenderRuleSignerChangeBlocked = 4207,
    /// Signer-less policy-only rules are not created on this account.
    SignerlessRuleBlocked = 4208,
}

fn config(e: &Env) -> HouseRulesConfig {
    e.storage()
        .instance()
        .get(&DataKey::Config)
        .unwrap_or_else(|| panic_with_error!(e, HouseRulesError::InvalidConstructorParams))
}

#[contract]
pub struct HouseRulesAccount;

#[contractimpl]
impl HouseRulesAccount {
    /// Creates the owner `Default` rule and the bounded spender
    /// `CallContract(token)` rule with both policies installed.
    ///
    /// `initial_recipients` seeds the guard allowlist; sellers can be
    /// added later by the payer without touching cap history.
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        e: &Env,
        owner: Signer,
        spender: Signer,
        token: Address,
        spending_limit_policy: Address,
        recipient_guard_policy: Address,
        spending_limit: i128,
        period_ledgers: u32,
        valid_for_ledgers: u32,
        initial_recipients: Vec<Recipient>,
    ) {
        if owner == spender
            || spending_limit <= 0
            || period_ledgers == 0
            || valid_for_ledgers == 0
            || spending_limit_policy == recipient_guard_policy
            || spending_limit_policy == token
            || recipient_guard_policy == token
        {
            panic_with_error!(e, HouseRulesError::InvalidConstructorParams);
        }
        let valid_until = e
            .ledger()
            .sequence()
            .checked_add(valid_for_ledgers)
            .unwrap_or_else(|| panic_with_error!(e, HouseRulesError::InvalidConstructorParams));

        let owner_rule = smart_account::add_context_rule(
            e,
            &ContextRuleType::Default,
            &String::from_str(e, "owner"),
            None,
            &Vec::from_array(e, [owner.clone()]),
            &Map::new(e),
        );

        let mut policies: Map<Address, Val> = Map::new(e);
        policies.set(
            spending_limit_policy.clone(),
            SpendingLimitAccountParams {
                spending_limit,
                period_ledgers,
            }
            .into_val(e),
        );
        policies.set(
            recipient_guard_policy.clone(),
            RecipientGuardInstallParams {
                recipients: initial_recipients,
            }
            .into_val(e),
        );
        let spender_rule = smart_account::add_context_rule(
            e,
            &ContextRuleType::CallContract(token.clone()),
            &String::from_str(e, "spender"),
            Some(valid_until),
            &Vec::from_array(e, [spender.clone()]),
            &policies,
        );

        e.storage().instance().set(
            &DataKey::Config,
            &HouseRulesConfig {
                owner,
                spender,
                token,
                spending_limit_policy,
                recipient_guard_policy,
                owner_rule_id: owner_rule.id,
                spender_rule_id: spender_rule.id,
            },
        );
    }

    /// The fixed composition recorded at construction.
    pub fn get_config(e: &Env) -> HouseRulesConfig {
        config(e)
    }
}

#[contractimpl]
impl CustomAccountInterface for HouseRulesAccount {
    type Signature = AuthPayload;
    type Error = SmartAccountError;

    fn __check_auth(
        e: Env,
        signature_payload: soroban_sdk::crypto::Hash<32>,
        signatures: AuthPayload,
        auth_contexts: Vec<Context>,
    ) -> Result<(), SmartAccountError> {
        do_check_auth(&e, &signature_payload, &signatures, &auth_contexts)
    }
}

#[contractimpl]
impl SmartAccount for HouseRulesAccount {
    // Stock defaults re-declared so they are exposed as entry points
    // (trait default methods are not exported by #[contractimpl]).
    fn get_context_rules_count(e: &Env) -> u32 {
        smart_account::get_context_rules_count(e)
    }

    fn get_context_rule(e: &Env, context_rule_id: u32) -> ContextRule {
        smart_account::get_context_rule(e, context_rule_id)
    }

    fn get_signer_id(e: &Env, signer: Signer) -> u32 {
        smart_account::get_signer_id(e, &signer)
    }

    fn get_policy_id(e: &Env, policy: Address) -> u32 {
        smart_account::get_policy_id(e, &policy)
    }

    fn auth_digest(e: &Env, preimage: AuthDigestPreimage) -> soroban_sdk::BytesN<32> {
        preimage.digest(e)
    }

    fn update_context_rule_name(e: &Env, context_rule_id: u32, name: String) -> ContextRule {
        e.current_contract_address().require_auth();
        smart_account::update_context_rule_name(e, context_rule_id, &name)
    }

    fn add_policy(e: &Env, context_rule_id: u32, policy: Address, install_param: Val) -> u32 {
        e.current_contract_address().require_auth();
        smart_account::add_policy(e, context_rule_id, &policy, install_param)
    }

    fn add_context_rule(
        e: &Env,
        context_type: ContextRuleType,
        name: String,
        valid_until: Option<u32>,
        signers: Vec<Signer>,
        policies: Map<Address, Val>,
    ) -> ContextRule {
        e.current_contract_address().require_auth();
        if signers.is_empty() {
            panic_with_error!(e, HouseRulesError::SignerlessRuleBlocked);
        }
        let cfg = config(e);
        let is_spender_rule = signers.contains(&cfg.spender);
        if is_spender_rule {
            let bounded = context_type == ContextRuleType::CallContract(cfg.token.clone())
                && policies.contains_key(cfg.spending_limit_policy.clone())
                && policies.contains_key(cfg.recipient_guard_policy.clone());
            if !bounded {
                panic_with_error!(e, HouseRulesError::WeakerSpenderRuleBlocked);
            }
            // Cap history is per-rule: a second coexisting spender rule
            // would double the effective cap. A fresh spender rule is
            // only allowed once the recorded one has been revoked
            // (remove_context_rule resets the recorded ID to u32::MAX).
            if cfg.spender_rule_id != u32::MAX {
                panic_with_error!(e, HouseRulesError::WeakerSpenderRuleBlocked);
            }
        }
        let rule = smart_account::add_context_rule(
            e,
            &context_type,
            &name,
            valid_until,
            &signers,
            &policies,
        );
        if is_spender_rule {
            let mut cfg = cfg;
            cfg.spender_rule_id = rule.id;
            e.storage().instance().set(&DataKey::Config, &cfg);
        }
        rule
    }

    fn update_context_rule_valid_until(
        e: &Env,
        context_rule_id: u32,
        valid_until: Option<u32>,
    ) -> ContextRule {
        e.current_contract_address().require_auth();
        if context_rule_id == config(e).owner_rule_id && valid_until.is_some() {
            panic_with_error!(e, HouseRulesError::OwnerRuleExpiryBlocked);
        }
        smart_account::update_context_rule_valid_until(e, context_rule_id, valid_until)
    }

    fn remove_context_rule(e: &Env, context_rule_id: u32) {
        e.current_contract_address().require_auth();
        let cfg = config(e);
        if context_rule_id == cfg.owner_rule_id {
            panic_with_error!(e, HouseRulesError::OwnerRuleRemovalBlocked);
        }
        smart_account::remove_context_rule(e, context_rule_id);
        if context_rule_id == cfg.spender_rule_id {
            // Revoked: forget the rule ID so a fresh bounded spender
            // rule may be created later (see add_context_rule).
            let mut cfg = cfg;
            cfg.spender_rule_id = u32::MAX;
            e.storage().instance().set(&DataKey::Config, &cfg);
        }
    }

    fn add_signer(e: &Env, context_rule_id: u32, signer: Signer) -> u32 {
        e.current_contract_address().require_auth();
        let cfg = config(e);
        if context_rule_id == cfg.spender_rule_id && signer != cfg.spender {
            panic_with_error!(e, HouseRulesError::SpenderRuleSignerChangeBlocked);
        }
        if signer == cfg.spender && context_rule_id != cfg.spender_rule_id {
            // The spender signer must never join the owner rule or any
            // other rule; a new bounded delegation goes through
            // add_context_rule's composition check instead. (Re-adding
            // to the spender rule itself is pause/reinstate.)
            panic_with_error!(e, HouseRulesError::WeakerSpenderRuleBlocked);
        }
        smart_account::add_signer(e, context_rule_id, &signer)
    }

    fn remove_signer(e: &Env, context_rule_id: u32, signer_id: u32) {
        e.current_contract_address().require_auth();
        if context_rule_id == config(e).owner_rule_id {
            let rule = smart_account::get_context_rule(e, context_rule_id);
            if rule.signers.len() <= 1 {
                panic_with_error!(e, HouseRulesError::LastOwnerSignerRemovalBlocked);
            }
        }
        smart_account::remove_signer(e, context_rule_id, signer_id);
    }

    fn remove_policy(e: &Env, context_rule_id: u32, policy_id: u32) {
        e.current_contract_address().require_auth();
        if context_rule_id == config(e).spender_rule_id {
            panic_with_error!(e, HouseRulesError::SpenderPolicyRemovalBlocked);
        }
        smart_account::remove_policy(e, context_rule_id, policy_id);
    }
}

#[cfg(test)]
mod test;
