//! Attack: gain from rounding, timing or changed weights.
use super::*;

/// 5% of what `World::earn` earns.
const FEE: i128 = (100 * ONE - RESERVE) / 20;

#[test]
fn yield_is_split_by_weight_after_the_platform_share() {
    let w = World::new();
    w.update(&w.bob, 3_000, 100 * ONE, &[&w.shop], true).unwrap();
    w.earn();
    // 1,000 tokens at 0.001% per second for 10,000 seconds earn 100.
    let s = w.state();
    let gross = 100 * ONE - RESERVE;
    let net = gross - gross / 20;
    assert_eq!((s.total_yield, s.fee_credit), (gross, gross / 20));
    assert_eq!((w.credit(&w.alice), w.credit(&w.bob)), (net * 6 / 10, net * 3 / 10));
    assert_eq!(s.unallocated, net - net * 6 / 10 - net * 3 / 10);
    assert_eq!(s.principal, PRINCIPAL);
}

#[test]
fn the_platform_is_paid_from_yield_only() {
    let w = World::new();
    assert_eq!(w.unsigned::<i128>(&w.vault, "claim_fee", w.args(())), Ok(0));
    w.earn();
    // Anyone may trigger the payout, but it only goes to the platform.
    assert_eq!(w.unsigned::<i128>(&w.vault, "claim_fee", w.args(())), Ok(FEE));
    assert_eq!(w.balance(&w.platform), FEE);
    assert_eq!(w.unsigned::<i128>(&w.vault, "claim_fee", w.args(())), Ok(0));
    assert_eq!(w.withdraw(PRINCIPAL), Ok(PRINCIPAL));
}

#[test]
fn the_platform_share_is_rounded_down() {
    let w = loss::world();
    let before = w.state();
    // 5% of 10,019 is 500.95.
    w.mint(&w.strategy, 10_019);
    w.client().accrue();
    let after = w.state();
    assert_eq!(after.total_yield - before.total_yield, 10_019);
    assert_eq!(after.fee_credit - before.fee_credit, 500);
}

#[test]
fn calling_accrue_every_second_does_not_starve_agents() {
    // A tiny vault, where one second of yield is worth a single stroop.
    let run = |spam: bool| {
        let w = World::new();
        w.withdraw(PRINCIPAL).unwrap();
        w.deposit(200_000).unwrap();
        let start = (w.credit(&w.alice), w.credit(&w.bob), w.state().fee_credit);
        for _ in 0..12_000 / 2 {
            w.sleep(2);
            if spam {
                w.client().accrue();
            }
        }
        w.client().accrue();
        (
            w.credit(&w.alice) - start.0,
            w.credit(&w.bob) - start.1,
            w.state().fee_credit - start.2,
        )
    };
    let (quiet, spammed) = (run(false), run(true));
    assert!(quiet.0 > 1_000);
    // Up to one unsplit remainder may still be pending.
    assert!(spammed.0 >= quiet.0 * 80 / 100, "{spammed:?} vs {quiet:?}");
    assert!(spammed.1 >= quiet.1 * 80 / 100, "{spammed:?} vs {quiet:?}");
    assert!(spammed.2 >= quiet.2 * 80 / 100, "{spammed:?} vs {quiet:?}");
}

#[test]
fn new_weights_do_not_apply_to_past_yield() {
    let w = World::new();
    w.sleep(10_000);
    let owed = w.credit(&w.bob);
    w.update(&w.alice, 0, 0, &[], true).unwrap();
    w.update(&w.bob, 10_000, ONE, &[], true).unwrap();
    assert_eq!(w.credit(&w.bob), owed);

    w.sleep(10_000);
    let owed = w.credit(&w.bob);
    w.update(&w.bob, 0, 0, &[], true).unwrap();
    let late = Actor {
        address: Address::generate(&w.env),
        signer: SigningKey::from_bytes(&[3; 32]),
    };
    w.add(&late, 10_000).unwrap();
    assert_eq!((w.credit(&late), w.credit(&w.bob)), (0, owed));
}

#[test]
fn a_new_agent_gets_no_share_of_past_yield() {
    let w = World::new();
    w.update(&w.bob, 0, 0, &[], true).unwrap();
    let late = Actor {
        address: Address::generate(&w.env),
        signer: SigningKey::from_bytes(&[3; 32]),
    };
    w.sleep(10_000);
    let unallocated = w.state().unallocated;
    w.add(&late, 4_000).unwrap();
    assert_eq!((w.credit(&late), w.state().unallocated), (0, unallocated));
}

#[test]
fn a_new_deposit_is_not_mistaken_for_yield() {
    let w = World::new();
    w.earn();
    let before = w.state();
    w.deposit(500 * ONE).unwrap();
    let after = w.state();
    assert_eq!(after.principal, before.principal + 500 * ONE);
    assert_eq!(
        (after.total_yield, after.fee_credit),
        (before.total_yield, before.fee_credit)
    );
}

#[test]
fn the_owner_can_withdraw_only_the_principal() {
    let w = World::new();
    w.earn();
    let (alice, funds) = (w.credit(&w.alice), w.balance(&w.owner));
    w.assert_blocked(code(Error::InsufficientPrincipal), || w.withdraw(PRINCIPAL + 1));
    assert_eq!(w.withdraw(PRINCIPAL), Ok(PRINCIPAL));
    assert_eq!(w.balance(&w.owner), funds + PRINCIPAL);
    // Credit the agents already earned stays theirs.
    w.open(&w.alice, &w.shop, alice, 1).unwrap();
}

#[test]
fn the_owner_can_claim_only_unallocated_yield() {
    let w = World::new();
    w.update(&w.bob, 0, 0, &[], true).unwrap();
    w.earn();
    let free = w.state().unallocated;
    assert!(free > 37 * ONE);
    let claim = |amount: i128| w.as_owner::<()>("claim_unallocated", w.args((amount,)));
    w.assert_blocked(code(Error::InsufficientCredit), || claim(free + 1));
    let funds = w.balance(&w.owner);
    claim(free).unwrap();
    assert_eq!((w.balance(&w.owner), w.state().unallocated), (funds + free, 0));
}

#[test]
fn reads_do_not_change_anything() {
    let w = World::new();
    w.sleep(10_000);
    let promised = w.credit(&w.alice);
    assert_eq!(w.credit(&w.alice), promised);
    w.client().accrue();
    assert_eq!(w.credit(&w.alice), promised);
}

#[test]
fn even_the_smallest_share_survives_frequent_accruals() {
    let w = World::new();
    w.assert_blocked(code(Error::InvalidAmount), || w.update(&w.bob, 99, ONE, &[], true));
    w.update(&w.bob, MIN_WEIGHT_BPS, ONE, &[], true).unwrap();
    let (credit, earned) = (w.credit(&w.bob), w.state().total_yield);
    for _ in 0..1_000 {
        w.sleep(1);
        w.client().accrue();
    }
    let fair = (w.state().total_yield - earned) * 95 / 100 / 100;
    assert!(fair > 0 && w.credit(&w.bob) - credit >= fair * 98 / 100);
}

#[test]
fn a_removed_agent_leaves_its_latest_yield_to_the_owner() {
    let w = World::new();
    w.sleep(10_000);
    w.as_owner::<()>("remove_agent", w.args((&w.alice.address,))).unwrap();
    // Yield from before the removal is split by the weights of that time.
    assert!(w.state().unallocated > 0);
    assert_eq!(w.credit(&w.bob) * 6 / 4, w.state().unallocated);
}
