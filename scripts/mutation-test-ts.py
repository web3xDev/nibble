#!/usr/bin/env python3
"""Checks that the tests notice when a protection is missing from the packages.

Removes one protection at a time from a copy of the project and runs
`npm test`. Pass words to run only the mutations that contain them.
"""
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AGENT, MERCHANT = "packages/agent/src/index.ts", "packages/merchant/src/index.ts"
NETWORK, PRICES = "packages/core/src/network.ts", "services/prices/src/index.ts"
CHANNEL, VAULT = "packages/core/src/channel.ts", "packages/core/src/vault.ts"
WORKERS = 4

# name, file, code to replace, replacement
MUTATIONS = [
    ("signs only once per request", AGENT, "if (authorization) throw new", "if (false) throw new"),
    ("signed price limit", AGENT, "    this.#checkAffordable(BigInt(amount))\n", ""),
    ("advertised price limit", AGENT, "    this.#checkAffordable(toUnits(terms.price))\n", ""),
    ("network check", AGENT, "terms.network !== this.#options.network.id", "false"),
    ("close URL on the same site", AGENT, "new URL(terms.closeUrl, origin).origin !== origin", "false"),
    ("own channel only", AGENT, "allowedChannels: [channel],", "allowUnpinnedChannel: true,"),
    ("payments take turns", AGENT, "    this.#queues.set(origin, next)\n", ""),
    ("no redirects", AGENT, "redirect: 'error'", "redirect: 'follow'"),
    ("forgotten totals", AGENT, "if ((await this.#signedTotal(channel)) !== undefined) return true", "return true"),
    ("closing channel is not reused", AGENT, "if (!state || state.closing) return false", ""),
    ("budget check", AGENT, "if (amount < price) {", "if (false) {"),
    ("stopped agent", AGENT, "if (!active) throw", "if (false) throw"),
    ("budget errors", AGENT, "OUT_OF_BUDGET.includes(error.code)", "false"),
    ("merchant errors", AGENT, "error.code === VaultErrorCode.MerchantNotAllowed", "false"),
    ("spent counter", AGENT, "this.#spent += ", "void "),
    ("channel kept until refunded", AGENT, "      const collected = await", "      await this.#forget(origin)\n      const collected = await"),
    ("channel remembered", AGENT, "    await this.#store.put(this.#originKey(origin), { channel, terms })\n", ""),
    ("one-sided close", AGENT, "if (!closed) await this.vault.startClose(channel)", ""),
    ("selling needs a payment", MERCHANT, "return payment.paid ? payment.respond(prepared ?? (await answer(request))) : payment.response", "return prepared ?? (payment.paid ? payment.respond(await answer(request)) : payment.response)"),
    ("no work without a payment", MERCHANT, "headers.has('Authorization') ? await answer(request.clone()) : undefined", "await answer(request.clone())"),
    ("failed answers are free", MERCHANT, "if (prepared && !prepared.ok) return prepared", ""),
    ("selling handles closing", MERCHANT, "if (method === 'POST' && new URL(url).pathname === this.#options.closePath) return this.handleClose(request)", ""),
    ("selling starts watching", MERCHANT, "void this.start().catch(logCloseFailure)", ""),
    ("challenge secret is one-way", MERCHANT, "return createHmac('sha256', keypair.rawSecretKey()).update('nibble payment challenges').digest('hex')", "return keypair.secret()"),
    ("challenge secret is secret", MERCHANT, "return createHmac('sha256', keypair.rawSecretKey()).update('nibble payment challenges').digest('hex')", "return keypair.publicKey()"),
    ("channel code", MERCHANT, "state.wasmHash !== CHANNEL_WASM_HASH", "false"),
    ("channel recipient", MERCHANT, "state.recipient !== this.address", "false"),
    ("channel token", MERCHANT, "state.token !== token", "false"),
    ("second token", MERCHANT, "!alsoAccept.includes(state.token)", "true"),
    ("refund wait", MERCHANT, "state.refundWait < minRefundWait", "false"),
    ("deposit covers the signature", MERCHANT, "if (needed > session.state.deposit) {\n      await", "if (false) {\n      await"),
    ("offered total counts", MERCHANT, "offered !== undefined && offered > signed + units", "false"),
    ("closing on chain", MERCHANT, "if (session.closing || session.state.closing || (", "if (("),
    ("failed close", MERCHANT, "session.state.closing || (await this.#isLatched(address))", "session.state.closing"),
    ("failed close is not listed", MERCHANT, "if (await this.#isLatched(address)) return []", ""),
    ("failed close is retried", MERCHANT, ".finally(() => delete session.closing)", ""),
    ("payments keep a channel active", MERCHANT, "    session.paidAt = Date.now()\n", ""),
    ("collects on a timer", MERCHANT, "setInterval(() => void this.watch(), WATCH_MS)", "setInterval(() => {}, WATCH_MS)"),
    ("stops payments while collecting", MERCHANT, "{ ...record, closing: true }", "{ ...record }"),
    ("keeps unpaid channels", MERCHANT, "    } else if (!closed) {\n      return null\n", ""),
    ("reports what was collected", MERCHANT, "hash ? BigInt(due!.amount) - withdrawn : withdrawn", "BigInt(due?.amount ?? 0)"),
    ("collects when asked for a closing channel", MERCHANT, "if (!session.closing) void this.#close(session).catch(logCloseFailure)", ""),
    ("collects closing channels", MERCHANT, "if (session.state.closing || latched || idle)", "if (latched || idle)"),
    ("collects idle channels", MERCHANT, "latched || idle)", "latched)"),
    ("finishes failed closes", MERCHANT, "latched || idle)", "idle)"),
    ("leaves active channels open", MERCHANT, "Date.now() - session.paidAt > this.#options.idleMs", "true"),
    ("watches the chain", MERCHANT, "    await this.#refresh(session, IDLE_REFRESH_MS)\n", ""),
    ("one transaction at a time", NETWORK, "  queues.set(signer.address, next)\n", ""),
    ("failed transactions", NETWORK, "result.status !== rpc.Api.GetTransactionStatus.SUCCESS", "false"),
    ("enough fee", NETWORK, "fee: MAX_INCLUSION_FEE", "fee: '100'"),
    ("known recipients", AGENT, "merchants && merchants[origin] !== terms.recipient", "false"),
    ("no needless top-up", AGENT, "state && total + (signed ? 0n : price) <= state.deposit", "false"),
    ("price before payment", PRICES, "if (!answer) return", "if (false) return"),
    ("close request signature", MERCHANT, "!verifies(session.state.key, message, signature)", "false"),
    ("close request age", MERCHANT, "if (!fresh || ", "if ("),
    ("channel balance", CHANNEL, "deposit: withdrawn + balance", "deposit: balance"),
    ("daily limit renews", VAULT, "agent.day === today ? ", "true ? "),
    ("daily limit left", VAULT, "agent.daily_limit - agent.day_funded :", "agent.daily_limit :"),
]


def check(mutation):
    name, file, old, new = mutation
    with tempfile.TemporaryDirectory() as temporary:
        copy = Path(temporary) / "nibble"
        copy.mkdir()
        for part in ("packages", "services", "apps", "deployments", "package.json", "node_modules"):
            source = ROOT / part
            if source.is_dir():
                # Workspace links are relative, so they resolve inside the copy.
                shutil.copytree(source, copy / part, symlinks=True) if part != "node_modules" else link_modules(source, copy / part)
            else:
                shutil.copy(source, copy / part)
        path = copy / file
        text = path.read_text()
        if old and text.count(old) != 1:
            raise SystemExit(f"mutation does not apply exactly once: {name}")
        path.write_text(text.replace(old, new) if old else text)
        result = subprocess.run(["npm", "test"], cwd=copy, capture_output=True, text=True, timeout=300)
    failed = [line for line in result.stdout.splitlines() if line.startswith("not ok")]
    # A file that does not even load is not a test that noticed something.
    if old and any(".test.ts" in line for line in failed):
        raise SystemExit(f"mutation does not run: {name}")
    if old:
        print(f"{'caught by ' + str(len(failed)) if failed else 'SURVIVED':14} {name}", flush=True)
    return bool(failed) or result.returncode != 0


def link_modules(source, target):
    target.mkdir()
    for entry in source.iterdir():
        if entry.name == "@nibble":
            shutil.copytree(entry, target / entry.name, symlinks=True)
        else:
            (target / entry.name).symlink_to(entry)


def main():
    wanted = sys.argv[1:]
    mutations = [m for m in MUTATIONS if not wanted or any(w in m[0] for w in wanted)]
    # A mutation only counts as caught if the tests pass without it.
    if check(("baseline", AGENT, "", "")):
        raise SystemExit("The tests fail without any mutation")
    with ThreadPoolExecutor(WORKERS) as pool:
        caught = list(pool.map(check, mutations))
    print(f"\n{sum(caught)} of {len(caught)} mutations caught")
    sys.exit(not all(caught))


if __name__ == "__main__":
    main()
