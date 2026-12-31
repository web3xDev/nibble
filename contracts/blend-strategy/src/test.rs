use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
};

/// Blend's documented `b_rate` denominator, on purpose not taken from the adapter.
const SCALE: i128 = 1_000_000_000_000;

/// Stands in for a Blend pool. It copies the behavior the adapter depends on:
/// rounding in the pool's favor, and silently capping a withdrawal at the
/// position's size. The real pool is exercised on testnet.
#[contract]
pub struct FakePool;

#[contractimpl]
impl FakePool {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&0u32, &token);
        env.storage().instance().set(&1u32, &SCALE);
    }

    pub fn set_rate(env: Env, rate: i128) {
        env.storage().instance().set(&1u32, &rate);
    }

    pub fn submit(env: Env, from: Address, spender: Address, to: Address, requests: Vec<Request>) -> Positions {
        from.require_auth();
        spender.require_auth();
        let token = token::Client::new(&env, &env.storage().instance().get(&0u32).unwrap());
        let rate: i128 = env.storage().instance().get(&1u32).unwrap();
        let mut held: i128 = env.storage().persistent().get(&from).unwrap_or(0);
        let pool = env.current_contract_address();
        for request in requests.iter() {
            // Blend's own numbers, on purpose not taken from the adapter.
            match request.request_type {
                0 => {
                    token.transfer(&spender, &pool, &request.amount);
                    held += request.amount * SCALE / rate;
                }
                1 => {
                    let burn = (request.amount * SCALE + rate - 1) / rate;
                    if burn > held {
                        token.transfer(&pool, &to, &(held * rate / SCALE));
                        held = 0;
                    } else {
                        token.transfer(&pool, &to, &request.amount);
                        held -= burn;
                    }
                }
                other => panic!("request type {other} is not plain supply"),
            }
        }
        env.storage().persistent().set(&from, &held);
        Self::get_positions(env, from)
    }

    pub fn get_positions(env: Env, address: Address) -> Positions {
        let held: i128 = env.storage().persistent().get(&address).unwrap_or(0);
        Positions {
            collateral: Map::new(&env),
            liabilities: Map::new(&env),
            supply: Map::from_array(&env, [(3, held)]),
        }
    }

    pub fn get_reserve(env: Env, asset: Address) -> Reserve {
        let config = ReserveConfig {
            c_factor: 0,
            decimals: 7,
            enabled: true,
            index: 3,
            l_factor: 0,
            max_util: 0,
            r_base: 0,
            r_one: 0,
            r_three: 0,
            r_two: 0,
            reactivity: 0,
            supply_cap: 0,
            util: 0,
        };
        let b_rate = env.storage().instance().get(&1u32).unwrap();
        let data = ReserveData {
            b_rate,
            b_supply: 0,
            backstop_credit: 0,
            d_rate: 0,
            d_supply: 0,
            ir_mod: 0,
            last_time: 0,
        };
        Reserve {
            asset,
            config,
            data,
            scalar: 0,
        }
    }
}

struct World {
    env: Env,
    token: Address,
    pool: Address,
    strategy: Address,
}

fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    let token = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let pool = env.register(FakePool, (&token,));
    let strategy = env.register(BlendStrategy, (&token, &pool));
    let world = World {
        env,
        token,
        pool,
        strategy,
    };
    // Liquidity from other lenders, so that interest can be paid out.
    StellarAssetClient::new(&world.env, &world.token).mint(&world.pool, &1_000_000);
    world
}

impl World {
    fn client(&self) -> BlendStrategyClient<'_> {
        BlendStrategyClient::new(&self.env, &self.strategy)
    }

    fn vault(&self, amount: i128) -> Address {
        let vault = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.token).mint(&vault, &amount);
        self.client().deposit(&vault, &amount);
        vault
    }

    /// `rate` is the value of one bToken, in thousandths.
    fn set_rate(&self, rate: i128) {
        FakePoolClient::new(&self.env, &self.pool).set_rate(&(rate * SCALE / 1_000));
    }

    fn tokens(&self, address: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(address)
    }
}

#[test]
fn interest_reaches_the_vault() {
    let w = world();
    let vault = w.vault(10_000);
    w.set_rate(1_100);
    assert_eq!(w.client().balance(&vault), 11_000);
    w.client().withdraw(&vault, &11_000);
    assert_eq!((w.tokens(&vault), w.client().balance(&vault)), (11_000, 0));
}

#[test]
fn a_vault_that_holds_tokens_already_can_withdraw() {
    let w = world();
    let vault = w.vault(10_000);
    StellarAssetClient::new(&w.env, &w.token).mint(&vault, &7);
    w.client().withdraw(&vault, &100);
    assert_eq!((w.tokens(&vault), w.client().balance(&vault)), (107, 9_900));
}

#[test]
fn vaults_share_one_position_but_not_their_money() {
    let w = world();
    let early = w.vault(10_000);
    w.set_rate(2_000);
    let late = w.vault(10_000);
    assert_eq!(
        (w.client().balance(&early), w.client().balance(&late)),
        (20_000, 10_000)
    );
    // The shared position holds 30,000, but `late` owns only 10,000 of it.
    assert_eq!(
        w.client().try_withdraw(&late, &10_001),
        Err(Ok(Error::InsufficientBalance.into()))
    );
    assert_eq!(
        (w.client().balance(&early), w.client().balance(&late)),
        (20_000, 10_000)
    );
    w.client().withdraw(&early, &20_000);
    w.client().withdraw(&late, &10_000);
}

#[test]
fn a_capped_payout_is_an_error() {
    // The pool would silently pay 10,000 here, and the vault would record 10,001.
    let w = world();
    let vault = w.vault(10_000);
    assert_eq!(
        w.client().try_withdraw(&vault, &10_001),
        Err(Ok(Error::InsufficientBalance.into()))
    );
    assert_eq!((w.tokens(&vault), w.client().balance(&vault)), (0, 10_000));
}

#[test]
fn the_reported_balance_can_always_be_withdrawn() {
    for rate in [1_001, 1_037, 1_333, 1_999, 2_718] {
        let w = world();
        w.set_rate(rate);
        let vault = w.vault(12_345);
        w.set_rate(rate + 7);
        let balance = w.client().balance(&vault);
        w.client().withdraw(&vault, &balance);
        assert_eq!(w.tokens(&vault), balance);
    }
}

#[test]
fn rounding_never_favors_the_vault() {
    let w = world();
    w.set_rate(1_337);
    let vault = w.vault(10_000);
    for _ in 0..50 {
        w.client().withdraw(&vault, &1);
        w.client().deposit(&vault, &1);
    }
    assert!(w.client().balance(&vault) <= 10_000);
}

#[test]
fn moving_funds_needs_the_vaults_signature() {
    let w = world();
    let vault = w.vault(10_000);
    StellarAssetClient::new(&w.env, &w.token).mint(&vault, &10_000);
    w.env.set_auths(&[]);
    assert!(w.client().try_withdraw(&vault, &1).is_err());
    assert!(w.client().try_deposit(&vault, &1).is_err());
}

#[test]
fn nonsense_amounts_are_rejected() {
    let w = world();
    let vault = w.vault(10_000);
    for amount in [0, -1, i128::MIN] {
        assert_eq!(
            w.client().try_withdraw(&vault, &amount),
            Err(Ok(Error::InvalidAmount.into()))
        );
        assert_eq!(
            w.client().try_deposit(&vault, &amount),
            Err(Ok(Error::InvalidAmount.into()))
        );
    }
}

#[test]
fn a_vault_on_blend_keeps_its_principal_despite_rounding() {
    use interface::Config;
    use soroban_sdk::BytesN;
    use vault::{Vault, VaultClient};

    for rate in [1_001, 1_037, 1_333, 1_999, 2_718] {
        let w = world();
        w.set_rate(rate);
        w.env.mock_all_auths();
        let [owner, agent, shop, platform] = [0; 4].map(|_| Address::generate(&w.env));
        let channel_wasm = include_bytes!("../../../vendor/channel.wasm").as_slice();
        let config = Config {
            token: w.token.clone(),
            strategy: w.strategy.clone(),
            channel_wasm: w.env.deployer().upload_contract_wasm(channel_wasm),
            refund_wait: 60,
            platform,
            fee_bps: 500,
        };
        let address = w.env.register(Vault, (&owner, config));
        let vault = VaultClient::new(&w.env, &address);
        let principal = 12_345_678;
        StellarAssetClient::new(&w.env, &w.token).mint(&owner, &principal);
        vault.deposit(&principal);
        let key = BytesN::from_array(&w.env, &[1; 32]);
        vault.add_agent(&agent, &key, &10_000, &i128::MAX, &vec![&w.env, shop.clone()]);

        w.set_rate(rate + 7);
        vault.accrue();
        vault.claim_fee();
        let credit = vault.get_agents().get(agent.clone()).unwrap().credit;
        assert!(credit > 0);
        vault.open_channel(&agent, &shop, &credit, &key);
        let assets = w.client().balance(&address) + vault.get_state().cash;
        assert!(assets >= principal, "rate {rate}: {assets} left of {principal}");
        assert_eq!(vault.withdraw(&principal), principal);
        assert_eq!(w.tokens(&owner), principal);
    }
}

#[test]
fn positions_stay_on_the_ledger() {
    use soroban_sdk::testutils::storage::{Instance as _, Persistent as _};
    let w = world();
    let vault = w.vault(1_000);
    let ttl = || {
        w.env.as_contract(&w.strategy, || {
            let storage = w.env.storage();
            (
                storage.instance().get_ttl(),
                storage.persistent().get_ttl(&DataKey::Shares(vault.clone())),
            )
        })
    };
    // 30 days, renewed by any use in the last week before that ends.
    let (week, month) = (120_960, 518_400);
    assert_eq!(ttl(), (month, month));
    w.env.ledger().with_mut(|l| l.sequence_number += month - week + 1);
    assert_eq!(ttl(), (week - 1, week - 1));
    StellarAssetClient::new(&w.env, &w.token).mint(&vault, &1);
    w.client().deposit(&vault, &1);
    assert_eq!(ttl(), (month, month));
}
