#!/usr/bin/env python3
"""Checks that the contract tests notice missing security checks.

Removes one check at a time from a copy of the contracts and runs the tests.
A mutation that "survives" means no test covers that check.
"""
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from queue import Queue

ROOT = Path(__file__).resolve().parent.parent
WORKERS = 4
VAULT = "vault"
SIM = "sim-strategy"
BLEND = "blend-strategy"
FACTORY = "vault-factory"


def drop(function, text, crate=VAULT):
    """Removes `text` from `function`."""
    return (f"{function}: drop `{text}`", crate, function, text, "")


def swap(function, old, new, crate=VAULT):
    return (f"{function}: `{old}` -> `{new}`", crate, function, old, new)


OWNER_AUTH = "ownable::enforce_owner_auth(&env)"
NO_AUTH = "ownable::get_owner(&env).unwrap()"

MUTATIONS = [
    *[
        swap(f, OWNER_AUTH, NO_AUTH)
        for f in ["deposit", "withdraw", "claim_unallocated", "add_agent", "update_agent", "remove_agent", "pause", "unpause"]
    ],
    drop("open_channel", "agent.require_auth();"),
    drop("top_up", "record.agent.require_auth();"),
    drop("close_start", "caller.require_auth();"),
    swap("close_start", "caller != record.agent &&", "false &&"),
    swap("close_start", "if record.closing", "if false"),
    swap("top_up", "if record.closing", "if false"),
    swap("open_channel", "!record.merchants.contains(&merchant)", "false"),
    swap("top_up", "!agent.merchants.contains(&record.merchant)", "false"),
    swap("open_channel", "env.storage().persistent().has(&open_key)", "false"),
    drop("open_channel", "record.open_channels += 1;"),
    drop("spend", "pausable::when_not_paused(self.env);"),
    drop("spend", "require_positive(self.env, amount);"),
    swap("spend", "if !agent.active", "if false"),
    swap("spend", "amount > agent.credit", "false"),
    drop("spend", "agent.credit -= amount;"),
    drop("spend", "agent.day_funded += amount;"),
    swap("spend", "agent.day_funded > agent.daily_limit", "false"),
    swap("spend", "agent.day_funded > agent.daily_limit", "agent.day_funded >= agent.daily_limit"),
    drop("spend", "self.require_principal_covered(assets - amount);"),
    swap("spend", "assets - amount", "assets"),
    drop("claim_unallocated", "ctx.require_principal_covered(assets - amount);"),
    drop("claim_fee", "ctx.require_principal_covered(assets - amount);"),
    drop("claim_fee", "ctx.state.fee_credit = 0;"),
    swap("claim_unallocated", "amount > ctx.state.unallocated", "false"),
    drop("claim_unallocated", "ctx.state.unallocated -= amount;"),
    swap("withdraw", "amount > ctx.state.principal", "false"),
    drop("withdraw", "ctx.state.principal -= amount;"),
    swap("withdraw", "assets >= ctx.state.principal", "true"),
    drop("add_agent", "ctx.accrue();"),
    drop("update_agent", "ctx.accrue();"),
    swap("add_agent", "ctx.agents.contains_key(agent.clone())", "false"),
    swap("add_agent", "ctx.agents.len() >= MAX_AGENTS", "false"),
    swap("remove_agent", "record.open_channels > 0", "false"),
    drop("remove_agent", "ctx.state.unallocated += record.credit;"),
    swap("put_agent", "agent.daily_limit < 0", "false"),
    swap("put_agent", "total > BPS as u64", "false"),
    swap("put_agent", "agent.merchants.len() > MAX_MERCHANTS", "false"),
    swap("accrue", "gross < MIN_SPLIT", "gross <= 0"),
    swap("accrue", "gross < MIN_SPLIT", "false"),
    swap("accrue", "+ self.state.fee_credit", ""),
    swap("accrue", "+ credits", ""),
    swap("reconcile", "client.balance() > 0", "false"),
    swap("reconcile", ".max(0)", ""),
    drop("reconcile", "ctx.state.cash += returned;"),
    drop("reconcile", "agent.credit += returned;"),
    drop("reconcile", "env.storage().persistent().remove(&DataKey::Channel(channel.clone()));"),
    swap("__constructor", "config.fee_bps > MAX_FEE_BPS", "false"),
    swap("__constructor", "config.refund_wait == 0", "false"),
    swap("require_principal_covered", "self.state.principal + ROUNDING_MARGIN", "self.state.principal"),
    swap("accrue", "- ROUNDING_RESERVE", ""),
    swap("__constructor", "config.refund_wait > MAX_REFUND_WAIT", "false"),
    swap("put_agent", "agent.weight_bps < MIN_WEIGHT_BPS", "false"),
    drop("deposit", "require_positive(&env, amount);"),
    drop("withdraw", "require_positive(&env, amount);"),
    drop("claim_unallocated", "require_positive(&env, amount);"),
    drop("fund", "require_positive(&env, amount);", SIM),
    drop("deposit", "require_positive(&env, amount);", SIM),
    drop("withdraw", "require_positive(&env, amount);", SIM),
    *[
        swap(function, ".publish(&env);", ";")
        for function in ("deposit", "withdraw", "open_channel", "top_up", "reconcile")
    ],
    drop("add_agent", "AgentUpdated { agent }.publish(&env);"),
    drop("update_agent", "AgentUpdated { agent }.publish(&env);"),
    drop("remove_agent", "AgentRemoved { agent }.publish(&env);"),
    drop("accrue", "Accrued { gross, fee }.publish(self.env);"),
    swap("create_vault", ".publish(&env);", ";", FACTORY),
    drop("load", "env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);"),
    drop("settle", "env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);", SIM),
    drop("save", "env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);", SIM),
    drop("put<V: IntoVal<Env, Val>>", "env.storage().persistent().extend_ttl(key, TTL_MIN, TTL_MAX);"),
    drop("save", "env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);", BLEND),
    drop("save", "env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);", BLEND),
    drop("deposit", "position.updated_at = env.ledger().timestamp();", SIM),
    swap("settle", "if earned > 0", "if true", SIM),
    drop("deposit", "vault.require_auth();", SIM),
    drop("deposit", "vault.require_auth();", BLEND),
    drop("deposit", "require_positive(&env, amount);", BLEND),
    drop("withdraw", "vault.require_auth();", SIM),
    drop("deposit", "position.amount += amount;", SIM),
    swap("withdraw", "position.amount < amount", "false", SIM),
    swap("settle", ".min(reserve)", "", SIM),
    swap("settle", ".min(max_yield - position.earned)", "", SIM),
    drop("withdraw", "vault.require_auth();", BLEND),
    swap("withdraw", "if left < 0", "if false", BLEND),
    swap("withdraw", "token.balance(&vault) - held != amount", "false", BLEND),
    drop("withdraw", "require_positive(&env, amount);", BLEND),
    swap("require_principal_covered", "self.state.principal + ROUNDING_MARGIN", "self.state.principal + 1"),
    swap("__constructor", "config.fee_bps > MAX_FEE_BPS", "config.fee_bps >= MAX_FEE_BPS"),
    swap("__constructor", "config.refund_wait > MAX_REFUND_WAIT", "config.refund_wait >= MAX_REFUND_WAIT"),
    swap("accrue", "self.config.fee_bps as i128 / BPS", "self.config.fee_bps as i128 / BPS + 1"),
    swap("reconcile", "record.funded - returned", "record.funded + returned"),
    *[
        swap(f, "let mut ctx = Ledger::load(&env);", "pausable::when_not_paused(&env); let mut ctx = Ledger::load(&env);")
        for f in ("claim_unallocated", "claim_fee")
    ],
    swap("load", "extend_ttl(TTL_MIN, TTL_MAX)", "extend_ttl(17_280, TTL_MAX)"),
    swap("load", "extend_ttl(TTL_MIN, TTL_MAX)", "extend_ttl(TTL_MIN, 17_280 * 8)"),
    swap("withdraw", "token.balance(&vault) - held", "token.balance(&vault) + held", BLEND),
    swap("deposit", "SUPPLY", "2", BLEND),
    swap("withdraw", "WITHDRAW", "3", BLEND),
    drop("create_vault", "owner.require_auth();", FACTORY),
    swap("create_vault", "&(owner.clone(), salt)", "&salt", FACTORY),
]


def mutate(source, function, old, new):
    # Private helpers can share a name with an entry point, so search forward
    # from every definition for the first body that has the text.
    start = -1
    while (start := source.find(f"fn {function}(", start + 1)) != -1:
        next_fn = source.find("\n    fn ", start + 1)
        next_pub = source.find("\n    pub fn ", start + 1)
        next_free = source.find("\nfn ", start + 1)
        end = min([p for p in (next_fn, next_pub, next_free) if p != -1] or [len(source)])
        at = source.find(old, start, end)
        if at != -1:
            return source[:at] + new + source[at + len(old):]
    raise SystemExit(f"mutation does not apply: {function}: {old}")


def run_tests(copy, crate, *extra):
    command = ["cargo", "test", "--offline", "-q", "-p", crate, "--lib", "--", *extra]
    return subprocess.run(command, cwd=copy, capture_output=True, text=True, timeout=600)


def check(copies, mutation):
    name, crate, function, old, new = mutation
    copy = copies.get()
    path = copy / "contracts" / crate / "src/lib.rs"
    original = path.read_text()
    try:
        path.write_text(mutate(original, function, old, new))
        result = run_tests(copy, crate, "--skip", "fuzz")
        if "could not compile" in result.stderr:
            outcome = "INVALID (does not compile)"
        elif result.returncode != 0:
            failed = [line for line in result.stdout.splitlines() if line.startswith("---- ")]
            outcome = f"caught by {len(failed)}"
        elif crate == VAULT and run_tests(copy, crate, "fuzz").returncode != 0:
            outcome = "caught (random test only)"
        else:
            outcome = "SURVIVED"
    finally:
        path.write_text(original)
        copies.put(copy)
    print(f"{outcome:27} {crate}/{name}", flush=True)
    return outcome


def main():
    wanted = sys.argv[1:]
    mutations = [m for m in MUTATIONS if not wanted or any(w in f"{m[1]}/{m[0]}" for w in wanted)]
    with tempfile.TemporaryDirectory() as temporary:
        copies = Queue()
        for index in range(WORKERS):
            copy = Path(temporary) / str(index)
            shutil.copytree(ROOT, copy, ignore=shutil.ignore_patterns("node_modules", "test_snapshots", "release", ".git"))
            wasm = ROOT / "target/wasm32v1-none/release/vault.wasm"
            (copy / "target/wasm32v1-none/release").mkdir(parents=True, exist_ok=True)
            shutil.copy(wasm, copy / "target/wasm32v1-none/release")
            copies.put(copy)
        # A mutation only counts as caught if the tests pass without it.
        for crate in sorted({m[1] for m in mutations}):
            if run_tests(copy, crate).returncode != 0:
                raise SystemExit(f"The tests of {crate} fail without any mutation")
        with ThreadPoolExecutor(WORKERS) as pool:
            outcomes = list(pool.map(lambda m: check(copies, m), mutations))
    missed = [o for o in outcomes if not o.startswith("caught")]
    print(f"\n{len(outcomes) - len(missed)} of {len(outcomes)} mutations caught")
    sys.exit(bool(missed))


if __name__ == "__main__":
    main()
