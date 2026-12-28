//! Attack: fake channels, replayed signatures, double refunds and donations.
use super::*;

/// The token's own error for spending more than the balance.
const TOKEN_BALANCE: u32 = 10;

#[test]
fn unspent_yield_comes_back_exactly_once() {
    let w = World::new();
    w.earn();
    let credit = w.credit(&w.alice);
    let channel = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    w.assert_blocked(code(Error::ChannelStillOpen), || w.reconcile(&channel));

    w.close(&w.alice, &channel, 2 * ONE).unwrap();
    // The refund already arrived, but is nobody's until it is reconciled.
    assert_eq!(w.balance(&w.vault), 3 * ONE);
    assert_eq!(w.credit(&w.alice), credit - 5 * ONE);

    assert_eq!(w.reconcile(&channel), Ok(3 * ONE));
    assert_eq!((w.credit(&w.alice), w.state().cash), (credit - 2 * ONE, 3 * ONE));
    assert_eq!(w.balance(&w.shop), 2 * ONE);
    w.assert_blocked(code(Error::ChannelNotFound), || w.reconcile(&channel));
}

#[test]
fn returned_yield_is_not_taxed_again() {
    let w = World::new();
    w.earn();
    let before = w.state();
    let channel = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    w.close(&w.alice, &channel, 0).unwrap();
    w.client().accrue();
    w.reconcile(&channel).unwrap();
    w.client().accrue();
    assert_eq!(
        (w.state().fee_credit, w.state().total_yield),
        (before.fee_credit, before.total_yield)
    );
}

#[test]
fn returned_yield_is_spent_before_touching_the_strategy() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    w.close(&w.alice, &channel, 0).unwrap();
    w.reconcile(&channel).unwrap();
    let invested = w.balance(&w.strategy);
    w.open(&w.alice, &w.shop, 6 * ONE, 2).unwrap();
    assert_eq!((w.state().cash, w.balance(&w.strategy)), (0, invested - ONE));
}

#[test]
fn unknown_channels_are_ignored() {
    let w = World::new();
    w.earn();
    // A real channel contract that names the vault as funder, but which the vault
    // did not open. An attacker could not even deploy it without this setup.
    w.env.mock_all_auths_allowing_non_root_auth();
    let fake = w.env.register(
        channel_wasm::WASM,
        channel_wasm::Args::__constructor(&w.token, &w.vault, &w.alice.key(&w.env), &w.stranger, &0, &1),
    );
    w.env.set_auths(&[]);
    for channel in [&fake, &w.vault, &w.stranger, &w.token] {
        w.assert_blocked(code(Error::ChannelNotFound), || w.reconcile(channel));
        w.assert_blocked(code(Error::ChannelNotFound), || {
            w.top_up(&w.alice.address, channel, ONE)
        });
        w.assert_blocked(code(Error::ChannelNotFound), || {
            w.close_start(&w.owner, &w.owner, channel)
        });
    }
}

#[test]
fn a_merchant_collects_only_what_was_signed() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    let signed = w.sign(&w.alice, &channel, 2 * ONE);
    let other = w.sign(&w.bob, &channel, 2 * ONE);
    let excessive = w.sign(&w.alice, &channel, 5 * ONE + 1);
    for function in ["settle", "close"] {
        // Raised amount, wrong signer, wrong merchant.
        w.assert_blocked(HOST, || w.collect(function, &w.shop, &channel, 3 * ONE, &signed));
        w.assert_blocked(HOST, || w.collect(function, &w.shop, &channel, 2 * ONE, &other));
        w.assert_blocked(HOST, || w.collect(function, &w.other_shop, &channel, 2 * ONE, &signed));
        // More than the channel holds, even when the agent signed it.
        w.assert_blocked(TOKEN_BALANCE, || {
            w.collect(function, &w.shop, &channel, 5 * ONE + 1, &excessive)
        });
    }
    // The same signature pays once.
    for _ in 0..3 {
        w.collect("settle", &w.shop, &channel, 2 * ONE, &signed).unwrap();
    }
    assert_eq!(w.balance(&w.shop), 2 * ONE);
}

#[test]
fn a_signature_is_useless_on_another_channel() {
    let w = World::new();
    w.earn();
    let first = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    let old = w.sign(&w.alice, &first, 5 * ONE);
    w.close(&w.alice, &first, 0).unwrap();
    w.reconcile(&first).unwrap();
    let second = w.open(&w.alice, &w.shop, 5 * ONE, 2).unwrap();
    w.assert_blocked(HOST, || w.collect("close", &w.shop, &second, 5 * ONE, &old));
}

#[test]
fn closing_twice_pays_once() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    for _ in 0..2 {
        w.close(&w.alice, &channel, 2 * ONE).unwrap();
    }
    assert_eq!((w.balance(&w.shop), w.reconcile(&channel)), (2 * ONE, Ok(3 * ONE)));
}

#[test]
fn an_emptied_channel_can_be_reconciled() {
    let w = World::new();
    w.earn();
    let credit = w.credit(&w.alice);
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    w.collect("settle", &w.shop, &channel, ONE, &w.sign(&w.alice, &channel, ONE))
        .unwrap();
    assert_eq!(w.reconcile(&channel), Ok(0));
    assert_eq!(w.credit(&w.alice), credit - ONE);
    assert_eq!(w.agent(&w.alice).open_channels, 0);
}

#[test]
fn a_silent_merchant_cannot_lock_the_money() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    w.close_start(&w.alice.address, &w.alice.address, &channel).unwrap();
    // Repeating the call would restart the wait.
    w.assert_blocked(code(Error::ChannelClosing), || {
        w.close_start(&w.owner, &w.owner, &channel)
    });
    w.assert_blocked(code(Error::ChannelClosing), || {
        w.top_up(&w.alice.address, &channel, ONE)
    });
    w.sleep((WAIT as u64 - 1) * 5);
    w.assert_blocked(code(Error::ChannelStillOpen), || w.reconcile(&channel));
    w.sleep(5);
    assert_eq!(w.reconcile(&channel), Ok(5 * ONE));
}

#[test]
fn a_merchant_can_still_collect_during_a_forced_close() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    w.close_start(&w.alice.address, &w.alice.address, &channel).unwrap();
    w.close(&w.alice, &channel, 4 * ONE).unwrap();
    assert_eq!(w.reconcile(&channel), Ok(ONE));
    assert_eq!(w.balance(&w.shop), 4 * ONE);
}

#[test]
fn topping_up_a_channel_the_merchant_closed_loses_nothing() {
    let w = World::new();
    w.earn();
    let credit = w.credit(&w.alice);
    let channel = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    w.close(&w.alice, &channel, ONE).unwrap();
    w.top_up(&w.alice.address, &channel, 2 * ONE).unwrap();
    assert_eq!(w.reconcile(&channel), Ok(6 * ONE));
    assert_eq!(w.credit(&w.alice), credit - ONE);
}

#[test]
fn one_open_channel_per_merchant() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    assert_eq!(w.client().find_channel(&w.alice.address, &w.shop), Some(channel));
    w.assert_blocked(code(Error::ChannelExists), || w.open(&w.alice, &w.shop, ONE, 2));
    // Two agents may use the same salt and merchant.
    w.open(&w.bob, &w.shop, ONE, 1).unwrap();
}

#[test]
fn donations_do_not_change_the_books() {
    let w = World::new();
    w.earn();
    w.mint(&w.stranger, 100 * ONE);
    let before = w.state();
    w.transfer(&w.stranger, &w.vault, 10 * ONE).unwrap();
    w.client().accrue();
    assert_eq!(w.state(), before);

    // Donating to a channel neither blocks its closing nor adds credit.
    let credit = w.credit(&w.alice);
    let channel = w.open(&w.alice, &w.shop, 5 * ONE, 1).unwrap();
    w.transfer(&w.stranger, &channel, 7 * ONE).unwrap();
    w.close(&w.alice, &channel, 2 * ONE).unwrap();
    w.transfer(&w.stranger, &channel, ONE).unwrap();
    assert_eq!(w.reconcile(&channel), Ok(3 * ONE));
    assert_eq!(w.credit(&w.alice), credit - 2 * ONE);
}

#[test]
fn a_donation_cannot_create_a_negative_refund() {
    let w = World::new();
    w.earn();
    let credit = w.credit(&w.alice);
    w.mint(&w.stranger, 100 * ONE);
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    w.transfer(&w.stranger, &channel, 9 * ONE).unwrap();
    w.close(&w.alice, &channel, 10 * ONE).unwrap();
    assert_eq!(w.reconcile(&channel), Ok(0));
    assert_eq!((w.credit(&w.alice), w.state().cash), (credit - ONE, 0));
}
