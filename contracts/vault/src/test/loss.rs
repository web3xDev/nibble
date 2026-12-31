//! When the strategy loses money, the owner's principal comes before all yield.
use super::*;

/// A strategy whose losses the test controls.
#[contract]
pub struct LossyStrategy;

#[contractimpl]
impl LossyStrategy {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&0u32, &token);
    }

    pub fn deposit(env: Env, vault: Address, amount: i128) {
        vault.require_auth();
        Self::token(&env).transfer(&vault, env.current_contract_address(), &amount);
    }

    pub fn withdraw(env: Env, vault: Address, amount: i128) {
        vault.require_auth();
        Self::token(&env).transfer(&env.current_contract_address(), &vault, &amount);
    }

    pub fn balance(env: Env, _vault: Address) -> i128 {
        Self::token(&env).balance(&env.current_contract_address())
    }

    pub fn lose(env: Env, to: Address, amount: i128) {
        Self::token(&env).transfer(&env.current_contract_address(), &to, &amount);
    }

    fn token(env: &Env) -> token::Client<'static> {
        token::Client::new(env, &env.storage().instance().get(&0u32).unwrap())
    }
}

/// 1,000 principal and 100 yield, with bob's 40% left unallocated.
pub fn world() -> World {
    let w = World::with_strategy(|env, token| env.register(LossyStrategy, (token,)));
    w.mint(&w.owner, 10_000 * ONE);
    w.deposit(PRINCIPAL).unwrap();
    w.add(&w.alice, 6_000).unwrap();
    w.mint(&w.strategy, 100 * ONE);
    w.client().accrue();
    w
}

fn lose(w: &World, amount: i128) {
    w.unsigned::<()>(&w.strategy, "lose", w.args((&w.stranger, amount)))
        .unwrap();
}

#[test]
fn yield_cannot_leave_while_principal_is_short() {
    let w = world();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    // Leaves the principal and the rounding margin, so nothing more can go.
    lose(&w, 99 * ONE - ROUNDING_MARGIN);
    let blocked = code(Error::PrincipalProtected);
    w.assert_blocked(blocked, || w.top_up(&w.alice.address, &channel, 1));
    w.assert_blocked(blocked, || w.as_owner::<()>("claim_unallocated", w.args((1i128,))));
    w.assert_blocked(blocked, || w.unsigned::<i128>(&w.vault, "claim_fee", w.args(())));
    assert_eq!(w.withdraw(PRINCIPAL), Ok(PRINCIPAL));
}

#[test]
fn agents_can_spend_only_down_to_the_principal() {
    let w = world();
    lose(&w, 90 * ONE - ROUNDING_MARGIN);
    w.assert_blocked(code(Error::PrincipalProtected), || {
        w.open(&w.alice, &w.shop, 10 * ONE + 1, 1)
    });
    w.open(&w.alice, &w.shop, 10 * ONE, 1).unwrap();
}

#[test]
fn a_loss_is_shared_over_the_principal() {
    let w = world();
    // 1,100 becomes 800, so each withdrawn token pays 0.8.
    lose(&w, 300 * ONE);
    assert_eq!(w.withdraw(500 * ONE), Ok(400 * ONE));
    assert_eq!(w.withdraw(500 * ONE), Ok(400 * ONE));
    assert_eq!((w.state().principal, w.balance(&w.strategy)), (0, 0));
}

#[test]
fn a_total_loss_does_not_lock_the_vault() {
    let w = world();
    lose(&w, 1_100 * ONE);
    assert_eq!(w.withdraw(PRINCIPAL), Ok(0));
    // Old, unbacked credit must not eat into a fresh deposit.
    w.deposit(PRINCIPAL).unwrap();
    w.assert_blocked(code(Error::PrincipalProtected), || w.open(&w.alice, &w.shop, 1, 1));
    assert_eq!(w.withdraw(PRINCIPAL), Ok(PRINCIPAL));
}

#[test]
fn earnings_refill_a_loss_before_anyone_is_paid() {
    let w = world();
    let before = w.state();
    lose(&w, 200 * ONE);
    w.mint(&w.strategy, 150 * ONE);
    w.client().accrue();
    assert_eq!(w.state(), before);
    // The next 60 fill the last 50, and only 10 count as yield.
    w.mint(&w.strategy, 60 * ONE);
    w.client().accrue();
    assert_eq!(w.state().total_yield, before.total_yield + 10 * ONE);
}

/// Counts in shares and rounds against the vault, as Blend does. The rate only
/// says what a share is worth, so the test controls gains and losses.
#[contract]
pub struct RoundingStrategy;

const SCALE: i128 = 1_000_000_000_000;

#[contractimpl]
impl RoundingStrategy {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&0u32, &token);
        Self::set_rate(env.clone(), SCALE);
        Self::save(&env, 0);
    }

    pub fn set_rate(env: Env, rate: i128) {
        env.storage().instance().set(&1u32, &rate);
    }

    pub fn deposit(env: Env, vault: Address, amount: i128) {
        vault.require_auth();
        Self::token(&env).transfer(&vault, env.current_contract_address(), &amount);
        Self::save(&env, Self::get(&env, 2) + amount * SCALE / Self::get(&env, 1));
    }

    pub fn withdraw(env: Env, vault: Address, amount: i128) {
        vault.require_auth();
        let rate = Self::get(&env, 1);
        Self::save(&env, Self::get(&env, 2) - (amount * SCALE + rate - 1) / rate);
        Self::token(&env).transfer(&env.current_contract_address(), &vault, &amount);
    }

    pub fn balance(env: Env, _vault: Address) -> i128 {
        Self::get(&env, 2) * Self::get(&env, 1) / SCALE
    }

    fn get(env: &Env, key: u32) -> i128 {
        env.storage().instance().get(&key).unwrap()
    }

    fn save(env: &Env, shares: i128) {
        assert!(shares >= 0);
        env.storage().instance().set(&2u32, &shares);
    }

    fn token(env: &Env) -> token::Client<'static> {
        token::Client::new(env, &env.storage().instance().get(&0u32).unwrap())
    }
}

#[test]
fn rounding_after_a_loss_never_reaches_the_principal() {
    for wobble in 0..12 {
        let w = World::with_strategy(|env, token| env.register(RoundingStrategy, (token,)));
        w.mint(&w.owner, PRINCIPAL);
        w.mint(&w.strategy, PRINCIPAL);
        let rate = |thousandths: i128| {
            let rate = thousandths * SCALE / 1_000 + wobble * 1_234_567;
            w.unsigned::<()>(&w.strategy, "set_rate", w.args((rate,))).unwrap();
        };
        rate(1_000);
        w.deposit(PRINCIPAL).unwrap();
        w.add(&w.alice, 10_000).unwrap();
        rate(1_100);
        w.client().accrue();
        // Half of the yield is lost, so the principal is what limits spending.
        rate(1_050);
        let above = w.assets() - PRINCIPAL;
        for left in 0..10 {
            w.assert_blocked(code(Error::PrincipalProtected), || {
                w.open(&w.alice, &w.shop, above - left, 1)
            });
        }
        w.open(&w.alice, &w.shop, above - 10, 1).unwrap();
        assert!(w.assets() >= PRINCIPAL, "{} missing", PRINCIPAL - w.assets());
        assert_eq!(w.withdraw(PRINCIPAL), Ok(PRINCIPAL));
    }
}
