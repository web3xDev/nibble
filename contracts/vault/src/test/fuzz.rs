//! Random sequences of valid, invalid and hostile calls, compared step by step
//! with a simple model of what each agent may own and spend.
//!
//! The steady runs use a strategy that only earns. The rough runs use one that
//! also loses money, which is where the principal needs its protection.
use super::loss::LossyStrategy;
use super::*;

/// Small deterministic generator, so a failing seed can be replayed.
struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn below(&mut self, limit: u64) -> u64 {
        self.next() % limit
    }

    fn chance(&mut self, one_in: u64) -> bool {
        self.below(one_in) == 0
    }

    /// Mostly sensible amounts, sometimes edge cases.
    fn amount(&mut self, around: i128) -> i128 {
        match self.below(12) {
            0 => [0, -1, i128::MAX, i128::MIN][self.below(4) as usize],
            1 => around,
            2 => around + 1,
            _ => self.next() as i128 % (around.max(0) + 1),
        }
    }
}

struct Open {
    channel: Address,
    /// Index of the agent: 0 is alice, 1 is bob.
    agent: usize,
    shop: Address,
    funded: i128,
    collected: i128,
}

/// How often the interesting things happened, so that the test cannot quietly
/// turn into thousands of rejected calls.
#[derive(Debug, Default)]
struct Reached {
    spent: u32,
    refunded: u32,
    protected: u32,
    over_limit: u32,
    withdrawn: u32,
    rejoined: u32,
}

fn rough_world() -> World {
    let w = World::with_strategy(|env, token| env.register(LossyStrategy, (token,)));
    w.mint(&w.owner, 100_000 * ONE);
    w.deposit(PRINCIPAL).unwrap();
    w.add(&w.alice, 6_000).unwrap();
    w.add(&w.bob, 4_000).unwrap();
    w
}

fn run(seed: u64, steps: u32, rough: bool, reached: &mut Reached) {
    let w = if rough { rough_world() } else { World::new() };
    let actors = [&w.alice, &w.bob];
    for (actor, weight) in [(&w.alice, 6_000), (&w.bob, 4_000)] {
        w.update(actor, weight, 100 * ONE, &[&w.shop, &w.other_shop], true)
            .unwrap();
    }
    let mut rng = Random(seed);
    let mut open: std::vec::Vec<Open> = std::vec![];
    let mut done: std::vec::Vec<Address> = std::vec![];
    let mut funded_today = [(0u64, 0i128); 2];

    for step in 0..steps {
        let at = std::format!("seed {seed}, step {step}");
        if rng.chance(3) {
            w.sleep(rng.below(20_000));
        }
        if rough && rng.chance(3) {
            w.mint(&w.strategy, rng.below(20 * ONE as u64) as i128);
        }
        if rough && rng.chance(6) {
            let loss = rng.next() as i128 % (w.balance(&w.strategy) / 20 + 1);
            w.unsigned::<()>(&w.strategy, "lose", w.args((&w.stranger, loss)))
                .unwrap();
        }
        if w.client().is_paused() && rng.chance(2) {
            w.as_owner::<()>("unpause", w.args(())).unwrap();
        }
        // Recognize yield first, so that each call's own effect is exact.
        w.client().accrue();
        let credit = |i: usize| {
            w.client()
                .get_agents()
                .get(actors[i].address.clone())
                .map_or(0, |a| a.credit)
        };
        let before = [credit(0), credit(1)];
        let mut expected = before;
        let assets_before = assets(&w);

        let i = rng.below(2) as usize;
        let actor = actors[i];
        let shop = if rng.chance(2) { &w.shop } else { &w.other_shop };
        let pick = (!open.is_empty()).then(|| rng.below(open.len() as u64) as usize);
        let mut spent = None;
        match rng.below(16) {
            0 => drop(w.deposit(rng.amount(100 * ONE))),
            1 => {
                let principal = w.state().principal;
                if w.withdraw(rng.amount(principal / 3)).is_ok() {
                    reached.withdrawn += 1;
                }
            }
            2..=5 => {
                let amount = rng.amount(before[i] / 8);
                let result = w.open(actor, shop, amount, step as u8);
                if let Ok(channel) = &result {
                    let open_channel = Open {
                        channel: channel.clone(),
                        agent: i,
                        shop: shop.clone(),
                        funded: amount,
                        collected: 0,
                    };
                    open.push(open_channel);
                }
                spent = Some((i, amount, result.map(|_| ())));
            }
            6 | 7 => {
                if let Some(o) = pick.map(|p| &mut open[p]) {
                    let amount = rng.amount(before[o.agent] / 8);
                    let result = w.top_up(&actors[o.agent].address, &o.channel, amount);
                    if result.is_ok() {
                        o.funded += amount;
                    }
                    spent = Some((o.agent, amount, result));
                }
            }
            8 | 9 => {
                if let Some(o) = pick.map(|p| &mut open[p]) {
                    let more = rng.next() as i128 % (w.balance(&o.channel) + 1);
                    let total = o.collected + more;
                    let sig = w.sign(actors[o.agent], &o.channel, total);
                    let function = if rng.chance(2) { "settle" } else { "close" };
                    w.collect(function, &o.shop, &o.channel, total, &sig).unwrap();
                    o.collected = total;
                }
            }
            10 | 11 => {
                if let Some(p) = pick {
                    if let Ok(returned) = w.reconcile(&open[p].channel) {
                        let o = open.remove(p);
                        assert_eq!(returned, o.funded - o.collected, "{at}: wrong refund");
                        expected[o.agent] += returned;
                        reached.refunded += (returned > 0) as u32;
                        done.push(o.channel);
                    }
                }
            }
            12 => {
                if let Some(o) = pick.map(|p| &open[p]) {
                    let caller = if rng.chance(2) {
                        &w.owner
                    } else {
                        &actors[o.agent].address
                    };
                    let _ = w.close_start(caller, caller, &o.channel);
                }
            }
            13 => {
                let shops: &[&Address] = if rng.chance(4) {
                    &[&w.shop]
                } else {
                    &[&w.shop, &w.other_shop]
                };
                let around = if rng.chance(4) { ONE } else { 200 * ONE };
                let limit = rng.amount(around);
                let _ = w.update(actor, rng.below(7_000) as u32, limit, shops, !rng.chance(8));
            }
            14 => match rng.below(4) {
                0 => drop(w.unsigned::<i128>(&w.vault, "claim_fee", w.args(()))),
                1 => {
                    let amount = rng.amount(w.state().unallocated);
                    let _ = w.as_owner::<()>("claim_unallocated", w.args((amount,)));
                }
                2 => {
                    let function = if w.client().is_paused() { "unpause" } else { "pause" };
                    w.as_owner::<()>(function, w.args(())).unwrap();
                }
                _ => {
                    if w.as_owner::<()>("remove_agent", w.args((&actor.address,))).is_ok() {
                        expected[i] = 0;
                        funded_today[i] = (0, 0);
                        reached.rejoined += w.add(actor, 1_000).is_ok() as u32;
                    }
                }
            },
            _ => hostile_calls_fail(&w, actor, &done, step),
        }

        if let Some((agent, amount, result)) = spent {
            let today = w.env.ledger().timestamp() / DAY;
            if funded_today[agent].0 != today {
                funded_today[agent] = (today, 0);
            }
            match result {
                Ok(()) => {
                    expected[agent] -= amount;
                    funded_today[agent].1 += amount;
                    let limit = w.agent(actors[agent]).daily_limit;
                    assert!(
                        amount > 0 && funded_today[agent].1 <= limit,
                        "{at}: daily limit exceeded"
                    );
                    assert!(assets(&w) >= w.state().principal, "{at}: an agent spent principal");
                    assert_eq!(assets(&w), assets_before - amount, "{at}: wrong amount left");
                    reached.spent += 1;
                }
                Err(e) if e == code(Error::PrincipalProtected) => reached.protected += 1,
                Err(e) if e == code(Error::DailyLimitExceeded) => reached.over_limit += 1,
                Err(_) => {}
            }
        }
        assert_eq!([credit(0), credit(1)], expected, "{at}: credit changed unexpectedly");
        check_books(&w, &at, rough, &open);
    }
}

fn hostile_calls_fail(w: &World, victim: &Actor, done: &[Address], step: u32) {
    for attacker in [&w.stranger, &w.shop, &w.platform, &w.alice.address, &w.bob.address] {
        assert!(w
            .call::<i128>(attacker, &w.vault, "withdraw", w.args((ONE,)), &[])
            .is_err());
        assert!(w
            .call::<()>(attacker, &w.vault, "remove_agent", w.args((&victim.address,)), &[])
            .is_err());
        assert!(w
            .call::<()>(attacker, &w.strategy, "withdraw", w.args((&w.vault, ONE)), &[])
            .is_err());
        if *attacker != victim.address {
            assert!(w.open_as(attacker, victim, &w.shop, 1, step as u8).is_err());
        }
    }
    for channel in done {
        assert_eq!(w.reconcile(channel), Err(code(Error::ChannelNotFound)));
    }
}

fn assets(w: &World) -> i128 {
    StrategyClient::new(&w.env, &w.strategy).balance(&w.vault) + w.state().cash
}

fn check_books(w: &World, at: &str, rough: bool, open: &[Open]) {
    let s = w.state();
    let agents = w.client().get_agents();
    let credits: i128 = agents.values().iter().map(|a| a.credit).sum();
    assert!(
        s.cash >= 0 && s.unallocated >= 0 && s.fee_credit >= 0 && s.principal >= 0,
        "{at}: negative balance"
    );
    assert!(agents.values().iter().all(|a| a.credit >= 0), "{at}: negative credit");
    assert!(w.balance(&w.vault) >= s.cash, "{at}: cash is overstated");
    assert_eq!(
        agents.values().iter().map(|a| a.open_channels).sum::<u32>(),
        open.len() as u32,
        "{at}"
    );
    assert_eq!(
        w.balance(&w.alice.address) + w.balance(&w.bob.address),
        0,
        "{at}: an agent holds tokens"
    );
    if !rough {
        // Every token is accounted for: only a remainder too small to split is left over.
        let spare = assets(w) - s.principal - credits - s.unallocated - s.fee_credit;
        assert!(
            (0..MIN_SPLIT + RESERVE).contains(&spare),
            "{at}: {spare} is unaccounted for"
        );
    }
}

macro_rules! fuzz {
    ($($name:ident: $first:expr, $rough:expr;)*) => {$(
        #[test]
        fn $name() {
            let mut reached = Reached::default();
            for seed in $first..$first + 10 {
                run(seed, 150, $rough, &mut reached);
            }
            let Reached { spent, refunded, protected, over_limit, withdrawn, rejoined } = reached;
            assert!(spent > 60 && refunded > 25 && over_limit > 5 && withdrawn > 20 && rejoined > 3, "{reached:?}");
            assert!(!$rough || protected > 20, "{reached:?}");
        }
    )*};
}

// Split so that the test runner uses every core: 6,000 steps in total.
fuzz! {
    random_calls_with_steady_yield_1: 0, false;
    random_calls_with_steady_yield_2: 100, false;
    random_calls_with_losses_1: 200, true;
    random_calls_with_losses_2: 300, true;
}
