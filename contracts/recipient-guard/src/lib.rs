//! # HouseRules `recipient_guard` policy
//!
//! Custom OpenZeppelin `stellar-accounts` (0.8.0) policy that bounds a
//! spender context rule to payments to payer-approved recipients only.
//! This is the product IP of HouseRules and is **unaudited**; the bypass
//! suite in `test.rs` is a spike-gate item, not an audit.
//!
//! ## What `enforce` allows — and nothing else
//!
//! Exactly one shape of authorization context passes:
//!
//! - a contract call (`Context::Contract`; deployments are rejected),
//! - to the token contract the rule was installed for (the `CallContract`
//!   target captured at install time — a second token is rejected even if
//!   the account's rule matching were bypassed),
//! - function name `transfer` (so `approve`, `transfer_from`, `burn`,
//!   `mint`, and every other token function are rejected),
//! - exactly 3 arguments `(from, to, amount)` of the SEP-41 shapes,
//! - `from` equal to the ruled smart account itself,
//! - `amount > 0` (zero and negative amounts are rejected; a zero
//!   transfer must never move value or pollute proof rows),
//! - `to` exactly matching an allowlist entry: same address **and** same
//!   muxed ID. A plain entry (`muxed_id: None`) does not authorize a
//!   muxed payment to that address, and a muxed entry does not authorize
//!   a plain payment or a different muxed ID.
//! - every signer of the context rule authenticated. OpenZeppelin defers
//!   signer validation to policies when a rule has policies
//!   (`get_validated_context_by_id` only computes *matched* signers), and
//!   the stock `spending_limit` policy only checks that the matched set
//!   is non-empty. This guard therefore requires the full rule signer
//!   set (n-of-n) so adding a signer to the spender rule can never
//!   silently turn it into 1-of-n.
//!
//! ## Allowlist administration (payer-only)
//!
//! The allowlist is mutable and keyed by `(smart_account, context_rule_id)`
//! in persistent storage, so adding a seller never touches the
//! `spending_limit` policy's history (cap does not reset on seller add).
//!
//! `add_recipient` / `remove_recipient` call `smart_account.require_auth()`
//! — the same pattern as the stock `set_spending_limit`. The resulting
//! authorization context is `CallContract(recipient_guard)`, which the
//! spender's `CallContract(USDC)` rule cannot match; only the payer's
//! `Default` (owner) rule can authorize it. A spender signature therefore
//! cannot add a seller, and a third party passing their own account as
//! `smart_account` only edits an allowlist keyed to themselves. Admin
//! calls also require an existing installation, so nobody can pre-seed
//! an allowlist for an account that has not installed the guard yet.
//! This is sound **only while** the account has no other rule that lets
//! the spender authorize `CallContract(recipient_guard)` or `Default`
//! contexts; the HouseRules smart account enforces that composition
//! (see `contracts/smart-account`).
//!
//! Add/remove are idempotent (adding an existing entry or removing an
//! absent one is a no-op) so client retries after a landed transaction
//! do not fail spuriously.
#![no_std]

use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    symbol_short, Address, Env, MuxedAddress, TryFromVal, Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, ContextRuleType, Signer},
};

/// Hard cap on allowlist size per (account, rule). Bounds the persistent
/// entry size and the linear scan in `enforce`.
pub const MAX_RECIPIENTS: u32 = 64;

const DAY_IN_LEDGERS: u32 = 17280;
/// TTL extension applied on install/enforce/admin, mirroring the stock
/// spending-limit policy (30 days, refreshed when under 29 remain).
pub const GUARD_EXTEND_AMOUNT: u32 = 30 * DAY_IN_LEDGERS;
pub const GUARD_TTL_THRESHOLD: u32 = GUARD_EXTEND_AMOUNT - DAY_IN_LEDGERS;

/// One approved destination: an address plus an exact muxed ID
/// (`None` = plain, non-muxed payments only).
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Recipient {
    pub address: Address,
    pub muxed_id: Option<u64>,
}

/// Installation parameters: the initial allowlist. May be empty; the
/// payer can add sellers afterwards without reinstalling (and without
/// resetting the spending-limit history).
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct RecipientGuardAccountParams {
    pub recipients: Vec<Recipient>,
}

/// Stored per-(smart account, context rule) guard state.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct GuardData {
    /// Token contract captured from the rule's `CallContract` type.
    pub token: Address,
    pub recipients: Vec<Recipient>,
}

/// Error codes. Distinct per refusal reason so the app can map them to
/// plain language (the transaction hash proves failure, not the reason;
/// reason decoding is app-side and labelled as such).
#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum RecipientGuardError {
    /// No guard installed for this (smart account, context rule).
    NotInstalled = 4101,
    /// Guard already installed for this (smart account, context rule).
    AlreadyInstalled = 4102,
    /// Install attempted on a non-`CallContract` rule.
    OnlyCallContractAllowed = 4103,
    /// Context is not a token `transfer` call (covers `approve`,
    /// `transfer_from`, `burn`, deployments, and everything else).
    NotAllowedFunction = 4104,
    /// Call targets a contract other than the installed token.
    WrongToken = 4105,
    /// `transfer.from` is not the ruled smart account.
    WrongFrom = 4106,
    /// Amount is zero or negative.
    InvalidAmount = 4107,
    /// Destination (address + muxed ID) is not on the allowlist.
    RecipientNotAllowlisted = 4108,
    /// `transfer` arguments are not exactly `(Address, MuxedAddress, i128)`.
    MalformedTransfer = 4109,
    /// Not every context-rule signer authenticated.
    SignersNotSatisfied = 4110,
    /// Allowlist would exceed `MAX_RECIPIENTS`.
    TooManyRecipients = 4111,
    /// Duplicate entry in the install-time allowlist.
    DuplicateRecipient = 4112,
}

#[contracttype]
pub enum GuardStorageKey {
    AccountContext(Address, u32),
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct RecipientGuardInstalled {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub token: Address,
    pub recipient_count: u32,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct RecipientGuardUninstalled {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct RecipientAdded {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub recipient: Recipient,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct RecipientRemoved {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub recipient: Recipient,
}

#[contractevent]
#[derive(Clone, Debug)]
pub struct RecipientGuardEnforced {
    #[topic]
    pub smart_account: Address,
    pub context_rule_id: u32,
    pub to: Address,
    pub muxed_id: Option<u64>,
    pub amount: i128,
}

fn storage_key(smart_account: &Address, context_rule_id: u32) -> GuardStorageKey {
    GuardStorageKey::AccountContext(smart_account.clone(), context_rule_id)
}

fn load(e: &Env, smart_account: &Address, context_rule_id: u32) -> GuardData {
    let key = storage_key(smart_account, context_rule_id);
    e.storage()
        .persistent()
        .get(&key)
        .inspect(|_| {
            e.storage()
                .persistent()
                .extend_ttl(&key, GUARD_TTL_THRESHOLD, GUARD_EXTEND_AMOUNT);
        })
        .unwrap_or_else(|| panic_with_error!(e, RecipientGuardError::NotInstalled))
}

fn store(e: &Env, smart_account: &Address, context_rule_id: u32, data: &GuardData) {
    let key = storage_key(smart_account, context_rule_id);
    e.storage().persistent().set(&key, data);
    e.storage()
        .persistent()
        .extend_ttl(&key, GUARD_TTL_THRESHOLD, GUARD_EXTEND_AMOUNT);
}

fn contains(recipients: &Vec<Recipient>, needle: &Recipient) -> bool {
    recipients.iter().any(|r| &r == needle)
}

fn validate_recipient_set(e: &Env, recipients: &Vec<Recipient>) {
    if recipients.len() > MAX_RECIPIENTS {
        panic_with_error!(e, RecipientGuardError::TooManyRecipients);
    }
    for i in 0..recipients.len() {
        for j in (i + 1)..recipients.len() {
            if recipients.get_unchecked(i) == recipients.get_unchecked(j) {
                panic_with_error!(e, RecipientGuardError::DuplicateRecipient);
            }
        }
    }
}

/// Requires the full context-rule signer set to be authenticated, with
/// no duplicates. See module docs: with policies attached, OpenZeppelin
/// defers this check to `enforce`.
fn require_all_rule_signers(e: &Env, authenticated: &Vec<Signer>, rule: &ContextRule) {
    if authenticated.is_empty() || authenticated.len() != rule.signers.len() {
        panic_with_error!(e, RecipientGuardError::SignersNotSatisfied);
    }
    for i in 0..authenticated.len() {
        let signer = authenticated.get_unchecked(i);
        if !rule.signers.contains(&signer) {
            panic_with_error!(e, RecipientGuardError::SignersNotSatisfied);
        }
        for j in (i + 1)..authenticated.len() {
            if signer == authenticated.get_unchecked(j) {
                panic_with_error!(e, RecipientGuardError::SignersNotSatisfied);
            }
        }
    }
}

#[contract]
pub struct RecipientGuardContract;

#[contractimpl]
impl RecipientGuardContract {
    /// Adds an approved recipient. Payer-only via
    /// `smart_account.require_auth()` (see module docs). Idempotent.
    /// Panics `NotInstalled` if the guard is not installed for this
    /// (account, rule) — allowlists cannot be pre-seeded.
    pub fn add_recipient(
        e: &Env,
        smart_account: Address,
        context_rule_id: u32,
        recipient: Recipient,
    ) {
        smart_account.require_auth();
        let mut data = load(e, &smart_account, context_rule_id);
        if contains(&data.recipients, &recipient) {
            return;
        }
        if data.recipients.len() >= MAX_RECIPIENTS {
            panic_with_error!(e, RecipientGuardError::TooManyRecipients);
        }
        data.recipients.push_back(recipient.clone());
        store(e, &smart_account, context_rule_id, &data);
        RecipientAdded {
            smart_account,
            context_rule_id,
            recipient,
        }
        .publish(e);
    }

    /// Removes an approved recipient, effective for the next
    /// authorization. Payer-only, idempotent, requires installation.
    pub fn remove_recipient(
        e: &Env,
        smart_account: Address,
        context_rule_id: u32,
        recipient: Recipient,
    ) {
        smart_account.require_auth();
        let mut data = load(e, &smart_account, context_rule_id);
        if let Some(index) = data.recipients.iter().position(|r| r == recipient) {
            data.recipients.remove(index as u32);
            store(e, &smart_account, context_rule_id, &data);
            RecipientRemoved {
                smart_account,
                context_rule_id,
                recipient,
            }
            .publish(e);
        }
    }

    /// Current allowlist for (smart account, context rule).
    /// Panics `NotInstalled` when the guard is not installed there.
    pub fn get_recipients(e: &Env, smart_account: Address, context_rule_id: u32) -> Vec<Recipient> {
        load(e, &smart_account, context_rule_id).recipients
    }

    /// Whether this exact (address, muxed ID) pair is allowlisted.
    /// Returns `false` (does not panic) when not installed, so clients
    /// can probe safely.
    pub fn is_allowlisted(
        e: &Env,
        smart_account: Address,
        context_rule_id: u32,
        recipient: Recipient,
    ) -> bool {
        let key = storage_key(&smart_account, context_rule_id);
        match e.storage().persistent().get::<_, GuardData>(&key) {
            Some(data) => contains(&data.recipients, &recipient),
            None => false,
        }
    }
}

#[contractimpl]
impl Policy for RecipientGuardContract {
    type AccountParams = RecipientGuardAccountParams;

    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();
        require_all_rule_signers(e, &authenticated_signers, &context_rule);
        let data = load(e, &smart_account, context_rule.id);

        let ContractContext {
            contract,
            fn_name,
            args,
        } = match context {
            Context::Contract(contract_context) => contract_context,
            // Contract deployments are never a payment.
            _ => panic_with_error!(e, RecipientGuardError::NotAllowedFunction),
        };

        if contract != data.token {
            panic_with_error!(e, RecipientGuardError::WrongToken);
        }
        // Only `transfer`. This rejects `approve`, `transfer_from`,
        // `burn`, `mint`, and every other function on the token.
        if fn_name != symbol_short!("transfer") {
            panic_with_error!(e, RecipientGuardError::NotAllowedFunction);
        }
        if args.len() != 3 {
            panic_with_error!(e, RecipientGuardError::MalformedTransfer);
        }
        let from = Address::try_from_val(e, &args.get_unchecked(0))
            .unwrap_or_else(|_| panic_with_error!(e, RecipientGuardError::MalformedTransfer));
        let to = MuxedAddress::try_from_val(e, &args.get_unchecked(1))
            .unwrap_or_else(|_| panic_with_error!(e, RecipientGuardError::MalformedTransfer));
        let amount = i128::try_from_val(e, &args.get_unchecked(2))
            .unwrap_or_else(|_| panic_with_error!(e, RecipientGuardError::MalformedTransfer));

        if from != smart_account {
            panic_with_error!(e, RecipientGuardError::WrongFrom);
        }
        if amount <= 0 {
            panic_with_error!(e, RecipientGuardError::InvalidAmount);
        }
        let destination = Recipient {
            address: to.address(),
            muxed_id: to.id(),
        };
        if !contains(&data.recipients, &destination) {
            panic_with_error!(e, RecipientGuardError::RecipientNotAllowlisted);
        }

        RecipientGuardEnforced {
            smart_account,
            context_rule_id: context_rule.id,
            to: destination.address,
            muxed_id: destination.muxed_id,
            amount,
        }
        .publish(e);
    }

    fn install(
        e: &Env,
        install_params: Self::AccountParams,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();
        let token = match context_rule.context_type {
            ContextRuleType::CallContract(token) => token,
            _ => panic_with_error!(e, RecipientGuardError::OnlyCallContractAllowed),
        };
        validate_recipient_set(e, &install_params.recipients);
        let key = storage_key(&smart_account, context_rule.id);
        if e.storage().persistent().has(&key) {
            panic_with_error!(e, RecipientGuardError::AlreadyInstalled);
        }
        let recipient_count = install_params.recipients.len();
        store(
            e,
            &smart_account,
            context_rule.id,
            &GuardData {
                token: token.clone(),
                recipients: install_params.recipients,
            },
        );
        RecipientGuardInstalled {
            smart_account,
            context_rule_id: context_rule.id,
            token,
            recipient_count,
        }
        .publish(e);
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        let key = storage_key(&smart_account, context_rule.id);
        if !e.storage().persistent().has(&key) {
            panic_with_error!(e, RecipientGuardError::NotInstalled);
        }
        e.storage().persistent().remove(&key);
        RecipientGuardUninstalled {
            smart_account,
            context_rule_id: context_rule.id,
        }
        .publish(e);
    }
}

#[cfg(test)]
mod test;
