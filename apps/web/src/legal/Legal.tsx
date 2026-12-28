import { Footer } from '../landing/Footer.tsx'
import { Logo } from '../shared/Logo.tsx'
import { Pet } from '../shared/Pet.tsx'
import { APP, PRIVACY, TERMS } from '../shared/links.ts'
import { TEXTS } from './texts.tsx'

const PAGES = [['terms', TERMS], ['privacy', PRIVACY]] as const

export function Legal({ page }: { page: keyof typeof TEXTS }) {
  const { title, lead, pet, points } = TEXTS[page]
  return (
    <div className="flex min-h-svh flex-col">
      <header className="overflow-hidden bg-linear-to-b from-sky to-peach">
        <nav aria-label="Nibble" className="mx-auto flex max-w-[1240px] items-center px-4 py-4 sm:px-10">
          <a href="/" className="mr-auto text-[28px]"><Logo /></a>
          <a href={APP} className="puffy inline-flex min-h-11 items-center rounded-[1.15rem] px-4.5 text-[17px] font-semibold text-white [--edge:#14592f] [--face:var(--color-forest)]">
            Open app
          </a>
        </nav>
        <div className="mx-auto flex max-w-[1000px] items-end justify-between gap-8 px-4 pt-6 sm:px-10">
          <div className="pb-10">
            <nav aria-label="Terms and privacy" className="flex gap-2">
              {PAGES.map(([name, target]) => (
                <a
                  key={name}
                  href={target}
                  aria-current={name === page ? 'page' : undefined}
                  className={`rounded-full px-4 py-2 font-semibold ${name === page ? 'bg-ink text-white' : 'bg-white/60 hover:bg-white'}`}
                >
                  {TEXTS[name].title}
                </a>
              ))}
            </nav>
            <h1 className="mt-5 text-[clamp(2.6rem,6vw,4.4rem)] font-bold">{title}</h1>
            <p className="mt-2 max-w-[32em] text-lg text-pretty">{lead}</p>
          </div>
          <Pet kind={pet} blinking className="hidden w-46 shrink-0 sm:block" />
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1000px] flex-1 px-4 pt-6 pb-20 sm:px-10">
        {points.map(([name, text]) => (
          <section key={name} className="grid gap-x-10 gap-y-1 border-b-[1.5px] border-line py-7 last:border-0 sm:grid-cols-[17rem_1fr]">
            <h2 className="text-[22px]">{name}</h2>
            <p className="text-[17px]">{text}</p>
          </section>
        ))}
      </main>
      <Footer />
    </div>
  )
}
