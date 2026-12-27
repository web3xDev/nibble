//! Types shared by the Nibble contracts.
#![no_std]
use soroban_sdk::{contractclient, contracttype, Address, BytesN, Env};

/// Vault settings, fixed at deployment.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Config {
    pub token: Address,
    pub strategy: Address,
    pub channel_wasm: BytesN<32>,
    /// Ledgers a merchant has to collect after a one-sided close.
    pub refund_wait: u32,
    pub platform: Address,
    /// Platform share of yield. Never applied to principal.
    pub fee_bps: u32,
}

/// Where a vault places its principal.
///
/// The vault trusts its strategy. An implementation must pay out exactly the
/// requested amount or fail, and must touch the same storage keys no matter how
/// much time has passed: the storage footprint is fixed when a transaction is
/// simulated, a few seconds before it runs.
#[contractclient(name = "StrategyClient")]
pub trait Strategy {
    /// Pulls `amount` tokens from `vault`, which must authorize the call.
    fn deposit(env: Env, vault: Address, amount: i128);
    /// Sends `amount` tokens back to `vault`, which must authorize the call.
    fn withdraw(env: Env, vault: Address, amount: i128);
    /// Tokens `vault` could redeem now, including yield.
    fn balance(env: Env, vault: Address) -> i128;
}
