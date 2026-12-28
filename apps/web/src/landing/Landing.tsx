import { useEffect, type ComponentProps, type ReactNode } from 'react'
import app from './app.webp'
import { Calculator } from './Calculator.tsx'
import { Code } from './Code.tsx'
import { Growing, Heist, Planting, Spending } from './drawings.tsx'
import { Footer } from '../shared/Footer.tsx'
import { APP, GITHUB } from '../shared/links.ts'
import { Orchard } from './Orchard.tsx'

const BLOCKED_THEFT = 'https://stellar.expert/explorer/testnet/tx/5a0d4b839f44d59a00dc63db7f850f1ad78397d996882cbfb6376d0d2a087ef8'

const STEPS = [
  { title: 'You deposit USDC', picture: <Planting />, look: 'bg-[#d5e8fb]', text: 'It is your principal. Only you can withdraw it, and agents have no way to reach it.' },
  { title: 'The vault earns yield', picture: <Growing />, look: 'bg-[#ffe9b0]', text: 'The deposit is lent out in a pool, which carries its own risk. The yield is split between your agents by the shares you set.' },
  { title: 'Agents spend the yield', picture: <Spending />, look: 'bg-[#ffd9c9]', text: 'They pay per request, up to a daily limit, and only at merchants you approved. Unspent yield comes back.' },
]

const ATTEMPTS = [
  { what: 'Take your savings', result: 'Blocked' },
  { what: 'Pay themselves', result: 'Blocked' },
  { what: 'Go over the daily limit', result: 'Blocked' },
  { what: 'Shop at merchants you approved', result: 'Until you stop the agent' },
]

export function Landing() {
  // The page is drawn after it loads, too late for the browser to find the section a link points to.
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [])

  return (
    <>
      <header className="flex min-h-svh flex-col overflow-hidden bg-linear-to-b from-sky from-25% to-peach to-85% text-center">
        <Wide className="relative z-1 w-full">
          <nav className="flex items-center gap-x-6 py-4 text-left">
            <b className="mr-auto font-display text-[28px]">Nibble</b>
            {[['How it works', '#how'], ['Safety', '#safety'], ['Developers', '#developers']].map(([label, target]) => (
              <a key={target} href={target} className="hidden py-2.5 font-semibold hover:underline sm:block">
                {label}
              </a>
            ))}
            <Action href={APP} className="min-h-11! px-4.5!">Open app</Action>
          </nav>
          <h1 className="mx-auto mt-[clamp(1.1rem,2vw,1.75rem)] max-w-[13em] text-[clamp(2.6rem,min(6.4vw,10svh),6rem)] leading-[1.08] font-bold text-balance">
            Your{' '}
            <span className="mx-[0.04em] mb-[0.12em] inline-block -rotate-[2.5deg] rounded-[0.28em] border-[0.045em] border-bark bg-white px-[0.2em] pb-[0.06em] leading-[1.05] shadow-[0_0.075em_0_var(--color-bark)]">
              agents
            </span>{' '}
            nibble the yield. Never the savings.
          </h1>
          <p className="mx-auto mt-4 mb-6 max-w-[33em] text-[clamp(1.1rem,1.7vw,1.3rem)]">
            Put USDC in a vault on Stellar. It earns yield, and your AI agents pay for APIs and data with that yield only.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Action href={APP}>Watch it live</Action>
            <Action href={GITHUB} light>View on GitHub</Action>
          </div>
        </Wide>
        {/* The picture takes the rest of the screen. On phones it is larger, and moved so that all the animals fit. */}
        <Orchard className="mt-5 min-h-52 w-[118%] flex-1 basis-0 translate-x-[5%] self-center sm:w-full sm:translate-x-0" />
      </header>

      <main>
        <Band id="how">
          <Title>One deposit, a budget that grows back</Title>
          <ol className="mt-9 grid gap-5 lg:grid-cols-3">
            {STEPS.map(({ title, picture, look, text }) => (
              <li key={title} className={`overflow-hidden rounded-[1.6rem] ${look}`}>
                {picture}
                <div className="px-6 pt-5 pb-7">
                  <h3 className="text-[25px]">{title}</h3>
                  <p className="mt-2">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </Band>

        <Band className="bg-[#dff0d6]" columns>
          <div>
            <Title>How much could they nibble?</Title>
            <Lead>
              At a tenth of a cent per request, even a modest deposit keeps an agent busy. The deposit stays yours: take it back whenever the
              yield source has the funds free.
            </Lead>
          </div>
          <Calculator />
        </Band>

        <Band id="safety" columns>
          <div className="order-last h-75 overflow-hidden rounded-[1.75rem] bg-[#d9dfe8] lg:order-first lg:h-100">
            <Heist />
          </div>
          <div>
            <Title>What if someone steals your agent’s key?</Title>
            <Lead>The contract checks every spend. At worst, a thief uses up the agent’s daily allowance and the few XLM it holds for fees.</Lead>
            <ul className="mt-6">
              {ATTEMPTS.map(({ what, result }) => (
                <li key={what} className="flex items-center justify-between gap-4 border-t-[1.5px] border-line py-4 text-lg">
                  {what}
                  <span className={`shrink-0 rounded-full px-3 py-1 text-[15px] font-semibold ${result === 'Blocked' ? 'bg-[#dff0d6] text-[#14522c]' : 'bg-honey text-[#5b3a00]'}`}>
                    {result}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[15px] text-soft">
              See a stolen key <a href={BLOCKED_THEFT} className="font-semibold underline">fail to withdraw the savings</a> on Stellar testnet.
            </p>
          </div>
        </Band>

        <Band id="developers" className="bg-forest text-white" columns>
          <div>
            <Title>A fetch that pays for itself</Title>
            <Lead>
              Your agent gets one function that pays when an API asks for money. Your API needs one line to charge for an answer. Payments run over
              Stellar’s MPP channels, so thousands of requests settle in a few transactions.
            </Lead>
            <Action href={`${GITHUB}#use-it`} light className="mt-6">Read the guide</Action>
          </div>
          <Code />
        </Band>

        <section className="pt-[clamp(3.5rem,7vw,6rem)] text-center">
          <Wide>
            <Title>Bring your own agents</Title>
            <p className="mx-auto mt-3.5 mb-6 max-w-[36em] text-lg text-balance">Connect up to 20 to a vault. Give each one a daily limit, choose who it can pay, and stop it whenever you want.</p>
            <Action href={APP}>Open app</Action>
            <a
              href={APP}
              tabIndex={-1}
              aria-hidden="true"
              className="mx-auto mt-12 block max-w-[1000px] overflow-hidden rounded-t-[1.4rem] border-[2.5px] border-b-0 border-bark"
            >
              <span className="flex gap-1.5 border-b-[2.5px] border-bark bg-honey px-4 py-3">
                {[0, 1, 2].map((dot) => <i key={dot} className="size-2.5 rounded-full bg-bark" />)}
              </span>
              <img src={app} alt="" width="2048" height="710" loading="lazy" className="block w-[45rem] max-w-none sm:w-full" />
            </a>
          </Wide>
        </section>
      </main>

      <Footer />
    </>
  )
}

function Wide({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`mx-auto max-w-[1240px] px-4 sm:px-10 ${className}`}>{children}</div>
}

function Band({ className = '', columns, children, ...props }: ComponentProps<'section'> & { columns?: boolean }) {
  return (
    <section className={`py-[clamp(3.5rem,7vw,6rem)] ${className}`} {...props}>
      <Wide className={columns ? 'grid grid-cols-1 items-center gap-[clamp(1.75rem,5vw,4.5rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]' : ''}>{children}</Wide>
    </section>
  )
}

function Title({ children }: { children: ReactNode }) {
  return <h2 className="text-[clamp(2rem,4.6vw,3.1rem)] leading-[1.08] font-bold text-balance">{children}</h2>
}

function Lead({ className = '', children }: { className?: string; children: ReactNode }) {
  return <p className={`mt-4 max-w-[32em] text-[17px] ${className}`}>{children}</p>
}

function Action({ light, className = '', ...props }: ComponentProps<'a'> & { light?: boolean }) {
  const look = light ? 'bg-white text-ink hover:bg-cream' : 'bg-forest text-white hover:brightness-110'
  return <a className={`puffy inline-flex min-h-13 items-center justify-center rounded-[1.15rem] px-6 text-[17px] font-semibold ${look} ${className}`} {...props} />
}
