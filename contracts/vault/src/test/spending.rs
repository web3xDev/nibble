//! Attack: a compromised agent tries to spend more than it was given.
use super::*;

#[test]
fn an_agent_spends_exactly_its_credit_and_no_more() {
    let w = World::new();
    w.update(&w.alice, 6_000, i128::MAX, &[&w.shop], true).unwrap();
    w.earn();
    let credit = w.credit(&w.alice);
    assert!(credit > 0);
    w.assert_blocked(code(Error::InsufficientCredit), || {
        w.open(&w.alice, &w.shop, credit + 1, 1)
    });
    w.assert_blocked(code(Error::InsufficientCredit), || {
        w.open(&w.alice, &w.shop, PRINCIPAL, 1)
    });

    let channel = w.open(&w.alice, &w.shop, credit, 1).unwrap();
    assert_eq!((w.credit(&w.alice), w.balance(&channel)), (0, credit));
    w.assert_blocked(code(Error::InsufficientCredit), || {
        w.top_up(&w.alice.address, &channel, 1)
    });
    assert!(w.assets() >= PRINCIPAL);
}

#[test]
fn one_agent_cannot_use_up_anothers_credit() {
    let w = World::new();
    w.earn();
    let bob = w.credit(&w.bob);
    w.open(&w.alice, &w.shop, w.credit(&w.alice), 1).unwrap();
    assert_eq!(w.credit(&w.bob), bob);
    w.open(&w.bob, &w.shop, bob, 1).unwrap();
}

#[test]
fn nonsense_amounts_are_rejected() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    let invalid = code(Error::InvalidAmount);
    for amount in [0, -1, -ONE, i128::MIN] {
        w.assert_blocked(invalid, || w.open(&w.bob, &w.shop, amount, 1));
        w.assert_blocked(invalid, || w.top_up(&w.alice.address, &channel, amount));
        w.assert_blocked(invalid, || w.deposit(amount));
        w.assert_blocked(invalid, || w.withdraw(amount));
        w.assert_blocked(invalid, || w.as_owner::<()>("claim_unallocated", w.args((amount,))));
    }
    w.assert_blocked(code(Error::InsufficientCredit), || {
        w.open(&w.bob, &w.shop, i128::MAX, 1)
    });
    w.assert_blocked(code(Error::InsufficientCredit), || {
        w.top_up(&w.alice.address, &channel, i128::MAX)
    });
    w.assert_blocked(code(Error::InsufficientPrincipal), || w.withdraw(i128::MAX));
}

#[test]
fn only_approved_merchants_can_be_paid() {
    let w = World::new();
    w.earn();
    let blocked = code(Error::MerchantNotAllowed);
    for target in [&w.other_shop, &w.alice.address, &w.stranger, &w.vault] {
        w.assert_blocked(blocked, || w.open(&w.alice, target, ONE, 1));
    }
    // Approval is per agent.
    w.update(&w.bob, 4_000, 100 * ONE, &[&w.other_shop], true).unwrap();
    w.assert_blocked(blocked, || w.open(&w.alice, &w.other_shop, ONE, 1));

    // Withdrawing approval also stops an open channel from being refilled.
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    w.update(&w.alice, 6_000, 100 * ONE, &[], true).unwrap();
    w.assert_blocked(blocked, || w.top_up(&w.alice.address, &channel, ONE));
}

#[test]
fn splitting_payments_does_not_beat_the_daily_limit() {
    let w = World::new();
    w.update(&w.alice, 6_000, 10 * ONE, &[&w.shop, &w.other_shop], true)
        .unwrap();
    w.earn();
    let blocked = code(Error::DailyLimitExceeded);
    w.assert_blocked(blocked, || w.open(&w.alice, &w.shop, 10 * ONE + 1, 1));
    let first = w.open(&w.alice, &w.shop, 4 * ONE, 1).unwrap();
    let second = w.open(&w.alice, &w.other_shop, 4 * ONE, 2).unwrap();
    w.top_up(&w.alice.address, &first, 2 * ONE).unwrap();
    w.assert_blocked(blocked, || w.top_up(&w.alice.address, &second, 1));
}

#[test]
fn a_refund_does_not_restore_the_daily_limit() {
    let w = World::new();
    w.update(&w.alice, 6_000, 10 * ONE, &[&w.shop], true).unwrap();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, 10 * ONE, 1).unwrap();
    w.close(&w.alice, &channel, 0).unwrap();
    assert_eq!(w.reconcile(&channel), Ok(10 * ONE));
    w.assert_blocked(code(Error::DailyLimitExceeded), || w.open(&w.alice, &w.shop, 1, 2));
}

#[test]
fn updating_an_agent_does_not_reset_todays_usage() {
    let w = World::new();
    w.update(&w.alice, 6_000, 10 * ONE, &[&w.shop], true).unwrap();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, 10 * ONE, 1).unwrap();
    w.update(&w.alice, 6_000, 11 * ONE, &[&w.shop], true).unwrap();
    w.assert_blocked(code(Error::DailyLimitExceeded), || {
        w.top_up(&w.alice.address, &channel, ONE + 1)
    });
    w.top_up(&w.alice.address, &channel, ONE).unwrap();
}

#[test]
fn the_daily_limit_renews_at_midnight_utc() {
    let w = World::new();
    w.update(&w.alice, 6_000, 10 * ONE, &[&w.shop], true).unwrap();
    w.sleep(DAY - 1);
    let channel = w.open(&w.alice, &w.shop, 10 * ONE, 1).unwrap();
    w.assert_blocked(code(Error::DailyLimitExceeded), || {
        w.top_up(&w.alice.address, &channel, 1)
    });
    // Known limit: two daily budgets can be spent back to back around midnight.
    w.sleep(1);
    w.top_up(&w.alice.address, &channel, 10 * ONE).unwrap();
    w.assert_blocked(code(Error::DailyLimitExceeded), || {
        w.top_up(&w.alice.address, &channel, 1)
    });
}

#[test]
fn inactive_and_unknown_agents_cannot_spend() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    w.update(&w.alice, 6_000, 100 * ONE, &[&w.shop], false).unwrap();
    w.update(&w.bob, 4_000, 100 * ONE, &[&w.shop], false).unwrap();
    w.assert_blocked(code(Error::AgentNotActive), || {
        w.top_up(&w.alice.address, &channel, ONE)
    });
    w.assert_blocked(code(Error::AgentNotActive), || w.open(&w.bob, &w.shop, ONE, 2));

    let nobody = Actor {
        address: w.stranger.clone(),
        signer: SigningKey::from_bytes(&[9; 32]),
    };
    w.assert_blocked(code(Error::AgentNotFound), || w.open(&nobody, &w.shop, ONE, 1));
}

#[test]
fn a_removed_agent_loses_its_access_and_credit() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    let remove = || w.as_owner::<()>("remove_agent", w.args((&w.alice.address,)));
    w.assert_blocked(code(Error::AgentHasOpenChannels), remove);
    w.close(&w.alice, &channel, ONE).unwrap();
    w.reconcile(&channel).unwrap();

    let (credit, unallocated) = (w.credit(&w.alice), w.state().unallocated);
    remove().unwrap();
    assert_eq!(w.state().unallocated, unallocated + credit);
    w.assert_blocked(code(Error::AgentNotFound), || w.open(&w.alice, &w.shop, ONE, 2));

    // Coming back starts from zero.
    w.add(&w.alice, 6_000).unwrap();
    assert_eq!(w.credit(&w.alice), 0);
}

#[test]
fn agent_settings_are_bounded() {
    let w = World::new();
    let shops = |n: u32| Vec::from_iter(&w.env, (0..n).map(|_| Address::generate(&w.env)));
    let new = Address::generate(&w.env);
    let add = |agent: &Address, weight: u32, limit: i128, n: u32| {
        w.as_owner::<()>(
            "add_agent",
            w.args((agent, w.alice.key(&w.env), weight, limit, shops(n))),
        )
    };
    w.assert_blocked(code(Error::AgentExists), || add(&w.alice.address, 0, ONE, 1));
    w.assert_blocked(code(Error::WeightOverflow), || add(&new, MIN_WEIGHT_BPS, ONE, 1));
    w.assert_blocked(code(Error::WeightOverflow), || add(&new, u32::MAX, ONE, 1));
    w.assert_blocked(code(Error::WeightOverflow), || {
        w.update(&w.alice, 6_001, ONE, &[], true)
    });
    w.assert_blocked(code(Error::InvalidAmount), || add(&new, 0, -1, 1));
    w.assert_blocked(code(Error::TooMany), || add(&new, 0, ONE, 11));
    for _ in 0..18 {
        add(&Address::generate(&w.env), 0, ONE, 10).unwrap();
    }
    w.assert_blocked(code(Error::TooMany), || add(&new, 0, ONE, 1));
}
