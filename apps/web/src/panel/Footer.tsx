import { GITHUB, PRIVACY, TERMS } from '../shared/links.ts'
import { Logo } from '../shared/Logo.tsx'

/** `vault` is the explorer page of the vault on screen. */
export function Footer({ vault }: { vault?: string }) {
  const links = [['Guide', `${GITHUB}#use-it`], ['Source code', GITHUB], ['Terms', TERMS], ['Privacy', PRIVACY], ...(vault ? [['This vault on testnet', vault]] : [])]
  return (
    <footer className="bg-forest text-[15px] text-white">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-7 gap-y-1 px-4 py-4 sm:px-10">
        <a href="/" className="text-2xl"><Logo /></a>
        <p>Testnet beta</p>
        <nav aria-label="Links" className="flex flex-wrap gap-x-6 max-md:w-full md:ml-auto">
          {links.map(([label, target]) => (
            <a key={label} href={target} className="py-2.5 quiet-link hover:text-sky">
              {label}
            </a>
          ))}
        </nav>
      </div>
    </footer>
  )
}
