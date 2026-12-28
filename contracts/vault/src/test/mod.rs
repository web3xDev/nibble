//! Every call runs with real authorization: `World::call` signs exactly one
//! invocation as one address, so a missing `require_auth` cannot go unnoticed.
mod access;
mod accounting;
mod channels;
mod fuzz;
mod isolation;
mod loss;
mod spending;

use crate::*;
use ed25519_dalek::{Signer, SigningKey};
use interface::Config;
use sim_strategy::{SimStrategy, SimStrategyClient};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::TokenClient,
    TryFromVal, Val,
};

mod channel_wasm {
    soroban_sdk::contractimport!(file = "../../vendor/channel.wasm");
}

pub const ONE: i128 = 10_000_000;
pub const PRINCIPAL: i128 = 1_000 * ONE;
pub const DAY: u64 = 86_400;
pub const WAIT: u32 = 60;
/// Yield the vault holds back to absorb rounding by the strategy.
pub const RESERVE: i128 = 100;
/// 0.001% per second: 1,000 tokens earn 0.01 per second.
const RATE: u32 = 10_000;

/// Contract error codes from Nibble, OpenZeppelin, or the token, else `HOST`.
pub type Outcome<T = ()> = Result<T, u32>;
/// Rejected by the host itself, for example for a missing signature.
pub const HOST: u32 = u32::MAX;
pub const PAUSED: u32 = 1000;

pub fn code(error: Error) -> u32 {
    error as u32
}

pub struct Actor {
    pub address: Address,
    pub signer: SigningKey,
}

impl Actor {
    pub fn key(&self, env: &Env) -> BytesN<32> {
        BytesN::from_array(env, &self.signer.verifying_key().to_bytes())
    }
}

/// Everything an attacker could try to change.
#[derive(Clone, Debug, PartialEq)]
pub struct Snapshot {
    state: State,
    agents: Map<Address, Agent>,
    balances: std::vec::Vec<i128>,
}

pub struct World {
    pub env: Env,
    pub token: Address,
    pub strategy: Address,
    pub vault: Address,
    pub owner: Address,
    pub platform: Address,
    pub stranger: Address,
    pub shop: Address,
    pub other_shop: Address,
    pub alice: Actor,
    pub bob: Actor,
    issuer: Address,
}

impl World {
    /// A funded vault with two agents: alice gets 60% of the yield, bob 40%.
    /// Only `shop` is approved.
    pub fn new() -> Self {
        let world = Self::with_strategy(|env, token| env.register(SimStrategy, (token, RATE, i128::MAX)));
        world.mint(&world.owner, 1_000_000 * ONE);
        world
            .call::<()>(
                &world.owner,
                &world.strategy,
                "fund",
                (&world.owner, 100_000 * ONE).into_val(&world.env),
                &[(
                    &world.token,
                    "transfer",
                    (&world.owner, &world.strategy, 100_000 * ONE).into_val(&world.env),
                )],
            )
            .unwrap();
        world.deposit(PRINCIPAL).unwrap();
        world.add(&world.alice, 6_000).unwrap();
        world.add(&world.bob, 4_000).unwrap();
        world
    }

    pub fn with_strategy(register: impl FnOnce(&Env, &Address) -> Address) -> Self {
        let env = Env::default();
        env.cost_estimate().budget().reset_unlimited();
        env.ledger().with_mut(|l| {
            l.timestamp = 100 * DAY;
            l.sequence_number = 1_000;
            l.min_persistent_entry_ttl = 10_000_000;
            l.max_entry_ttl = 20_000_000;
        });
        let issuer = Address::generate(&env);
        let token = env.register_stellar_asset_contract_v2(issuer.clone()).address();
        let strategy = register(&env, &token);
        let owner = Address::generate(&env);
        let platform = Address::generate(&env);
        let config = Config {
            token: token.clone(),
            strategy: strategy.clone(),
            channel_wasm: env.deployer().upload_contract_wasm(channel_wasm::WASM),
            refund_wait: WAIT,
            platform: platform.clone(),
            fee_bps: 500,
        };
        let actor = |seed: u8| Actor {
            address: Address::generate(&env),
            signer: SigningKey::from_bytes(&[seed; 32]),
        };
        World {
            vault: env.register(Vault, (&owner, config)),
            stranger: Address::generate(&env),
            shop: Address::generate(&env),
            other_shop: Address::generate(&env),
            alice: actor(1),
            bob: actor(2),
            token,
            strategy,
            owner,
            platform,
            issuer,
            env,
        }
    }

    /// Calls `contract` with only `signer`'s authorization, for only this
    /// invocation and the listed nested ones.
    pub fn call<T: TryFromVal<Env, Val>>(
        &self,
        signer: &Address,
        contract: &Address,
        function: &str,
        args: Vec<Val>,
        nested: &[(&Address, &str, Vec<Val>)],
    ) -> Outcome<T> {
        let nested: std::vec::Vec<_> = nested
            .iter()
            .map(|(contract, fn_name, args)| MockAuthInvoke {
                contract,
                fn_name,
                args: args.clone(),
                sub_invokes: &[],
            })
            .collect();
        let invoke = MockAuthInvoke {
            contract,
            fn_name: function,
            args: args.clone(),
            sub_invokes: &nested,
        };
        self.env.mock_auths(&[MockAuth {
            address: signer,
            invoke: &invoke,
        }]);
        self.invoke(contract, function, args)
    }

    /// Calls `contract` with nobody's authorization.
    pub fn unsigned<T: TryFromVal<Env, Val>>(&self, contract: &Address, function: &str, args: Vec<Val>) -> Outcome<T> {
        self.env.set_auths(&[]);
        self.invoke(contract, function, args)
    }

    fn invoke<T: TryFromVal<Env, Val>>(&self, contract: &Address, function: &str, args: Vec<Val>) -> Outcome<T> {
        let result =
            self.env
                .try_invoke_contract::<T, soroban_sdk::Error>(contract, &Symbol::new(&self.env, function), args);
        self.env.set_auths(&[]);
        match result {
            Ok(value) => Ok(value.expect("unexpected return type")),
            Err(Ok(e)) if e.is_type(soroban_sdk::xdr::ScErrorType::Contract) => Err(e.get_code()),
            Err(_) => Err(HOST),
        }
    }

    pub fn args<A: IntoVal<Env, Vec<Val>>>(&self, args: A) -> Vec<Val> {
        args.into_val(&self.env)
    }

    /// Asserts that `attack` fails with `expected` and changes nothing.
    pub fn assert_blocked<T: core::fmt::Debug>(&self, expected: u32, attack: impl FnOnce() -> Outcome<T>) {
        let before = self.snapshot();
        assert_eq!(attack().expect_err("the attack succeeded"), expected);
        assert_eq!(self.snapshot(), before, "a rejected call changed something");
    }

    pub fn snapshot(&self) -> Snapshot {
        let holders = [
            &self.vault,
            &self.strategy,
            &self.owner,
            &self.platform,
            &self.stranger,
            &self.shop,
            &self.other_shop,
            &self.alice.address,
            &self.bob.address,
        ];
        Snapshot {
            state: self.state(),
            agents: self.client().get_agents(),
            balances: holders.iter().map(|a| self.balance(a)).collect(),
        }
    }

    pub fn client(&self) -> VaultClient<'_> {
        VaultClient::new(&self.env, &self.vault)
    }

    pub fn state(&self) -> State {
        self.client().get_state()
    }

    pub fn agent(&self, actor: &Actor) -> Agent {
        self.client().get_agents().get(actor.address.clone()).unwrap()
    }

    pub fn credit(&self, actor: &Actor) -> i128 {
        self.agent(actor).credit
    }

    pub fn balance(&self, address: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(address)
    }

    /// What the vault owns outside of payment channels.
    pub fn assets(&self) -> i128 {
        SimStrategyClient::new(&self.env, &self.strategy).balance(&self.vault) + self.state().cash
    }

    pub fn mint(&self, to: &Address, amount: i128) {
        self.call::<()>(&self.issuer, &self.token, "mint", self.args((to, amount)), &[])
            .unwrap();
    }

    pub fn transfer(&self, from: &Address, to: &Address, amount: i128) -> Outcome {
        self.call(from, &self.token, "transfer", self.args((from, to, amount)), &[])
    }

    pub fn sleep(&self, seconds: u64) {
        self.env.ledger().with_mut(|l| {
            l.timestamp += seconds;
            l.sequence_number += (seconds / 5) as u32;
        });
    }

    /// Waits for yield, but stays within the same UTC day.
    pub fn earn(&self) {
        self.sleep(10_000);
        self.client().accrue();
    }

    // ---- Vault calls, signed by the right party ----

    pub fn deposit(&self, amount: i128) -> Outcome {
        let nested = (&self.token, "transfer", self.args((&self.owner, &self.vault, amount)));
        self.call(&self.owner, &self.vault, "deposit", self.args((amount,)), &[nested])
    }

    pub fn as_owner<T: TryFromVal<Env, Val>>(&self, function: &str, args: Vec<Val>) -> Outcome<T> {
        self.call(&self.owner, &self.vault, function, args, &[])
    }

    pub fn withdraw(&self, amount: i128) -> Outcome<i128> {
        self.as_owner("withdraw", self.args((amount,)))
    }

    pub fn add(&self, actor: &Actor, weight: u32) -> Outcome {
        let shops = vec![&self.env, self.shop.clone()];
        self.as_owner(
            "add_agent",
            self.args((&actor.address, actor.key(&self.env), weight, 100 * ONE, shops)),
        )
    }

    pub fn update(&self, actor: &Actor, weight: u32, limit: i128, shops: &[&Address], active: bool) -> Outcome {
        let mut list = Vec::new(&self.env);
        for shop in shops {
            list.push_back((*shop).clone());
        }
        self.as_owner("update_agent", self.args((&actor.address, weight, limit, list, active)))
    }

    pub fn open(&self, actor: &Actor, shop: &Address, amount: i128, salt: u8) -> Outcome<Address> {
        self.open_as(&actor.address, actor, shop, amount, salt)
    }

    pub fn open_as(&self, signer: &Address, actor: &Actor, shop: &Address, amount: i128, salt: u8) -> Outcome<Address> {
        let salt = BytesN::from_array(&self.env, &[salt; 32]);
        self.call(
            signer,
            &self.vault,
            "open_channel",
            self.args((&actor.address, shop, amount, salt)),
            &[],
        )
    }

    pub fn top_up(&self, signer: &Address, channel: &Address, amount: i128) -> Outcome {
        self.call(signer, &self.vault, "top_up", self.args((channel, amount)), &[])
    }

    pub fn close_start(&self, signer: &Address, caller: &Address, channel: &Address) -> Outcome {
        self.call(signer, &self.vault, "close_start", self.args((caller, channel)), &[])
    }

    pub fn reconcile(&self, channel: &Address) -> Outcome<i128> {
        self.unsigned(&self.vault, "reconcile", self.args((channel,)))
    }

    // ---- Channel calls, made by the shop ----

    pub fn sign(&self, actor: &Actor, channel: &Address, amount: i128) -> BytesN<64> {
        let payload = channel_wasm::Client::new(&self.env, channel).prepare_commitment(&amount);
        let bytes: std::vec::Vec<u8> = payload.iter().collect();
        BytesN::from_array(&self.env, &actor.signer.sign(&bytes).to_bytes())
    }

    pub fn collect(
        &self,
        function: &str,
        shop: &Address,
        channel: &Address,
        amount: i128,
        sig: &BytesN<64>,
    ) -> Outcome {
        self.call(shop, channel, function, self.args((amount, sig)), &[])
    }

    pub fn close(&self, actor: &Actor, channel: &Address, amount: i128) -> Outcome {
        self.collect("close", &self.shop, channel, amount, &self.sign(actor, channel, amount))
    }
}
