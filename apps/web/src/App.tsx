import { ContractError, Vault, VaultErrorCode, createVault, testnet, type AgentRecord, type Signer } from '@nibble/core'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AgentCard } from './components/AgentCard.tsx'
import { AgentDialog, type AgentForm } from './components/AgentDialog.tsx'
import { Payments } from './components/Payments.tsx'
import { KINDS } from './components/Pet.tsx'
import { Scene } from './components/Scene.tsx'
import { Button, Dialog, useGlide } from './components/ui.tsx'
import { VaultCard } from './components/VaultCard.tsx'
import { useDemo, useSales } from './lib/demo.ts'
import { explorer, factory, testAssets } from './lib/deployment.ts'
import { explain } from './lib/errors.ts'
import { money, nearLimit, requests, short, usedPercent } from './lib/format.ts'
import { saveName, savedName } from './lib/names.ts'
import { useVault } from './lib/vault.ts'
import { connect, disconnect, findVaults, getTestTokens, loadFunds, rememberVault, type Funds } from './lib/wallet.ts'

const DEFAULT_PRICE = '0.001'
const REFRESH_MS = 5_000

type Notice = { kind: 'busy' | 'done' | 'failed'; text: string; hash?: string }
type Open = { type: 'stop'; agent: AgentRecord } | { type: 'stopAll' } | { type: 'add' } | { type: 'edit'; agent: AgentRecord } | null

export function App() {
  const { demo, failed } = useDemo()
  const { sales, connected } = useSales()
  const [signer, setSigner] = useState<Signer | null>(null)
  const [mine, setMine] = useState<string>()
  const [watching, setWatching] = useState<'demo' | 'mine'>('demo')
  const [funds, setFunds] = useState<Funds | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [open, setOpen] = useState<Open>(null)
  const [dismissed, setDismissed] = useState<string[]>([])

  const address = watching === 'mine' ? mine : demo?.vault
  const { snapshot, stale, refresh } = useVault(address)
  const owned = !!signer && snapshot?.owner === signer.address
  const busy = notice?.kind === 'busy'
  const vault = useMemo(() => (address && signer ? new Vault(address, { signer }) : null), [address, signer])

  const reloadFunds = useCallback(async () => {
    if (signer) setFunds(await loadFunds(signer.address))
  }, [signer])
  useEffect(() => void reloadFunds(), [reloadFunds])

  /** Runs one action of the owner and tells how it went. */
  const act = async (text: string, done: string, action: () => Promise<{ hash: string } | void>) => {
    setOpen(null)
    setNotice({ kind: 'busy', text })
    let result: Notice
    try {
      const sent = await action()
      result = { kind: 'done', text: done, ...(sent ? { hash: sent.hash } : {}) }
    } catch (error) {
      console.error(error)
      result = { kind: 'failed', text: explain(error) }
    }
    // Buttons stay off until the new rules are on screen: the next change is based on them.
    await Promise.all([refresh(), reloadFunds().catch(() => {})])
    setNotice(result)
  }

  const connectWallet = async () => {
    try {
      const wallet = await connect()
      if (!wallet) return
      setSigner(wallet)
      const [newest] = await findVaults(wallet.address)
      setMine(newest)
      if (newest) setWatching('mine')
      setNotice(null)
    } catch (error) {
      setNotice({ kind: 'failed', text: explain(error) })
    }
  }
  const disconnectWallet = () => {
    void disconnect()
    setSigner(null)
    setMine(undefined)
    setFunds(null)
    setWatching('demo')
    setNotice(null)
  }

  const nameOf = (agent: string) =>
    demo?.agents.find((known) => known.address === agent)?.name ?? savedName(agent) ?? short(agent)
  const merchantName = (merchant: string) => (merchant === demo?.merchant.address ? demo.merchant.name : short(merchant))

  const openVault = () =>
    act('Opening your vault. Confirm in your wallet.', 'Your vault is open. Now deposit some USDC.', async () => {
      const { token, strategy } = testAssets
      const created = await createVault({ factory, token, strategy, signer: signer!, network: testnet })
      rememberVault(signer!.address, created.value)
      setMine(created.value)
      setWatching('mine')
      return created
    })

  const channelsOf = async (agent: AgentRecord) => {
    const found = await Promise.all(agent.merchants.map((merchant) => vault!.findChannel(agent.address, merchant)))
    return found.filter((channel) => channel !== undefined)
  }
  const stopAgent = (agent: AgentRecord) =>
    act(`Stopping ${nameOf(agent.address)}. Confirm in your wallet.`, `${nameOf(agent.address)} is stopped.`, async () => {
      const sent = await vault!.updateAgent(agent.address, { ...agent, active: false })
      await refresh()
      for (const channel of await channelsOf(agent)) {
        await vault!.startClose(channel).catch((error: unknown) => {
          throw new Error(`${nameOf(agent.address)} is stopped, but what it set aside is still with the merchant: ${explain(error)}`)
        })
      }
      return sent
    })
  const collect = (agent: AgentRecord) =>
    act('Collecting the leftovers. Confirm in your wallet.', 'The leftovers are back in the vault.', async () => {
      let last: { hash: string } | undefined
      for (const channel of await channelsOf(agent)) {
        try {
          await vault!.startClose(channel)
        } catch (error) {
          // It is on its way already, which is what we want.
          if (!(error instanceof ContractError) || error.code !== VaultErrorCode.ChannelClosing) throw error
        }
        last = await vault!.reconcile(channel)
      }
      return last
    })
  const saveAgent = ({ address, name, rules }: AgentForm, isNew: boolean) => {
    saveName(address, name)
    void act('Saving. Confirm in your wallet.', isNew ? `${name || 'The agent'} can now spend yield.` : 'Saved.', () =>
      isNew ? vault!.addAgent(address, rules) : vault!.updateAgent(address, rules),
    )
  }

  // The contract sorts by address. Show the demo's agents in their own order.
  const rank = (agent: AgentRecord) => demo?.agents.findIndex((known) => known.address === agent.address) ?? -1
  const agents = (snapshot?.agents ?? []).toSorted((a, b) => rank(a) - rank(b))
  const paused = snapshot?.paused ?? false
  const price = demo?.merchant.price ?? DEFAULT_PRICE
  const ours = sales.filter((sale) => agents.some((agent) => agent.address === sale.agent))
  const kindOf = (agent: string) => KINDS[Math.max(0, agents.findIndex((known) => known.address === agent)) % KINDS.length]!
  const hurried = paused ? undefined : agents.find((agent) => nearLimit(agent) && !dismissed.includes(agent.address))
  const freeBps = 10_000 - agents.reduce((sum, { weightBps }) => sum + weightBps, 0)
  const simulated = snapshot?.strategy === testAssets.strategy

  return (
    <>
      <header className="relative overflow-hidden bg-deep text-white">
        {/* Rejoins the scene when another vault is shown, so its sales start afresh. */}
        <Scene key={address} seats={agents.map(({ address, active }) => ({ address, resting: paused || !active }))} sales={ours} />
        <div className="relative mx-auto max-w-[1240px] px-4 sm:px-10">
          <div className="flex flex-wrap items-center gap-3 py-4">
            <div className="mr-auto font-display text-[27px] font-bold">Nibble</div>
            {mine && (
              <div className="flex rounded-xl bg-white/15 p-1 text-[15px] font-semibold">
                {(['demo', 'mine'] as const).map((which) => (
                  <button
                    key={which}
                    type="button"
                    aria-pressed={watching === which}
                    onClick={() => setWatching(which)}
                    className="min-h-9 rounded-lg px-3 aria-pressed:bg-white aria-pressed:text-ink"
                  >
                    {which === 'demo' ? 'Demo vault' : 'My vault'}
                  </button>
                ))}
              </div>
            )}
            {signer ? (
              <Button look="gold" onClick={disconnectWallet} title="Disconnect">{short(signer.address)}</Button>
            ) : (
              <Button look="gold" onClick={connectWallet}>Connect wallet</Button>
            )}
          </div>
          <div className="flex max-w-[29rem] flex-col justify-center pt-3 pb-76 md:min-h-[430px] md:pt-6 md:pb-11">
            <h1 className="text-xl font-medium text-[#dcebdd]">Yield your agents can spend</h1>
            {snapshot ? (
              <>
                <Spendable key={address} units={agents.reduce((sum, { credit }) => sum + credit, 0n)} price={price} />
                <div className="mt-7 max-w-[23rem] rounded-2xl bg-white px-5 py-4 text-ink">
                  <p className="text-[15px] text-soft">{owned ? 'Your principal' : 'Principal'}</p>
                  <div className="font-display text-3xl font-semibold">{money(snapshot.state.principal)} USDC</div>
                  <p className="text-[15px] text-soft">Agents cannot touch this.</p>
                </div>
              </>
            ) : (
              <p className="mt-3 text-lg text-[#dcebdd]" role="status">
                {(failed && watching === 'demo') || stale ? 'Cannot reach the vault right now. Trying again…' : 'Reading the vault from Stellar…'}
              </p>
            )}
          </div>
        </div>
      </header>

      {paused ? (
        <Banner text={<><b className="font-semibold">All agents are stopped.</b> You can still withdraw your money.</>}>
          {owned && (
            <Button disabled={busy} onClick={() => act('Starting your agents. Confirm in your wallet.', 'Your agents can spend again.', () => vault!.unpause())}>
              Start them again
            </Button>
          )}
        </Banner>
      ) : hurried ? (
        <Banner
          text={
            <>
              <b className="font-semibold">
                {nameOf(hurried.address)} {hurried.dailyRemaining === 0n ? 'has reached its daily limit.' : 'is close to its daily limit.'}
              </b>{' '}
              It has set aside {usedPercent(hurried)}% of it for payments today. The limit renews at midnight UTC.
            </>
          }
        >
          {owned && <Button look="stop" onClick={() => setOpen({ type: 'stop', agent: hurried })}>Stop {nameOf(hurried.address)}</Button>}
          <Button onClick={() => setDismissed([...dismissed, hurried.address])}>Looks fine</Button>
        </Banner>
      ) : null}

      <main className="mx-auto max-w-[1240px] px-4 pb-14 sm:px-10">
        {stale && snapshot && <p role="status" className="pt-6 font-semibold text-amber">Stellar testnet does not answer. These are the last known numbers.</p>}
        <section className="pt-10">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h2 className="mr-auto text-[26px]">Agents</h2>
            {owned && (
              <>
                <Button disabled={busy || freeBps < 100} title={freeBps < 100 ? 'The agents already share all of the yield' : undefined} onClick={() => setOpen({ type: 'add' })}>
                  Add agent
                </Button>
                {agents.length > 0 && !paused && <Button look="stop" disabled={busy} onClick={() => setOpen({ type: 'stopAll' })}>Stop all</Button>}
              </>
            )}
          </div>
          {agents.length > 0 ? (
            <div className="grid gap-4 lg:grid-cols-3">
              {agents.map((agent) => (
                <AgentCard
                  key={agent.address}
                  agent={agent}
                  name={nameOf(agent.address)}
                  kind={kindOf(agent.address)}
                  price={price}
                  merchantName={merchantName}
                  paused={paused}
                  controls={
                    owned
                      ? {
                          busy,
                          onStop: () => setOpen({ type: 'stop', agent }),
                          onStart: () => act('Starting it again. Confirm in your wallet.', `${nameOf(agent.address)} can spend again.`, () => vault!.updateAgent(agent.address, { ...agent, active: true })),
                          onEdit: () => setOpen({ type: 'edit', agent }),
                          onCollect: () => collect(agent),
                        }
                      : null
                  }
                />
              ))}
            </div>
          ) : (
            <p className="rounded-3xl border-[1.5px] border-line p-6 text-soft">
              {!snapshot ? 'Loading…' : owned ? 'No agents yet. Add one and it can start paying with the yield.' : 'This vault has no agents.'}
            </p>
          )}
        </section>

        <div className="grid gap-9 pt-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
          <Payments
            sales={ours}
            connected={connected}
            merchant={demo?.merchant.name ?? 'the merchant'}
            describe={(agent) => ({ name: nameOf(agent), kind: kindOf(agent) })}
          />
          {snapshot && (
            <VaultCard
              wallet={signer?.address ?? null}
              owned={owned}
              hasVault={!!mine}
              state={snapshot.state}
              funds={funds}
              busy={busy}
              onConnect={connectWallet}
              onGetTokens={() => act('Getting test USDC. Your wallet may ask twice.', 'You have 50,000 test USDC.', () => getTestTokens(signer!))}
              onOpenVault={openVault}
              onShowMine={() => setWatching('mine')}
              onDeposit={(amount) => act('Depositing. Confirm in your wallet.', `Deposited ${money(amount)} USDC.`, () => vault!.deposit(amount))}
              onWithdraw={(amount) => act('Withdrawing. Confirm in your wallet.', `Withdrew ${money(amount)} USDC.`, () => vault!.withdraw(amount))}
              onClaim={() => act('Sending the yield. Confirm in your wallet.', 'The yield is in your wallet.', () => vault!.claimUnallocated(snapshot.state.unallocated))}
            />
          )}
        </div>
      </main>

      <footer className="bg-deep text-[15px] text-mist">
        <div className="mx-auto flex max-w-[1240px] flex-wrap justify-between gap-x-8 gap-y-2 px-4 py-6 sm:px-10">
          <p>Running on Stellar testnet with test tokens.{simulated && ' The yield in this vault is simulated.'}</p>
          <p className="flex gap-5">
            {address && <a className="underline" href={explorer('contract', address)}>Vault on Stellar Expert</a>}
            <a className="underline" href="https://github.com/web3xDev/nibble">GitHub</a>
          </p>
        </div>
      </footer>

      {notice && (
        <div role="status" className={`fixed inset-x-4 bottom-4 z-10 mx-auto flex max-w-xl flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl px-5 py-3 text-white shadow-lg ${notice.kind === 'failed' ? 'bg-stop' : 'bg-ink'}`}>
          <p className="min-w-0 flex-1">{notice.text}</p>
          {notice.hash && <a className="underline" href={explorer('tx', notice.hash)} target="_blank" rel="noreferrer">See transaction</a>}
          {!busy && <button type="button" className="min-h-11 font-semibold" onClick={() => setNotice(null)}>Close</button>}
        </div>
      )}

      {open?.type === 'stop' && (
        <Confirm title={`Stop ${nameOf(open.agent.address)}?`} action="Stop" onClose={() => setOpen(null)} onConfirm={() => stopAgent(open.agent)}>
          It cannot take any more yield from the vault.
          {open.agent.openChannels > 0 && ' Your wallet asks a second time to call back what it set aside with a merchant. Until the merchant has collected, up to 5 minutes, that small amount can still be spent.'}
        </Confirm>
      )}
      {open?.type === 'stopAll' && (
        <Confirm title="Stop all agents?" action="Stop all" onClose={() => setOpen(null)} onConfirm={() => act('Stopping all agents. Confirm in your wallet.', 'All agents are stopped.', () => vault!.pause())}>
          No agent can take yield until you start them again. Small amounts already set aside with a merchant can still be spent. You can still withdraw your money.
        </Confirm>
      )}
      {(open?.type === 'add' || open?.type === 'edit') && (
        <AgentDialog
          {...(open.type === 'edit'
            ? {
                agent: open.agent,
                name: savedName(open.agent.address) ?? '',
                onRemove: () => act('Removing it. Confirm in your wallet.', 'The agent is removed. Its unspent yield is yours.', () => vault!.removeAgent(open.agent.address)),
              }
            : {})}
          freeBps={freeBps}
          suggestedMerchant={demo?.merchant.address}
          onSave={(form) => saveAgent(form, open.type === 'add')}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}

function Spendable({ units, price }: { units: bigint; price: string }) {
  const shown = useGlide(units, REFRESH_MS)
  return (
    <>
      <div className="mt-1 font-display text-[clamp(3.4rem,8vw,5.25rem)] leading-tight font-bold whitespace-nowrap">
        {money(shown)} <small className="text-[0.4em] font-semibold">USDC</small>
      </div>
      <p className="text-lg text-[#dcebdd]">
        Pays for {requests(shown, price)} requests at {price} USDC each
      </p>
    </>
  )
}

function Banner({ text, children }: { text: ReactNode; children: ReactNode }) {
  return (
    <div className="bg-honey text-[#3a2600]">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-3 px-4 py-3.5 sm:px-10">
        <p className="flex-[1_1_18rem]">{text}</p>
        {children}
      </div>
    </div>
  )
}

function Confirm({ title, action, children, onConfirm, onClose }: { title: string; action: string; children: ReactNode; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="mt-2.5 mb-5">{children}</p>
      <div className="grid grid-cols-2 gap-2.5">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="danger" onClick={onConfirm}>{action}</Button>
      </div>
    </Dialog>
  )
}
