//! SIMULATED yield source for testnet demos. Not a real investment.
//!
//! Pays simple interest at a fixed, accelerated rate out of a reserve that
//! someone funded beforehand. Yield is only ever credited when the reserve can
//! back it, so reported balances are always redeemable. Each vault can earn at
//! most `max_yield`, so one large test deposit cannot drain the reserve.
#![no_std]
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, Env};

/// Interest rate denominator: `rate` is parts per billion, per second.
const RATE_SCALE: i128 = 1_000_000_000;
const TTL_MIN: u32 = 17_280 * 7;
const TTL_MAX: u32 = 17_280 * 30;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    InsufficientBalance = 2,
}

#[contracttype]
pub enum DataKey {
    Token,
    Rate,
    MaxYield,
    Reserve,
    Position(Address),
}

#[contracttype]
#[derive(Clone)]
pub struct Position {
    pub amount: i128,
    pub earned: i128,
    pub updated_at: u64,
}

#[contract]
pub struct SimStrategy;

#[contractimpl]
impl SimStrategy {
    pub fn __constructor(env: Env, token: Address, rate_ppb_per_second: u32, max_yield: i128) {
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::Rate, &rate_ppb_per_second);
        env.storage().instance().set(&DataKey::MaxYield, &max_yield);
        env.storage().instance().set(&DataKey::Reserve, &0i128);
    }

    /// Adds tokens to the reserve that future yield is paid from.
    pub fn fund(env: Env, from: Address, amount: i128) {
        require_positive(&env, amount);
        from.require_auth();
        token(&env).transfer(&from, env.current_contract_address(), &amount);
        env.storage()
            .instance()
            .set(&DataKey::Reserve, &(reserve(&env) + amount));
    }

    pub fn deposit(env: Env, vault: Address, amount: i128) {
        require_positive(&env, amount);
        vault.require_auth();
        let mut position = settle(&env, &vault);
        // The new money must not earn for the time before it arrived.
        position.updated_at = env.ledger().timestamp();
        token(&env).transfer(&vault, env.current_contract_address(), &amount);
        position.amount += amount;
        save(&env, &vault, &position);
    }

    pub fn withdraw(env: Env, vault: Address, amount: i128) {
        require_positive(&env, amount);
        vault.require_auth();
        let mut position = settle(&env, &vault);
        if position.amount < amount {
            panic_with_error!(&env, Error::InsufficientBalance);
        }
        position.amount -= amount;
        save(&env, &vault, &position);
        token(&env).transfer(&env.current_contract_address(), &vault, &amount);
    }

    /// Settles pending yield and returns the redeemable balance.
    pub fn balance(env: Env, vault: Address) -> i128 {
        settle(&env, &vault).amount
    }

    pub fn reserve(env: Env) -> i128 {
        reserve(&env)
    }

    pub fn rate(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::Rate).unwrap()
    }
}

fn token(env: &Env) -> token::Client<'_> {
    token::Client::new(env, &env.storage().instance().get(&DataKey::Token).unwrap())
}

fn reserve(env: &Env) -> i128 {
    env.storage().instance().get(&DataKey::Reserve).unwrap()
}

fn require_positive(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
}

/// Moves earned yield from the reserve into the vault's position.
fn settle(env: &Env, vault: &Address) -> Position {
    env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
    let now = env.ledger().timestamp();
    let key = DataKey::Position(vault.clone());
    let Some(mut position) = env.storage().persistent().get::<_, Position>(&key) else {
        return Position {
            amount: 0,
            earned: 0,
            updated_at: now,
        };
    };
    let rate: u32 = env.storage().instance().get(&DataKey::Rate).unwrap();
    let elapsed = now.saturating_sub(position.updated_at) as i128;
    let max_yield: i128 = env.storage().instance().get(&DataKey::MaxYield).unwrap();
    let reserve = reserve(env);
    let earned = (position.amount * rate as i128 * elapsed / RATE_SCALE)
        .min(reserve)
        .min(max_yield - position.earned);
    // Keep the old timestamp when rounding yields nothing, so dust is not lost.
    if earned > 0 {
        position.amount += earned;
        position.earned += earned;
        position.updated_at = now;
    }
    // Always write. Whether yield is due depends on the clock, and the storage
    // footprint fixed at simulation must still match when the call executes.
    env.storage().instance().set(&DataKey::Reserve, &(reserve - earned));
    save(env, vault, &position);
    position
}

fn save(env: &Env, vault: &Address, position: &Position) {
    let key = DataKey::Position(vault.clone());
    env.storage().persistent().set(&key, position);
    env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);
}

#[cfg(test)]
mod test;
