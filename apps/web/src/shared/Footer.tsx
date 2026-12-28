import { Acorn, DRAWINGS, type Kind } from './Pet.tsx'
import { APP, FACTORY, GITHUB } from './links.ts'

const COLUMNS = [
  {
    title: 'Product',
    links: [['Open app', APP], ['How it works', '/#how'], ['Safety', '/#safety']],
  },
  {
    title: 'Developers',
    links: [['Guide', `${GITHUB}#use-it`], ['Source code', GITHUB], ['Contracts on testnet', FACTORY]],
  },
  {
    title: 'Good to know',
    links: [['Limits', `${GITHUB}#what-is-simulated-unfinished-or-limited`], ['Tests', `${GITHUB}#tests`], ['Apache 2.0 license', `${GITHUB}/blob/main/LICENSE`]],
  },
] as const

/** `vault` is the explorer page of the vault on screen. */
export function Footer({ vault }: { vault?: string }) {
  return (
    <footer className="overflow-hidden bg-forest text-white">
      <div className="mx-auto max-w-[1240px] px-4 pt-[clamp(3rem,5vw,4.5rem)] sm:px-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-9 sm:grid-cols-3 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div className="col-span-2 sm:col-span-3 lg:col-span-1">
            <p className="font-display text-[26px] leading-tight font-semibold text-white">
              Small bites.
              <br />
              Savings untouched.
            </p>
            <p className="mt-3 max-w-[26em] text-[15px]">Runs on Stellar testnet, and the app’s vaults earn simulated yield. Not audited, so do not use real money.</p>
          </div>
          {COLUMNS.map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <h2 className="font-sans text-[15px] font-semibold text-white">{title}</h2>
              <ul className="mt-1.5">
                {[...links, ...(title === 'Developers' && vault ? [['This vault on testnet', vault] as const] : [])].map(([label, target]) => (
                  <li key={label}>
                    <a href={target} className="inline-block py-1.5 hover:text-sky hover:underline">
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <Wordmark />
      </div>
    </footer>
  )
}

/** The animals sit on the round parts of the letters, which hide their feet. */
const SEATS: [Kind, number, number][] = [
  ['hedgehog', 453, 30],
  ['rabbit', 691, 34],
  ['squirrel', 984, 26],
]

/** The name in huge letters, with a bite out of the N and an acorn for the dot on the i. */
function Wordmark() {
  return (
    <svg viewBox="24 0 1128 344" role="img" aria-label="Nibble" className="mt-10 block w-full">
      <mask id="bite" maskUnits="userSpaceOnUse" x="-20" y="0" width="1200" height="380">
        <rect x="-20" width="1200" height="380" fill="#fff" />
        <circle cx="266" cy="72" r="33" />
        <circle cx="276" cy="118" r="25" />
        <circle cx="222" cy="58" r="22" />
      </mask>
      {SEATS.map(([kind, x, y]) => (
        <g key={kind} transform={`translate(${x} ${y}) scale(.95)`}>
          {DRAWINGS[kind]}
        </g>
      ))}
      <text y="345" fontSize="400" textLength="1156" mask="url(#bite)" className="fill-sky font-display font-bold">
        Nıbble
      </text>
      <Acorn x={334} y={86} scale={2.5} />
      <path d="M262 44l9-5 5 9-8 5zM288 74l7-2 2 7-7 2zM246 22l6 2-2 7-6-2z" className="fill-sky" />
    </svg>
  )
}
