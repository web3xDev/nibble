//! Nibble vault: agents spend the yield, never the principal.
//!
//! The owner deposits principal, which is placed in a yield strategy. Yield is
//! split between the platform (`fee_bps`) and the owner's agents by weight. An
//! agent never receives tokens: it can only ask the vault to fund an MPP payment
//! channel, from its own yield credit, to a merchant the owner approved.
#![no_std]
mod types;
pub use types::*;

use interface::{Config, StrategyClient};
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contractimpl, panic_with_error, token, vec,
    xdr::ToXdr,
    Address, BytesN, ContractExecutable, Env, IntoVal, Map, Symbol, Val, Vec,
};
use stellar_access::ownable;
use stellar_contract_utils::pausable;

const BPS: i128 = 10_000;
const MAX_FEE_BPS: u32 = 2_000;
/// Yield is split only once this much is pending. Anyone can call `accrue`, and
/// splitting a few stroops at a time would round every agent's share to zero.
const MIN_SPLIT: i128 = 10_000;
/// Strategies round each withdrawal in their own favor by a stroop or two. A
/// spend must leave this much above the principal to cover its own rounding.
const ROUNDING_MARGIN: i128 = 10;
/// Yield kept out of the split so that the margin is there after many
/// withdrawals. New yield refills it first.
const ROUNDING_RESERVE: i128 = 100;
/// About a week. A longer wait would make a one-sided close useless.
const MAX_REFUND_WAIT: u32 = 17_280 * 7;
/// Smallest share an agent can have, except for none at all. Below 1%, rounding
/// would eat a visible part of it when yield is distributed often.
const MIN_WEIGHT_BPS: u32 = 100;
const MAX_AGENTS: u32 = 20;
const MAX_MERCHANTS: u32 = 10;
const SECONDS_PER_DAY: u64 = 86_400;
const TTL_MIN: u32 = 17_280 * 7;
const TTL_MAX: u32 = 17_280 * 30;

/// The parts of Stellar's one-way-channel contract the vault calls.
#[contractclient(name = "ChannelClient")]
pub trait OneWayChannel {
    fn balance(env: Env) -> i128;
    fn withdrawn(env: Env) -> i128;
    fn close_start(env: Env);
    fn refund(env: Env);
}

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    pub fn __constructor(env: Env, owner: Address, config: Config) {
        if config.fee_bps > MAX_FEE_BPS || config.refund_wait == 0 || config.refund_wait > MAX_REFUND_WAIT {
            panic_with_error!(&env, Error::InvalidConfig);
        }
        ownable::set_owner(&env, &owner);
        env.storage().instance().set(&DataKey::Config, &config);
        env.storage().instance().set(&DataKey::State, &State::default());
        env.storage()
            .instance()
            .set(&DataKey::Agents, &Map::<Address, Agent>::new(&env));
    }

    // ---- Owner: money ----

    pub fn deposit(env: Env, amount: i128) {
        require_positive(&env, amount);
        let owner = ownable::enforce_owner_auth(&env);
        let mut ctx = Ledger::load(&env);

        let vault = env.current_contract_address();
        let Config { token, strategy, .. } = ctx.config.clone();
        token::Client::new(&env, &token).transfer(&owner, &vault, &amount);
        // The strategy pulls the tokens, so approve exactly that transfer.
        authorize(
            &env,
            &token,
            "transfer",
            (vault.clone(), strategy.clone(), amount).into_val(&env),
        );
        StrategyClient::new(&env, &strategy).deposit(&vault, &amount);

        ctx.state.principal += amount;
        ctx.save();
        Deposited {
            amount,
            principal: ctx.state.principal,
        }
        .publish(&env);
    }

    /// Returns principal to the owner. If the strategy lost money, the loss is
    /// shared pro rata over the principal being withdrawn.
    pub fn withdraw(env: Env, amount: i128) -> i128 {
        require_positive(&env, amount);
        let owner = ownable::enforce_owner_auth(&env);
        let mut ctx = Ledger::load(&env);
        let assets = ctx.accrue();
        if amount > ctx.state.principal {
            panic_with_error!(&env, Error::InsufficientPrincipal);
        }
        let paid = if assets >= ctx.state.principal {
            amount
        } else {
            amount * assets / ctx.state.principal
        };
        ctx.state.principal -= amount;
        ctx.pay(&owner, paid);
        ctx.save();
        Withdrawn {
            amount,
            paid,
            principal: ctx.state.principal,
        }
        .publish(&env);
        paid
    }

    /// Pays the owner yield that is not assigned to any agent.
    pub fn claim_unallocated(env: Env, amount: i128) {
        require_positive(&env, amount);
        let owner = ownable::enforce_owner_auth(&env);
        let mut ctx = Ledger::load(&env);
        let assets = ctx.accrue();
        if amount > ctx.state.unallocated {
            panic_with_error!(&env, Error::InsufficientCredit);
        }
        ctx.require_principal_covered(assets - amount);
        ctx.state.unallocated -= amount;
        ctx.pay(&owner, amount);
        ctx.save();
    }

    // ---- Owner: agents ----

    pub fn add_agent(
        env: Env,
        agent: Address,
        key: BytesN<32>,
        weight_bps: u32,
        daily_limit: i128,
        merchants: Vec<Address>,
    ) {
        ownable::enforce_owner_auth(&env);
        let mut ctx = Ledger::load(&env);
        ctx.accrue();
        if ctx.agents.contains_key(agent.clone()) {
            panic_with_error!(&env, Error::AgentExists);
        }
        if ctx.agents.len() >= MAX_AGENTS {
            panic_with_error!(&env, Error::TooMany);
        }
        let record = Agent {
            key,
            weight_bps,
            credit: 0,
            daily_limit,
            day: 0,
            day_funded: 0,
            active: true,
            merchants,
            open_channels: 0,
        };
        ctx.put_agent(&agent, record);
        ctx.save();
        AgentUpdated { agent }.publish(&env);
    }

    /// Changes an agent's rules. Its credit and today's usage are kept.
    pub fn update_agent(
        env: Env,
        agent: Address,
        weight_bps: u32,
        daily_limit: i128,
        merchants: Vec<Address>,
        active: bool,
    ) {
        ownable::enforce_owner_auth(&env);
        let mut ctx = Ledger::load(&env);
        ctx.accrue();
        let record = Agent {
            weight_bps,
            daily_limit,
            merchants,
            active,
            ..ctx.agent(&agent)
        };
        ctx.put_agent(&agent, record);
        ctx.save();
        AgentUpdated { agent }.publish(&env);
    }

    /// Removes an agent. Its unspent credit goes back to the owner.
    pub fn remove_agent(env: Env, agent: Address) {
        ownable::enforce_owner_auth(&env);
        let mut ctx = Ledger::load(&env);
        ctx.accrue();
        let record = ctx.agent(&agent);
        if record.open_channels > 0 {
            panic_with_error!(&env, Error::AgentHasOpenChannels);
        }
        ctx.state.unallocated += record.credit;
        ctx.agents.remove(agent.clone());
        ctx.save();
        AgentRemoved { agent }.publish(&env);
    }

    /// Emergency stop for new spending. Withdrawals and channel closing stay
    /// available. Funds already in a channel can still be spent there.
    pub fn pause(env: Env) {
        ownable::enforce_owner_auth(&env);
        pausable::pause(&env);
    }

    pub fn unpause(env: Env) {
        ownable::enforce_owner_auth(&env);
        pausable::unpause(&env);
    }

    // ---- Agent ----

    /// Opens an MPP payment channel to an approved merchant, funded only from
    /// the agent's yield credit. Returns the channel address.
    pub fn open_channel(env: Env, agent: Address, merchant: Address, amount: i128, salt: BytesN<32>) -> Address {
        agent.require_auth();
        let mut ctx = Ledger::load(&env);
        let mut record = ctx.agent(&agent);
        if !record.merchants.contains(&merchant) {
            panic_with_error!(&env, Error::MerchantNotAllowed);
        }
        let open_key = DataKey::OpenChannel(agent.clone(), merchant.clone());
        if env.storage().persistent().has(&open_key) {
            panic_with_error!(&env, Error::ChannelExists);
        }
        record = ctx.spend(&agent, amount);
        record.open_channels += 1;

        let salt = env.crypto().sha256(&(agent.clone(), salt).to_xdr(&env)).into();
        let channel = deploy_channel(&env, &ctx.config, salt, &record.key, &merchant);
        ctx.agents.set(agent.clone(), record);
        ctx.pay(&channel, amount);
        ctx.save();

        put(&env, &open_key, &channel);
        put(
            &env,
            &DataKey::Channel(channel.clone()),
            &Channel {
                agent: agent.clone(),
                merchant: merchant.clone(),
                funded: amount,
                closing: false,
            },
        );
        ChannelOpened {
            agent,
            merchant,
            channel: channel.clone(),
            amount,
        }
        .publish(&env);
        channel
    }

    /// Adds yield credit to an open channel, under the same rules as opening.
    pub fn top_up(env: Env, channel: Address, amount: i128) {
        let mut record = channel_record(&env, &channel);
        record.agent.require_auth();
        if record.closing {
            panic_with_error!(&env, Error::ChannelClosing);
        }
        let mut ctx = Ledger::load(&env);
        let agent = ctx.spend(&record.agent, amount);
        if !agent.merchants.contains(&record.merchant) {
            panic_with_error!(&env, Error::MerchantNotAllowed);
        }
        ctx.agents.set(record.agent.clone(), agent);
        ctx.pay(&channel, amount);
        ctx.save();
        record.funded += amount;
        put(&env, &DataKey::Channel(channel.clone()), &record);
        ChannelToppedUp {
            agent: record.agent,
            channel,
            amount,
        }
        .publish(&env);
    }

    /// Starts a one-sided close, for when a merchant stops responding. The
    /// merchant can still collect what was signed during the waiting period.
    pub fn close_start(env: Env, caller: Address, channel: Address) {
        caller.require_auth();
        let mut record = channel_record(&env, &channel);
        if caller != record.agent && Some(&caller) != ownable::get_owner(&env).as_ref() {
            panic_with_error!(&env, Error::Unauthorized);
        }
        // A repeat call would restart the channel's waiting period.
        if record.closing {
            panic_with_error!(&env, Error::ChannelClosing);
        }
        ChannelClient::new(&env, &channel).close_start();
        record.closing = true;
        put(&env, &DataKey::Channel(channel), &record);
    }

    // ---- Anyone ----

    /// Recognises new yield and splits it between the platform and the agents.
    pub fn accrue(env: Env) {
        let mut ctx = Ledger::load(&env);
        ctx.accrue();
        ctx.save();
    }

    /// Finishes a closed channel and returns unspent yield to its agent.
    pub fn reconcile(env: Env, channel: Address) -> i128 {
        let record = channel_record(&env, &channel);
        let client = ChannelClient::new(&env, &channel);
        // A merchant's close refunds the vault already. Otherwise collect the
        // refund, which the channel only allows once it is closed.
        if client.balance() > 0 && !matches!(client.try_refund(), Ok(Ok(()))) {
            panic_with_error!(&env, Error::ChannelStillOpen);
        }
        // Tokens a stranger sent to the channel are not the agent's credit.
        let returned = (record.funded - client.withdrawn()).max(0);

        let mut ctx = Ledger::load(&env);
        let mut agent = ctx.agent(&record.agent);
        agent.credit += returned;
        agent.open_channels -= 1;
        ctx.agents.set(record.agent.clone(), agent);
        ctx.state.cash += returned;
        ctx.save();

        env.storage().persistent().remove(&DataKey::Channel(channel.clone()));
        env.storage()
            .persistent()
            .remove(&DataKey::OpenChannel(record.agent.clone(), record.merchant));
        ChannelReconciled {
            agent: record.agent,
            channel,
            spent: record.funded - returned,
            returned,
        }
        .publish(&env);
        returned
    }

    /// Sends the accumulated platform share to the fixed platform address.
    pub fn claim_fee(env: Env) -> i128 {
        let mut ctx = Ledger::load(&env);
        let assets = ctx.accrue();
        let amount = ctx.state.fee_credit;
        if amount > 0 {
            ctx.require_principal_covered(assets - amount);
            ctx.state.fee_credit = 0;
            let platform = ctx.config.platform.clone();
            ctx.pay(&platform, amount);
        }
        ctx.save();
        amount
    }

    // ---- Reads ----

    pub fn get_config(env: Env) -> Config {
        env.storage().instance().get(&DataKey::Config).unwrap()
    }

    pub fn get_owner(env: Env) -> Address {
        ownable::get_owner(&env).unwrap()
    }

    pub fn is_paused(env: Env) -> bool {
        pausable::paused(&env)
    }

    /// State including yield earned up to now. Meant to be simulated.
    pub fn get_state(env: Env) -> State {
        let mut ctx = Ledger::load(&env);
        ctx.accrue();
        ctx.state
    }

    /// Agents with credit up to now. Meant to be simulated.
    pub fn get_agents(env: Env) -> Map<Address, Agent> {
        let mut ctx = Ledger::load(&env);
        ctx.accrue();
        ctx.agents
    }

    pub fn get_channel(env: Env, channel: Address) -> Channel {
        channel_record(&env, &channel)
    }

    pub fn find_channel(env: Env, agent: Address, merchant: Address) -> Option<Address> {
        env.storage().persistent().get(&DataKey::OpenChannel(agent, merchant))
    }
}

/// Working copy of the vault's books for one call.
struct Ledger<'a> {
    env: &'a Env,
    config: Config,
    state: State,
    agents: Map<Address, Agent>,
}

impl<'a> Ledger<'a> {
    fn load(env: &'a Env) -> Self {
        env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
        Ledger {
            env,
            config: env.storage().instance().get(&DataKey::Config).unwrap(),
            state: env.storage().instance().get(&DataKey::State).unwrap(),
            agents: env.storage().instance().get(&DataKey::Agents).unwrap(),
        }
    }

    fn save(&self) {
        self.env.storage().instance().set(&DataKey::State, &self.state);
        self.env.storage().instance().set(&DataKey::Agents, &self.agents);
    }

    fn agent(&self, agent: &Address) -> Agent {
        self.agents
            .get(agent.clone())
            .unwrap_or_else(|| panic_with_error!(self.env, Error::AgentNotFound))
    }

    fn put_agent(&mut self, address: &Address, agent: Agent) {
        if agent.daily_limit < 0 {
            panic_with_error!(self.env, Error::InvalidAmount);
        }
        if agent.weight_bps != 0 && agent.weight_bps < MIN_WEIGHT_BPS {
            panic_with_error!(self.env, Error::InvalidAmount);
        }
        if agent.merchants.len() > MAX_MERCHANTS {
            panic_with_error!(self.env, Error::TooMany);
        }
        self.agents.set(address.clone(), agent);
        // Summed as u64 so that huge weights cannot wrap around the check.
        let total: u64 = self.agents.values().iter().map(|a| a.weight_bps as u64).sum();
        if total > BPS as u64 {
            panic_with_error!(self.env, Error::WeightOverflow);
        }
    }

    /// Distributes yield earned since the last call. Returns total assets.
    fn accrue(&mut self) -> i128 {
        let vault = self.env.current_contract_address();
        let assets = StrategyClient::new(self.env, &self.config.strategy).balance(&vault) + self.state.cash;
        let credits: i128 = self.agents.values().iter().map(|a| a.credit).sum();
        let owed = self.state.principal + credits + self.state.unallocated + self.state.fee_credit;
        let gross = assets - owed - ROUNDING_RESERVE;
        // Negative after a loss: earnings refill the hole before being paid out.
        if gross < MIN_SPLIT {
            return assets;
        }
        let fee = gross * self.config.fee_bps as i128 / BPS;
        let net = gross - fee;
        let mut rest = net;
        for (address, mut agent) in self.agents.iter() {
            let share = net * agent.weight_bps as i128 / BPS;
            agent.credit += share;
            rest -= share;
            self.agents.set(address, agent);
        }
        self.state.unallocated += rest;
        self.state.fee_credit += fee;
        self.state.total_yield += gross;
        Accrued { gross, fee }.publish(self.env);
        assets
    }

    /// Applies every spending rule and deducts `amount` from the agent's credit.
    fn spend(&mut self, address: &Address, amount: i128) -> Agent {
        pausable::when_not_paused(self.env);
        require_positive(self.env, amount);
        let assets = self.accrue();
        let mut agent = self.agent(address);
        if !agent.active {
            panic_with_error!(self.env, Error::AgentNotActive);
        }
        if amount > agent.credit {
            panic_with_error!(self.env, Error::InsufficientCredit);
        }
        let today = self.env.ledger().timestamp() / SECONDS_PER_DAY;
        if agent.day != today {
            agent.day = today;
            agent.day_funded = 0;
        }
        agent.day_funded += amount;
        if agent.day_funded > agent.daily_limit {
            panic_with_error!(self.env, Error::DailyLimitExceeded);
        }
        self.require_principal_covered(assets - amount);
        agent.credit -= amount;
        agent
    }

    fn require_principal_covered(&self, assets_after: i128) {
        if assets_after < self.state.principal + ROUNDING_MARGIN {
            panic_with_error!(self.env, Error::PrincipalProtected);
        }
    }

    /// Sends tokens out, redeeming from the strategy when cash is short.
    fn pay(&mut self, to: &Address, amount: i128) {
        if amount == 0 {
            return;
        }
        let vault = self.env.current_contract_address();
        if self.state.cash < amount {
            let missing = amount - self.state.cash;
            StrategyClient::new(self.env, &self.config.strategy).withdraw(&vault, &missing);
            self.state.cash += missing;
        }
        self.state.cash -= amount;
        token::Client::new(self.env, &self.config.token).transfer(&vault, to, &amount);
    }
}

fn channel_record(env: &Env, channel: &Address) -> Channel {
    env.storage()
        .persistent()
        .get(&DataKey::Channel(channel.clone()))
        .unwrap_or_else(|| panic_with_error!(env, Error::ChannelNotFound))
}

fn put<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &V) {
    env.storage().persistent().set(key, value);
    env.storage().persistent().extend_ttl(key, TTL_MIN, TTL_MAX);
}

fn require_positive(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
}

/// Lets the next contract call make one specific nested call as this vault.
fn authorize(env: &Env, contract: &Address, function: &str, args: Vec<Val>) {
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext {
                contract: contract.clone(),
                fn_name: Symbol::new(env, function),
                args,
            },
            sub_invocations: vec![env],
        }),
    ]);
}

/// Deploys an empty channel with the vault as funder and the agent as signer.
/// The caller funds it with a plain transfer, which the channel supports.
fn deploy_channel(env: &Env, config: &Config, salt: BytesN<32>, key: &BytesN<32>, merchant: &Address) -> Address {
    let deployer = env.deployer().with_current_contract(salt);
    let args = (
        config.token.clone(),
        env.current_contract_address(),
        key.clone(),
        merchant.clone(),
        0i128,
        config.refund_wait,
    );
    // The channel constructor requires the funder's authorization.
    authorize(
        env,
        &deployer.deployed_address(),
        "__constructor",
        args.clone().into_val(env),
    );
    deployer.deploy_contract(ContractExecutable::Wasm(config.channel_wasm.clone()), args)
}

#[cfg(test)]
extern crate std;
#[cfg(test)]
mod test;
