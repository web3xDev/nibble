use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
};

struct World {
    env: Env,
    token: Address,
    strategy: Address,
}

/// 1% per second, 1,000 in the reserve, and at most 300 of yield per vault.
fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    let token = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let strategy = env.register(SimStrategy, (&token, 10_000_000u32, 300i128));
    let world = World { env, token, strategy };
    world.client().fund(&world.holder(1_000), &1_000);
    world
}

impl World {
    fn client(&self) -> SimStrategyClient<'_> {
        SimStrategyClient::new(&self.env, &self.strategy)
    }

    fn holder(&self, amount: i128) -> Address {
        let holder = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.token).mint(&holder, &amount);
        holder
    }

    fn sleep(&self, seconds: u64) {
        self.env.ledger().with_mut(|l| l.timestamp += seconds);
    }
}

#[test]
fn yield_moves_from_the_reserve_to_the_vault() {
    let w = world();
    let vault = w.holder(100);
    w.client().deposit(&vault, &100);
    w.sleep(10);
    assert_eq!((w.client().balance(&vault), w.client().reserve()), (110, 990));
    w.client().withdraw(&vault, &110);
    assert_eq!(TokenClient::new(&w.env, &w.token).balance(&vault), 110);
    assert_eq!(
        w.client().try_withdraw(&vault, &1),
        Err(Ok(Error::InsufficientBalance.into()))
    );
}

#[test]
fn one_large_deposit_cannot_drain_the_reserve() {
    let w = world();
    let (whale, vault) = (w.holder(1_000_000), w.holder(100));
    w.client().deposit(&whale, &1_000_000);
    w.client().deposit(&vault, &100);
    w.sleep(100);
    assert_eq!(w.client().balance(&whale), 1_000_300);
    assert_eq!(w.client().balance(&vault), 200);
    // Leaving and coming back does not reset the cap.
    w.client().withdraw(&whale, &1_000_300);
    w.client().deposit(&whale, &1_000_300);
    w.sleep(100);
    assert_eq!(w.client().balance(&whale), 1_000_300);
}

#[test]
fn yield_never_exceeds_the_reserve() {
    let w = world();
    let vaults = [0; 5].map(|_| w.holder(10_000));
    vaults.iter().for_each(|v| w.client().deposit(v, &10_000));
    w.sleep(1_000);
    let total: i128 = vaults.iter().map(|v| w.client().balance(v)).sum();
    assert_eq!((total, w.client().reserve()), (51_000, 0));
    vaults
        .iter()
        .for_each(|v| w.client().withdraw(v, &w.client().balance(v)));
}

#[test]
fn withdrawing_needs_the_vaults_signature() {
    let w = world();
    let vault = w.holder(100);
    w.client().deposit(&vault, &100);
    StellarAssetClient::new(&w.env, &w.token).mint(&vault, &100);
    w.env.set_auths(&[]);
    assert!(w.client().try_withdraw(&vault, &1).is_err());
    assert!(w.client().try_deposit(&vault, &1).is_err());
}

#[test]
fn nonsense_amounts_are_rejected() {
    let w = world();
    let vault = w.holder(100);
    w.client().deposit(&vault, &100);
    for amount in [0, -1, i128::MIN] {
        let expected = Err(Ok(Error::InvalidAmount.into()));
        assert_eq!(w.client().try_fund(&vault, &amount), expected);
        assert_eq!(w.client().try_deposit(&vault, &amount), expected);
        assert_eq!(w.client().try_withdraw(&vault, &amount), expected);
    }
}

#[test]
fn positions_stay_on_the_ledger() {
    use soroban_sdk::testutils::storage::{Instance as _, Persistent as _};
    let w = world();
    let vault = w.holder(100);
    w.client().deposit(&vault, &100);
    let ttl = || {
        w.env.as_contract(&w.strategy, || {
            let storage = w.env.storage();
            (
                storage.instance().get_ttl(),
                storage.persistent().get_ttl(&DataKey::Position(vault.clone())),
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

#[test]
fn new_money_earns_nothing_for_the_past() {
    let w = world();
    let vault = w.holder(1_000);
    w.client().deposit(&vault, &1);
    // Too little and too short to earn a single unit.
    w.sleep(50);
    w.client().deposit(&vault, &999);
    assert_eq!(w.client().balance(&vault), 1_000);
}

#[test]
fn yield_too_small_to_pay_out_is_not_lost() {
    let w = world();
    let vault = w.holder(10);
    w.client().deposit(&vault, &10);
    // Each second earns a tenth of a unit. Looking often must not reset the clock.
    for _ in 0..10 {
        w.sleep(1);
        w.client().balance(&vault);
    }
    assert_eq!(w.client().balance(&vault), 11);
}
