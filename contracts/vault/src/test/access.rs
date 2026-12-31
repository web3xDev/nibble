//! Attack: call functions that belong to someone else.
use super::*;

/// Every owner function, with arguments that work for the real owner.
fn owner_calls(w: &World) -> std::vec::Vec<(&'static str, Vec<Val>)> {
    let shops = vec![&w.env, w.shop.clone()];
    let new_agent = Address::generate(&w.env);
    std::vec![
        ("deposit", w.args((ONE,))),
        ("withdraw", w.args((ONE,))),
        ("claim_unallocated", w.args((1i128,))),
        (
            "add_agent",
            w.args((new_agent, w.alice.key(&w.env), 0u32, ONE, shops.clone()))
        ),
        ("update_agent", w.args((&w.alice.address, 6_000u32, ONE, shops, true))),
        ("remove_agent", w.args((&w.alice.address,))),
        ("pause", w.args(())),
        ("unpause", w.args(())),
    ]
}

#[test]
fn only_the_owner_can_call_owner_functions() {
    let w = World::new();
    w.earn();
    for (function, args) in owner_calls(&w) {
        for attacker in [&w.alice.address, &w.stranger, &w.shop, &w.platform] {
            w.assert_blocked(HOST, || w.call::<Val>(attacker, &w.vault, function, args.clone(), &[]));
        }
        w.assert_blocked(HOST, || w.unsigned::<Val>(&w.vault, function, args.clone()));
    }
}

#[test]
fn the_owner_can_call_owner_functions() {
    // Guards the test above: its arguments must fail for lack of a signature only.
    for index in 0..8 {
        let w = World::new();
        w.update(&w.bob, 0, ONE, &[], true).unwrap();
        w.earn();
        let (function, args) = owner_calls(&w).remove(index);
        if function == "unpause" {
            w.as_owner::<()>("pause", w.args(())).unwrap();
        }
        if function == "deposit" {
            w.deposit(ONE).unwrap();
        } else {
            w.as_owner::<Val>(function, args)
                .unwrap_or_else(|e| panic!("{function} failed: {e}"));
        }
    }
}

#[test]
fn an_agent_cannot_act_for_another_agent() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    for attacker in [&w.bob.address, &w.stranger, &w.shop, &w.owner] {
        w.assert_blocked(HOST, || w.open_as(attacker, &w.alice, &w.shop, ONE, 2));
        w.assert_blocked(HOST, || w.top_up(attacker, &channel, ONE));
        w.assert_blocked(HOST, || w.close_start(attacker, &w.alice.address, &channel));
    }
}

#[test]
fn only_the_owner_or_the_agent_can_force_a_close() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    for attacker in [&w.bob.address, &w.stranger, &w.shop] {
        w.assert_blocked(code(Error::Unauthorized), || {
            w.close_start(attacker, attacker, &channel)
        });
    }
    w.close_start(&w.owner, &w.owner, &channel).unwrap();
}

#[test]
fn a_signature_covers_only_the_signed_arguments() {
    let w = World::new();
    w.earn();
    let salt = BytesN::from_array(&w.env, &[1; 32]);
    let signed = w.args((&w.alice.address, &w.shop, ONE, salt.clone()));
    let changed = w.args((&w.alice.address, &w.shop, 2 * ONE, salt));
    let invoke = MockAuthInvoke {
        contract: &w.vault,
        fn_name: "open_channel",
        args: signed,
        sub_invokes: &[],
    };
    w.assert_blocked(HOST, || {
        w.env.mock_auths(&[MockAuth {
            address: &w.alice.address,
            invoke: &invoke,
        }]);
        w.invoke::<Address>(&w.vault, "open_channel", changed)
    });
}

#[test]
fn nobody_can_move_the_vaults_strategy_position() {
    let w = World::new();
    for attacker in [&w.owner, &w.alice.address, &w.stranger] {
        w.assert_blocked(HOST, || {
            w.call::<()>(attacker, &w.strategy, "withdraw", w.args((&w.vault, ONE)), &[])
        });
    }
}

#[test]
fn a_paused_vault_stops_spending_but_not_exits() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    w.as_owner::<()>("pause", w.args(())).unwrap();

    w.assert_blocked(PAUSED, || w.open(&w.bob, &w.shop, ONE, 2));
    w.assert_blocked(PAUSED, || w.top_up(&w.alice.address, &channel, ONE));

    w.close_start(&w.owner, &w.owner, &channel).unwrap();
    w.sleep(WAIT as u64 * 5);
    assert_eq!(w.reconcile(&channel), Ok(ONE));
    assert_eq!(w.withdraw(PRINCIPAL), Ok(PRINCIPAL));

    w.as_owner::<()>("unpause", w.args(())).unwrap();
    w.deposit(PRINCIPAL).unwrap();
    w.open(&w.bob, &w.shop, ONE, 2).unwrap();
}

#[test]
fn earned_yield_can_be_claimed_while_paused() {
    let w = World::new();
    w.update(&w.bob, 0, 0, &[], true).unwrap();
    w.earn();
    let State {
        fee_credit,
        unallocated,
        ..
    } = w.state();
    assert!(fee_credit > 0 && unallocated > 0);
    w.as_owner::<()>("pause", w.args(())).unwrap();
    assert!(w.client().is_paused());
    w.as_owner::<()>("claim_unallocated", w.args((unallocated,))).unwrap();
    assert_eq!(w.unsigned::<i128>(&w.vault, "claim_fee", w.args(())), Ok(fee_credit));
}

#[test]
fn the_highest_settings_are_accepted() {
    let w = World::new();
    let config = Config {
        fee_bps: 2_000,
        refund_wait: 120_960,
        ..w.client().get_config()
    };
    let vault = w.env.register(Vault, (&w.owner, config.clone()));
    assert_eq!(VaultClient::new(&w.env, &vault).get_config(), config);
}

#[test]
fn invalid_settings_are_rejected() {
    let w = World::new();
    let good = w.client().get_config();
    for bad in [
        Config {
            fee_bps: 2_001,
            ..good.clone()
        },
        Config {
            refund_wait: 0,
            ..good.clone()
        },
        Config {
            refund_wait: 17_280 * 7 + 1,
            ..good.clone()
        },
    ] {
        let result = std::panic::catch_unwind(core::panic::AssertUnwindSafe(|| w.env.register(Vault, (&w.owner, bad))));
        assert!(result.is_err());
    }
}
