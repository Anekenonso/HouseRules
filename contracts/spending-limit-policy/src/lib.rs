//! Deployable wrapper around OpenZeppelin's stock `spending_limit`
//! policy (`stellar-accounts` 0.8.0). No HouseRules logic lives here:
//! the rolling-window cap, its storage, and its errors are entirely the
//! stock implementation's. This contract exists so the policy can be
//! deployed once and shared by many ruled accounts, exactly like the
//! OpenZeppelin `multisig-spending-limit-policy-example`.
//!
//! Semantics that matter to HouseRules (from the stock source):
//! - Installable only on a `CallContract(token)` rule; one rule per
//!   token, so HouseRules v1 is USDC-only.
//! - Tracks cumulative `transfer` amounts in a rolling window of
//!   `period_ledgers` (17280 ≈ 1 day); budget frees as entries age out.
//!   There is no calendar-day reset.
//! - Rejects every non-`transfer` call and negative amounts. Zero-amount
//!   transfers are permitted by this policy alone — the stacked
//!   `recipient_guard` rejects them, so the combination rejects zero.
//! - Only checks that at least one rule signer authenticated; the
//!   stacked `recipient_guard` requires the full signer set.
//! - `set_spending_limit` requires the smart account's authorization,
//!   i.e. the payer's owner rule (the spender's `CallContract(USDC)`
//!   rule cannot authorize a call to this contract).
#![no_std]

use soroban_sdk::{auth::Context, contract, contractimpl, Address, Env, Vec};
use stellar_accounts::{
    policies::{
        spending_limit::{self, SpendingLimitAccountParams, SpendingLimitData},
        Policy,
    },
    smart_account::{ContextRule, Signer},
};

#[contract]
pub struct SpendingLimitPolicyContract;

#[contractimpl]
impl SpendingLimitPolicyContract {
    /// Changes the cap for an installed (account, rule). Requires the
    /// smart account's authorization (payer owner rule). History is
    /// preserved; lowering the cap below the amount already spent in
    /// the window blocks further transfers until entries age out.
    pub fn set_spending_limit(
        e: &Env,
        spending_limit: i128,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        spending_limit::set_spending_limit(e, spending_limit, &context_rule, &smart_account);
    }

    /// Current cap, period, history, and cached total for an installed
    /// (account, rule). Panics `SmartAccountNotInstalled` (3220) when
    /// the policy is not installed there.
    pub fn get_spending_limit_data(
        e: &Env,
        context_rule_id: u32,
        smart_account: Address,
    ) -> SpendingLimitData {
        spending_limit::get_spending_limit_data(e, context_rule_id, &smart_account)
    }
}

#[contractimpl]
impl Policy for SpendingLimitPolicyContract {
    type AccountParams = SpendingLimitAccountParams;

    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        spending_limit::enforce(
            e,
            &context,
            &authenticated_signers,
            &context_rule,
            &smart_account,
        );
    }

    fn install(
        e: &Env,
        install_params: Self::AccountParams,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        spending_limit::install(e, &install_params, &context_rule, &smart_account);
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        spending_limit::uninstall(e, &context_rule, &smart_account);
    }
}
