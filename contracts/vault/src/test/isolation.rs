//! Two vaults on one strategy, the events the panel relies on, and storage lifetime.
use super::*;
use soroban_sdk::{testutils::Events as _, Event as _};

#[test]
fn one_vault_cannot_touch_another() {
    let w = World::new();
    let config = w.client().get_config();
    let rival = Address::generate(&w.env);
    let other = w.env.register(Vault, (&rival, config));
    w.mint(&rival, PRINCIPAL);
    let transfer = (&w.token, "transfer", w.args((&rival, &other, PRINCIPAL)));
    w.call::<()>(&rival, &other, "deposit", w.args((PRINCIPAL,)), &[transfer])
        .unwrap();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    let other_state = || VaultClient::new(&w.env, &other).get_state();
    let before = other_state();

    // The rival owns a vault, but not this one, and this vault's agent and
    // channel mean nothing in the other.
    w.assert_blocked(HOST, || {
        w.call::<i128>(&rival, &w.vault, "withdraw", w.args((ONE,)), &[])
    });
    w.assert_blocked(HOST, || {
        w.call::<i128>(&w.owner, &other, "withdraw", w.args((ONE,)), &[])
    });
    w.assert_blocked(code(Error::ChannelNotFound), || {
        w.unsigned::<i128>(&other, "reconcile", w.args((&channel,)))
    });
    let salt = BytesN::from_array(&w.env, &[1; 32]);
    let open = w.args((&w.alice.address, &w.shop, ONE, salt));
    w.assert_blocked(code(Error::AgentNotFound), || {
        w.call::<Address>(&w.alice.address, &other, "open_channel", open, &[])
    });

    assert_eq!(w.withdraw(PRINCIPAL), Ok(PRINCIPAL));
    assert_eq!(other_state(), before);
}

/// Names of the events the vault published in the last call.
fn events(w: &World) -> std::string::String {
    std::format!("{:?}", w.env.events().all().filter_by_contract(&w.vault))
}

#[test]
fn every_change_is_announced() {
    let w = World::new();
    w.sleep(10_000);
    let expect = |name: &str| assert!(events(&w).contains(name), "{name} missing in {}", events(&w));
    w.deposit(ONE).unwrap();
    expect("deposited");
    w.withdraw(ONE).unwrap();
    expect("withdrawn");
    expect("accrued");
    w.update(&w.bob, 0, ONE, &[], true).unwrap();
    expect("agent_updated");
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    expect("channel_opened");
    w.top_up(&w.alice.address, &channel, ONE).unwrap();
    expect("channel_topped_up");
    w.close(&w.alice, &channel, ONE).unwrap();
    w.reconcile(&channel).unwrap();
    expect("channel_reconciled");
    w.as_owner::<()>("remove_agent", w.args((&w.bob.address,))).unwrap();
    expect("agent_removed");
    w.add(&w.bob, 1_000).unwrap();
    expect("agent_updated");
    w.as_owner::<()>("pause", w.args(())).unwrap();
    expect("paused");
}

#[test]
fn closing_announces_what_was_spent_and_returned() {
    let w = World::new();
    w.earn();
    let channel = w.open(&w.alice, &w.shop, 10 * ONE, 1).unwrap();
    w.close(&w.alice, &channel, 3 * ONE).unwrap();
    w.reconcile(&channel).unwrap();
    let expected = ChannelReconciled {
        agent: w.alice.address.clone(),
        channel,
        spent: 3 * ONE,
        returned: 7 * ONE,
    };
    assert_eq!(
        w.env.events().all().filter_by_contract(&w.vault),
        [expected.to_xdr(&w.env, &w.vault)]
    );
}

/// At 5 seconds per ledger. On purpose not taken from the contract.
const WEEK: u32 = 120_960;
const MONTH: u32 = 518_400;

#[test]
fn a_vault_in_use_stays_on_the_ledger() {
    use soroban_sdk::testutils::storage::{Instance as _, Persistent as _};
    let w = World::new();
    let ttl = || w.env.as_contract(&w.vault, || w.env.storage().instance().get_ttl());
    // Any use in the last week before the storage expires renews it.
    let nearly_all = ttl() - (WEEK - 1);
    w.env.ledger().with_mut(|l| l.sequence_number += nearly_all);
    assert_eq!(ttl(), WEEK - 1);
    w.client().accrue();
    assert_eq!(ttl(), MONTH);

    w.env.ledger().with_mut(|l| l.min_persistent_entry_ttl = 1_000);
    w.earn();
    let channel = w.open(&w.alice, &w.shop, ONE, 1).unwrap();
    let key = DataKey::Channel(channel);
    let record = w
        .env
        .as_contract(&w.vault, || w.env.storage().persistent().get_ttl(&key));
    assert_eq!(record, MONTH);
}
