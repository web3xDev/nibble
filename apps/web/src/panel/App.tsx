import { ContractError, Vault, VaultErrorCode, createVault, testnet, type AgentRecord, type Signer } from '@nibble/core'
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { AgentCard } from './AgentCard.tsx'
import { AgentDialog, type AgentForm } from './AgentDialog.tsx'
import { ConnectDialog, KeyDialog } from './ConnectDialogs.tsx'
import { MoreAgents, shownAgents } from './MoreAgents.tsx'
import { Progress, type Notice, type Phase } from './Progress.tsx'
import { Payments } from './Payments.tsx'
import { Footer } from './Footer.tsx'
import { Logo } from '../shared/Logo.tsx'
import { KINDS } from '../shared/Pet.tsx'
import { Scene } from './Scene.tsx'
import { Blank, Button, Dialog, useGlide } from './ui.tsx'
import { OpenVault, Steps } from './Start.tsx'
import { VaultCard } from './VaultCard.tsx'
import { WalletMenu } from './WalletMenu.tsx'
import { useDemo, useSales } from './demo.ts'
import { blend, explorer, factory, testAssets } from './deployment.ts'
import { explain } from './errors.ts'
import { fineMoney, money, nearLimit, requests, short, statusOf, usedPercent } from './format.ts'
import { saveName, savedName } from './names.ts'
import { invitedAgent, forgetInvitation } from './invitation.ts'
import { useVault, type Snapshot } from './vault.ts'
import { connect, createAgentAccount, disconnect, findVault, getTestTokens, loadFunds, reconnect, rememberVault, wasConnected, type Funds } from './wallet.ts'

const DEFAULT_PRICE = '0.001'
const REFRESH_MS = 5_000
const NOTICE_MS = 8_000

type Task = {
  /** Names the button that shows the progress. */
  id: string
  /** Shown while the wallet asks. */
  task: string
  done: string
  /** Title for when it did not work. The reason goes below it. */
  failed: string
}
type NewKey = { address: string; secret: string }
type Open = { type: 'stop'; agent: AgentRecord } | { type: 'stopAll' } | { type: 'add' } | { type: 'connect'; agent: AgentRecord } | ({ type: 'key' } & NewKey) | { type: 'edit'; agent: AgentRecord } | null

/** Tells the notice on screen when the wallet asks, and when it has answered. */
function showingPhases(signer: Signer, update: Dispatch<SetStateAction<Notice | null>>): Signer {
  const enter = (phase: Phase) => update((notice) => (notice?.kind === 'busy' ? { ...notice, phase } : notice))
  return {
    ...signer,
    async sign(transaction) {
      enter('wallet')
      const signed = await signer.sign(transaction)
      enter('sending')
      return signed
    },
  }
}

export function App() {
  const { demo, failed } = useDemo()
  const { sales, settlements, connected } = useSales()
  const [signer, setSigner] = useState<Signer | null>(null)
  const [mine, setMine] = useState<string>()
  /** After a reload, until the wallet from before is back. */
  const [returning, setReturning] = useState(wasConnected)
  const [watching, setWatching] = useState<'demo' | 'mine'>(returning ? 'mine' : 'demo')
  const [funds, setFunds] = useState<Funds | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [open, setOpen] = useState<Open>(null)
  const [dismissed, setDismissed] = useState<string[]>([])
  const [showAll, setShowAll] = useState(false)
  /** An agent that asks to be added, from the link it gave its owner. */
  const [invited, setInvited] = useState(invitedAgent)
  /** Made for an agent that is not in the vault yet. Kept when adding fails, because it may still arrive. */
  const [newKey, setNewKey] = useState<NewKey | null>(null)
  const agentList = useRef<HTMLElement>(null)

  const address = watching === 'mine' ? mine : demo?.vault
  const { snapshot, stale, refresh } = useVault(address)
  const owned = !!signer && snapshot?.owner === signer.address
  /** Our vault, shown until someone opens their own. */
  const isDemo = watching === 'demo' && !owned
  /** The demo always has one agent of each kind, so they can be drawn before the vault is read. */
  const isLoadingDemo = isDemo && !snapshot
  /** The wallet has no vault yet. */
  const isNew = watching === 'mine' && !mine && !returning
  const running = returning ? 'connect' : notice?.kind === 'busy' ? notice.id : undefined
  const busy = !!running
  const vault = useMemo(() => (address && signer ? new Vault(address, { signer }) : null), [address, signer])

  const reloadFunds = useCallback(async () => {
    if (signer) setFunds(await loadFunds(signer.address))
  }, [signer])
  useEffect(() => void reloadFunds(), [reloadFunds])

  // Good news goes away by itself. Problems stay until they are read.
  useEffect(() => {
    if (notice?.kind !== 'done') return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  /** Runs one action of the owner and tells how it went. */
  const act = async ({ id, task, done, failed }: Task, action: () => Promise<{ hash: string } | void>) => {
    setOpen(null)
    setNotice({ kind: 'busy', id, task, phase: 'preparing' })
    let result: Notice
    try {
      const sent = await action()
      result = { kind: 'done', text: done, ...(sent ? { hash: sent.hash } : {}) }
    } catch (error) {
      console.error(error)
      result = { kind: 'failed', title: failed, reason: explain(error) }
    }
    // Buttons stay off until the new rules are on screen: the next change is based on them.
    await Promise.all([refresh(), reloadFunds().catch(() => {})])
    setNotice(result)
  }

  const enter = async (wallet: Signer) => {
    const vault = await findVault(wallet.address)
    setSigner(showingPhases(wallet, setNotice))
    setMine(vault)
  }
  useEffect(() => {
    if (!returning) return
    void reconnect().then(async (wallet) => {
      if (wallet) await enter(wallet)
      else setWatching('demo')
      setReturning(false)
    })
  }, [])

  const connectWallet = async () => {
    try {
      const wallet = await connect()
      if (!wallet) return
      setNotice({ kind: 'busy', id: 'connect', task: 'Looking for your vault.', phase: 'preparing' })
      await enter(wallet)
      setWatching('mine')
      setNotice(null)
    } catch (error) {
      setNotice({ kind: 'failed', title: 'Not connected', reason: explain(error) })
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

  const isAdded = !!invited && !!snapshot?.agents.some((agent) => agent.address === invited.address)
  const canAdd = owned && !!snapshot.state.principal
  // Everything is ready for the agent that asked, so only the owner's yes is missing.
  useEffect(() => {
    if (isAdded) {
      forgetInvitation()
      setInvited(null)
    } else if (invited && canAdd) setOpen({ type: 'add' })
  }, [invited, isAdded, canAdd])

  // Its owner needs the key as soon as the agent is there, however long that took.
  useEffect(() => {
    if (!newKey || !snapshot?.agents.some((agent) => agent.address === newKey.address)) return
    setOpen({ type: 'key', ...newKey })
    setNewKey(null)
  }, [newKey, snapshot])

  const showMine = () => {
    if (!signer && !returning) return void connectWallet()
    setWatching('mine')
    scrollTo({ top: 0 })
  }

  const nameOf = (agent: string) =>
    demo?.agents.find((known) => known.address === agent)?.name ?? savedName(agent) ?? short(agent)
  const merchantName = (merchant: string) => (merchant === demo?.merchant.address ? demo.merchant.name : short(merchant))

  const getTokens = () =>
    act({ id: 'tokens', task: 'Get test USDC. It may ask twice.', done: 'You have 50,000 test USDC', failed: 'No test USDC yet' }, () => getTestTokens(signer!))
  const openVault = () =>
    act({ id: 'open', task: 'Open your vault', done: 'Your vault is open', failed: 'Vault not opened' }, async () => {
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
    act({ id: `${agent.address} stop`, task: `Stop ${nameOf(agent.address)}`, done: `${nameOf(agent.address)} is stopped`, failed: 'Stopping did not finish' }, async () => {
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
    act({ id: `${agent.address} collect`, task: 'Collect the leftovers', done: 'The leftovers are back in the vault', failed: 'Not collected' }, async () => {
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
  const keyForNew = async () => {
    if (newKey) return newKey
    const made = await createAgentAccount()
    setNewKey(made)
    return made
  }
  const saveAgent = ({ address, name, rules }: AgentForm, isNew: boolean) => {
    // The new agent could be among those that are put away.
    if (isNew) setShowAll(true)
    // "Stop all" stops the vault itself, also for agents that come later. With nobody left in it, that has no use.
    const restart = isNew && paused && agents.length === 0
    const task = isNew
      ? { id: 'add', task: `Add ${name || 'the agent'}${restart ? '. It asks twice.' : ''}`, done: `${name || 'The agent'} ${paused && !restart ? 'is added, but still stopped' : 'can now spend yield'}`, failed: 'Agent not added' }
      : { id: `${address} edit`, task: `Change ${name || 'the agent'}`, done: 'Saved', failed: 'Not saved' }
    void act(task, async () => {
      const agent = address ?? (await keyForNew()).address
      saveName(agent, name)
      if (restart) await vault!.unpause()
      return isNew ? vault!.addAgent(agent, rules) : vault!.updateAgent(agent, rules)
    })
  }

  // The contract sorts by address. Show the demo's agents in their own order.
  const rank = (agent: AgentRecord) => demo?.agents.findIndex((known) => known.address === agent.address) ?? -1
  const agents = (snapshot?.agents ?? []).toSorted((a, b) => rank(a) - rank(b))
  const shown = shownAgents(agents.length, showAll)
  // One or two agents leave room for the vault beside them. More fill the whole row.
  const hasFew = agents.length === 1 || agents.length === 2
  const toggleAgents = () => {
    setShowAll(!showAll)
    if (showAll) agentList.current?.scrollIntoView()
  }
  const paused = snapshot?.paused ?? false
  /** Who wakes up once the vault starts again. An agent that was stopped alone does not. */
  const waking = agents.filter(({ active }) => active)
  const startedText =
    waking.length === 0 ? 'Your vault is started again'
    : waking.length === agents.length ? 'Your agents can spend again'
    : waking.length === 1 ? `${nameOf(waking[0]!.address)} can spend again`
    : `${waking.length} agents can spend again`
  const price = demo?.merchant.price ?? DEFAULT_PRICE
  const ours = sales.filter((sale) => agents.some((agent) => agent.address === sale.agent))
  const status = (agent: AgentRecord) =>
    statusOf(agent, paused, ours.find((sale) => sale.agent === agent.address)?.at, Date.now())
  const kindOf = (agent: string) => KINDS[Math.max(0, agents.findIndex((known) => known.address === agent)) % KINDS.length]!
  const hurried = paused ? undefined : agents.find((agent) => nearLimit(agent) && !dismissed.includes(agent.address))
  const freeBps = 10_000 - agents.reduce((sum, { weightBps }) => sum + weightBps, 0)

  return (
    <>
      {invited && !isAdded && (
        <Banner
          text={
            <>
              <b className="font-semibold">{invited.name || 'Your agent'} asks for a budget.</b>{' '}
              {!signer ? 'Connect your wallet to approve it.' : isNew ? 'Open a vault first.' : owned && !canAdd ? 'Deposit first, so that there is yield to spend.' : 'It can spend only yield, up to the limit you set.'}
            </>
          }
        >
          {!signer ? (
            <Button look="main" working={running === 'connect' && 'Connecting…'} onClick={connectWallet}>Connect wallet</Button>
          ) : canAdd ? (
            <Button look="main" disabled={busy || freeBps < 100} working={running === 'add' && 'Adding…'} onClick={() => setOpen({ type: 'add' })}>Set its budget</Button>
          ) : null}
        </Banner>
      )}
      <header className="relative overflow-hidden bg-linear-to-b from-sky from-25% to-peach to-85%">
        {/* Rejoins the scene when another vault is shown, so its sales start afresh. */}
        <Scene key={address} seats={isLoadingDemo ? KINDS.map((kind) => ({ address: kind, asleep: false })) : agents.map((agent) => ({ address: agent.address, asleep: status(agent) !== 'awake' }))} sales={ours} />
        <div className="relative mx-auto max-w-[1240px] px-4 sm:px-10">
          <div className="flex flex-wrap items-center gap-3 py-4">
            <a href="/" className="mr-auto text-[28px]"><Logo /></a>
            {signer ? (
              <WalletMenu address={signer.address} onDisconnect={disconnectWallet} />
            ) : (
              <Button look="main" working={running === 'connect' && 'Connecting…'} onClick={connectWallet}>Connect wallet</Button>
            )}
          </div>
          <div className="flex max-w-[29rem] flex-col justify-center pt-3 pb-76 md:min-h-[430px] md:pt-6 md:pb-11">
            <div className="mb-6 flex self-start rounded-[0.9rem] bg-white/45 p-1 font-semibold">
              <Tab active={watching === 'demo'} onClick={() => setWatching('demo')}>Demo vault</Tab>
              <Tab active={watching === 'mine'} onClick={showMine}>
                {!mine && !returning && <Plus />}
                Your vault
              </Tab>
            </div>
            {isNew ? (
              <OpenVault funds={funds} busy={running} onGetTokens={getTokens} onOpenVault={openVault} />
            ) : (
              <>
                <h1 className="text-xl font-medium">Yield {isDemo ? 'the demo' : owned || watching === 'mine' ? 'your' : 'the'} agents can spend</h1>
                {snapshot ? (
                  <Spendable key={address} units={agents.reduce((sum, { credit }) => sum + credit, 0n)} price={price} />
                ) : (
                  <>
                    <div className={BIG}><Blank className="bg-white/50">100.00</Blank></div>
                    <p className="text-lg" role="status">
                      {(failed && watching === 'demo') || stale ? 'Cannot reach the vault right now. Trying again…' : 'Reading the vault from Stellar…'}
                    </p>
                  </>
                )}
                <Principal snapshot={snapshot} owned={owned} />
              </>
            )}
          </div>
        </div>
      </header>

      {paused && agents.length > 0 ? (
        <Banner
          text={<><b className="font-semibold">All agents are stopped.</b> You can still withdraw your money.</>}
        >
          {owned && (
            <Button look="main" disabled={busy} working={running === 'startAll' && 'Starting…'} onClick={() => act({ id: 'startAll', task: 'Start your agents', done: startedText, failed: 'Not started' }, () => vault!.unpause())}>
              Start them again
            </Button>
          )}
        </Banner>
      ) : owned && hurried ? (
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
          <Button look="stop" onClick={() => setOpen({ type: 'stop', agent: hurried })}>Stop {nameOf(hurried.address)}</Button>
          <Button onClick={() => setDismissed([...dismissed, hurried.address])}>Looks fine</Button>
        </Banner>
      ) : null}

      {/* Until the vault is there, the footer waits below the screen instead of jumping down. */}
      <main className={`mx-auto max-w-[1240px] px-4 pb-14 sm:px-10 ${snapshot || isNew ? '' : 'min-h-svh'}`}>
        {stale && snapshot && <p role="status" className="pt-6 font-semibold text-amber">Stellar testnet does not answer. These are the last known numbers.</p>}
        <div className="grid gap-x-9 gap-y-10 pt-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
          <section ref={agentList} className={`min-w-0 ${hasFew ? '' : 'lg:col-span-2'}`}>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h2 className="mr-auto text-[26px]">{isNew || (owned && snapshot && agents.length === 0) ? 'How to start' : isDemo ? 'Demo agents' : owned || watching === 'mine' ? 'Your agents' : 'Agents'}</h2>
              {owned && (
                <>
                  {/* Before the first agent, the steps below hold this button. */}
                  {agents.length > 0 && (
                    <Button look="main" disabled={busy || freeBps < 100} working={running === 'add' && 'Adding…'} title={freeBps < 100 ? 'The agents already share all of the yield' : undefined} onClick={() => setOpen({ type: 'add' })}>
                      Add agent
                    </Button>
                  )}
                  {agents.length > 0 && !paused && <Button look="stop" disabled={busy} working={running === 'stopAll' && 'Stopping…'} onClick={() => setOpen({ type: 'stopAll' })}>Stop all</Button>}
                </>
              )}
            </div>
            {isNew ? (
              <Steps current={funds?.balance ? 1 : 0} />
            ) : isLoadingDemo ? (
              <div className="grid gap-4 lg:grid-cols-3">
                {KINDS.map((kind, i) => (
                  <AgentCard key={kind} agent={null} name={demo?.agents[i]?.name} kind={kind} price={price} merchantName={merchantName} status="awake" controls={null} />
                ))}
              </div>
            ) : agents.length > 0 ? (
              <div className={`grid gap-4 ${agents.length === 1 ? '' : hasFew ? 'lg:grid-cols-2' : 'lg:grid-cols-3'}`}>
                {agents.slice(0, shown).map((agent) => (
                  <AgentCard
                    key={agent.address}
                    agent={agent}
                    name={nameOf(agent.address)}
                    kind={kindOf(agent.address)}
                    price={price}
                    merchantName={merchantName}
                    status={status(agent)}
                    wide={agents.length === 1}
                    controls={
                      owned
                        ? {
                            busy,
                            allStopped: paused,
                            doing: running?.startsWith(agent.address) ? running.split(' ')[1] : undefined,
                            onStop: () => setOpen({ type: 'stop', agent }),
                            onStart: () => act({ id: `${agent.address} start`, task: `Start ${nameOf(agent.address)}`, done: `${nameOf(agent.address)} can spend again`, failed: 'Not started' }, () => vault!.updateAgent(agent.address, { ...agent, active: true })),
                            onEdit: () => setOpen({ type: 'edit', agent }),
                            onConnect: () => setOpen({ type: 'connect', agent }),
                            onCollect: () => collect(agent),
                          }
                        : null
                    }
                  />
                ))}
              </div>
            ) : owned ? (
              <Steps current={snapshot?.state.principal ? 3 : 2}>
                {snapshot?.state.principal ? (
                  <Button look="main" disabled={busy} working={running === 'add' && 'Adding…'} onClick={() => setOpen({ type: 'add' })}>Add agent</Button>
                ) : (
                  <Button look="main" onClick={chooseAmount}>Choose an amount</Button>
                )}
              </Steps>
            ) : (
              <p className="rounded-3xl border-[1.5px] border-line p-6 text-soft">{snapshot ? 'This vault has no agents.' : 'Loading…'}</p>
            )}
            <MoreAgents count={agents.length} hidden={agents.slice(shown).map(({ address }) => kindOf(address))} onToggle={toggleAgents} />
          </section>

          {!isNew && (
            <>
              <Payments
                sales={ours}
                settlement={settlements.find(({ agent }) => agents.some(({ address }) => address === agent))}
                hasAgents={agents.length > 0}
                isLoading={!snapshot || !connected}
                connected={connected}
                merchant={demo?.merchant.name ?? 'the merchant'}
                describe={(agent) => ({ name: nameOf(agent), kind: kindOf(agent) })}
              />
              {(snapshot || !signer) && (
                <VaultCard
                  className={hasFew ? 'lg:col-start-2 lg:row-span-2 lg:row-start-1' : ''}
                  wallet={signer?.address ?? null}
                  owned={owned}
                  hasVault={!!mine}
                  state={snapshot?.state ?? null}
                  funds={funds}
                  busy={running}
                  onConnect={connectWallet}
                  onGetTokens={getTokens}
                  onShowMine={showMine}
                  onDeposit={(amount) => act({ id: 'deposit', task: `Deposit ${money(amount)} USDC`, done: `Deposited ${money(amount)} USDC`, failed: 'Not deposited' }, () => vault!.deposit(amount))}
                  onWithdraw={(amount) => act({ id: 'withdraw', task: `Withdraw ${money(amount)} USDC`, done: `Withdrew ${money(amount)} USDC`, failed: 'Not withdrawn' }, () => vault!.withdraw(amount))}
                  onClaim={() => act({ id: 'claim', task: 'Send the yield to your wallet', done: 'The yield is in your wallet', failed: 'Not sent' }, () => vault!.claimUnallocated(snapshot!.state.unallocated))}
                />
              )}
            </>
          )}
        </div>
      </main>

      <Footer vault={address && explorer('contract', address)} />

      <Progress notice={notice} onClose={() => setNotice(null)} />

      {open?.type === 'stop' && (
        <Confirm title={`Stop ${nameOf(open.agent.address)}?`} action="Stop" onClose={() => setOpen(null)} onConfirm={() => stopAgent(open.agent)}>
          It cannot take any more yield from the vault.
          {open.agent.openChannels > 0 && ' Your wallet asks a second time to call back what it set aside with a merchant. Until the merchant has collected, up to 5 minutes, that small amount can still be spent.'}
        </Confirm>
      )}
      {open?.type === 'stopAll' && (
        <Confirm title="Stop all agents?" action="Stop all" onClose={() => setOpen(null)} onConfirm={() => act({ id: 'stopAll', task: 'Stop all agents', done: 'All agents are stopped', failed: 'Not stopped' }, () => vault!.pause())}>
          No agent can take yield until you start them again. Small amounts already set aside with a merchant can still be spent. You can still withdraw your money.
        </Confirm>
      )}
      {open?.type === 'connect' && address && <ConnectDialog name={nameOf(open.agent.address)} vault={address} onClose={() => setOpen(null)} />}
      {open?.type === 'key' && <KeyDialog name={nameOf(open.address)} secret={open.secret} onClose={() => setOpen(null)} />}
      {(open?.type === 'add' || open?.type === 'edit') && (
        <AgentDialog
          {...(open.type === 'edit'
            ? {
                agent: open.agent,
                name: savedName(open.agent.address) ?? '',
                onRemove: () => act({ id: `${open.agent.address} remove`, task: `Remove ${nameOf(open.agent.address)}`, done: 'Removed. Its unspent yield is yours', failed: 'Not removed' }, () => vault!.removeAgent(open.agent.address)),
              }
            : { invited: invited ?? undefined })}
          freeBps={freeBps}
          suggestedMerchant={demo?.merchant.address}
          onSave={(form) => saveAgent(form, open.type === 'add')}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}

function chooseAmount() {
  const field = document.getElementById('amount')
  field?.scrollIntoView({ block: 'center' })
  field?.focus({ preventScroll: true })
}

function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className="flex min-h-10 items-center gap-1.5 rounded-[0.7rem] px-4 hover:bg-white/50 aria-pressed:bg-white">
      {children}
    </button>
  )
}

const Plus = () => (
  <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
    <path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
)

const BIG = 'mt-1 font-display text-[clamp(3.4rem,8vw,5.25rem)] leading-tight font-bold whitespace-nowrap'

function Spendable({ units, price }: { units: bigint; price: string }) {
  const shown = useGlide(units, REFRESH_MS)
  return (
    <>
      <div className={BIG}>
        {fineMoney(shown)} <small className="text-[0.4em] font-semibold">USDC</small>
      </div>
      <p className="text-lg">
        Pays for {requests(shown, price)} requests at {price} each
      </p>
    </>
  )
}

function Principal({ snapshot, owned }: { snapshot: Snapshot | null; owned: boolean }) {
  const isSimulated = snapshot?.strategy === testAssets.strategy
  return (
    <div className="mt-7 max-w-[23rem] rounded-2xl bg-white px-5 py-4">
      <p className="text-[15px] text-soft">{owned ? 'Your principal' : 'Principal'}</p>
      <div className="font-display text-3xl font-semibold">{snapshot ? `${money(snapshot.state.principal)} USDC` : <Blank>50,000.00 USDC</Blank>}</div>
      <p className="mt-0.5 flex items-center gap-1.5 text-[15px] text-soft">
        <Lock />
        Agents cannot touch this.
      </p>
      <p className="mt-3 flex justify-between gap-3 border-t-[1.5px] border-line pt-2.5 text-[15px]">
        <span className="text-soft">
          {isSimulated ? 'Earned, simulated' : 'Earned'}
          {snapshot?.strategy === blend.strategy && (
            <> on <a href={explorer('contract', blend.strategy)} className="text-ink link">Blend</a></>
          )}
        </span>
        <b className="font-semibold tabular-nums">{snapshot ? <Earned key={snapshot.address} units={snapshot.state.totalYield} /> : <Blank>0.0000 USDC</Blank>}</b>
      </p>
      <p className="mt-1 flex justify-between gap-3 text-[15px] text-soft">
        {snapshot ? `Nibble’s ${snapshot.feeBps / 100}% share` : <Blank>Nibble’s 5% share</Blank>}
        <span className="tabular-nums">
          {snapshot ? <Earned key={snapshot.address} units={(snapshot.state.totalYield * BigInt(snapshot.feeBps)) / 10_000n} /> : <Blank>0.0000 USDC</Blank>}
        </span>
      </p>
    </div>
  )
}

/** Mounted once the amount is known, so that it does not count up from zero. */
function Earned({ units }: { units: bigint }) {
  return <>{fineMoney(useGlide(units, REFRESH_MS))} USDC</>
}

function Lock() {
  return (
    <svg viewBox="0 0 48 48" className="size-5 shrink-0" aria-hidden="true">
      <path d="M15 22v-7a9 9 0 0 1 18 0v7" fill="none" stroke="#5b3620" strokeWidth="5" />
      <rect x="8" y="20" width="32" height="24" rx="7" fill="#f7b733" stroke="#5b3620" strokeWidth="3" />
      <path d="M24 29v8" stroke="#5b3620" strokeWidth="5" strokeLinecap="round" />
    </svg>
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
  // The browser would pick the first button, and Enter would then confirm.
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => cancel.current?.focus(), [])
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="mt-2.5 mb-5">{children}</p>
      <div className="grid grid-cols-2 gap-2.5">
        <Button look="danger" onClick={onConfirm}>{action}</Button>
        <Button ref={cancel} onClick={onClose}>Cancel</Button>
      </div>
    </Dialog>
  )
}
