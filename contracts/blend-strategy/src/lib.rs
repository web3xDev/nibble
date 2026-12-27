//! Lends vault principal to a Blend v2 pool, where borrowers pay the yield.
//!
//! The pool sees one position, held by this contract. Each vault's share of it
//! is recorded in bTokens, the pool's interest-bearing unit. BLND emissions are
//! not claimed.
#![no_std]
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error, token, vec, Address, Env,
    IntoVal, Map, Symbol, Vec,
};

/// Fixed-point denominator of Blend's `b_rate`.
const RATE_SCALE: i128 = 1_000_000_000_000;
// Blend request types. Plain supply is never used as loan collateral.
const SUPPLY: u32 = 0;
const WITHDRAW: u32 = 1;
const TTL_MIN: u32 = 17_280 * 7;
const TTL_MAX: u32 = 17_280 * 30;

#[contracttype]
#[derive(Clone)]
pub struct Request {
    pub address: Address,
    pub amount: i128,
    pub request_type: u32,
}
#[contracttype]
#[derive(Clone)]
pub struct Positions {
    pub collateral: Map<u32, i128>,
    pub liabilities: Map<u32, i128>,
    pub supply: Map<u32, i128>,
}
#[contracttype]
#[derive(Clone)]
pub struct ReserveConfig {
    pub c_factor: u32,
    pub decimals: u32,
    pub enabled: bool,
    pub index: u32,
    pub l_factor: u32,
    pub max_util: u32,
    pub r_base: u32,
    pub r_one: u32,
    pub r_three: u32,
    pub r_two: u32,
    pub reactivity: u32,
    pub supply_cap: i128,
    pub util: u32,
}
#[contracttype]
#[derive(Clone)]
pub struct ReserveData {
    pub b_rate: i128,
    pub b_supply: i128,
    pub backstop_credit: i128,
    pub d_rate: i128,
    pub d_supply: i128,
    pub ir_mod: i128,
    pub last_time: u64,
}
#[contracttype]
#[derive(Clone)]
pub struct Reserve {
    pub asset: Address,
    pub config: ReserveConfig,
    pub data: ReserveData,
    pub scalar: i128,
}

#[contractclient(name = "PoolClient")]
pub trait Pool {
    fn submit(env: Env, from: Address, spender: Address, to: Address, requests: Vec<Request>) -> Positions;
    fn get_reserve(env: Env, asset: Address) -> Reserve;
    fn get_positions(env: Env, address: Address) -> Positions;
}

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
    Pool,
    Index,
    Shares(Address),
}

#[contract]
pub struct BlendStrategy;

#[contractimpl]
impl BlendStrategy {
    pub fn __constructor(env: Env, token: Address, pool: Address) {
        let index = PoolClient::new(&env, &pool).get_reserve(&token).config.index;
        let s = env.storage().instance();
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::Pool, &pool);
        s.set(&DataKey::Index, &index);
    }

    pub fn deposit(env: Env, vault: Address, amount: i128) {
        require_positive(&env, amount);
        vault.require_auth();
        let (me, token, pool) = (
            env.current_contract_address(),
            get(&env, DataKey::Token),
            get(&env, DataKey::Pool),
        );
        token::Client::new(&env, &token).transfer(&vault, &me, &amount);
        // Read first: the authorization below only covers the very next call.
        let before = pool_shares(&env);
        env.authorize_as_current_contract(vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: token.clone(),
                    fn_name: Symbol::new(&env, "transfer"),
                    args: (me.clone(), pool.clone(), amount).into_val(&env),
                },
                sub_invocations: vec![&env],
            }),
        ]);
        submit(&env, &me, SUPPLY, amount);
        save(&env, &vault, shares(&env, &vault) + pool_shares(&env) - before);
    }

    pub fn withdraw(env: Env, vault: Address, amount: i128) {
        require_positive(&env, amount);
        vault.require_auth();
        let token = token::Client::new(&env, &get(&env, DataKey::Token));
        let held = token.balance(&vault);
        let before = pool_shares(&env);
        submit(&env, &vault, WITHDRAW, amount);
        // Blend rounds the burn up and silently pays less when the position is too
        // small, so check both the shares and the tokens that arrived.
        if token.balance(&vault) - held != amount {
            panic_with_error!(&env, Error::InsufficientBalance);
        }
        let left = shares(&env, &vault) - (before - pool_shares(&env));
        if left < 0 {
            panic_with_error!(&env, Error::InsufficientBalance);
        }
        save(&env, &vault, left);
    }

    pub fn balance(env: Env, vault: Address) -> i128 {
        let reserve = PoolClient::new(&env, &get(&env, DataKey::Pool)).get_reserve(&get(&env, DataKey::Token));
        shares(&env, &vault) * reserve.data.b_rate / RATE_SCALE
    }
}

fn get(env: &Env, key: DataKey) -> Address {
    env.storage().instance().get(&key).unwrap()
}
fn require_positive(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
}
fn shares(env: &Env, vault: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&DataKey::Shares(vault.clone()))
        .unwrap_or(0)
}
fn save(env: &Env, vault: &Address, amount: i128) {
    let key = DataKey::Shares(vault.clone());
    env.storage().persistent().set(&key, &amount);
    env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);
    env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
}
fn pool_shares(env: &Env) -> i128 {
    let index: u32 = env.storage().instance().get(&DataKey::Index).unwrap();
    PoolClient::new(env, &get(env, DataKey::Pool))
        .get_positions(&env.current_contract_address())
        .supply
        .get(index)
        .unwrap_or(0)
}
fn submit(env: &Env, to: &Address, request_type: u32, amount: i128) {
    let me = env.current_contract_address();
    PoolClient::new(env, &get(env, DataKey::Pool)).submit(
        &me,
        &me,
        to,
        &vec![
            env,
            Request {
                address: get(env, DataKey::Token),
                amount,
                request_type,
            },
        ],
    );
}

#[cfg(test)]
mod test;
