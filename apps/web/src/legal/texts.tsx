import type { ReactNode } from 'react'
import type { Kind } from '../shared/Pet.tsx'
import { GITHUB } from '../shared/links.ts'

type Text = { title: string; lead: string; pet: Kind; points: [title: string, text: ReactNode][] }

export const TEXTS: Record<'terms' | 'privacy', Text> = {
  terms: {
    title: 'Terms',
    lead: 'Nibble is a testnet beta. Everything here uses test money with no real value. Don’t send real funds to any address you see here.',
    pet: 'hedgehog',
    points: [
      ['You are in control', 'Your vault belongs to your wallet. Only you can withdraw your deposit. We can’t move it, freeze it or recover it.'],
      ['Keep your keys safe', 'We never see your wallet’s keys or your agents’ secret keys, so we can’t replace a lost one.'],
      ['Things can go wrong', 'The contracts have not been audited. Yield is not guaranteed, and a loss in the yield source can reduce your deposit.'],
      ['Our fee', 'Nibble keeps 5% of the yield. Never a part of your deposit.'],
      ['No warranty', 'Nibble is provided as it is. It can change or stop at any time. The code is open source under Apache 2.0.'],
    ],
  },
  privacy: {
    title: 'Privacy',
    lead: 'No accounts, no cookies, no tracking. We don’t ask for your name or email.',
    pet: 'rabbit',
    points: [
      ['What stays in your browser', 'The names you give your agents, the vaults you opened and the wallet you connected. Clear your browser data to remove them.'],
      ['What is public', 'Everything on Stellar is public and permanent: your wallet address, your vaults and their transactions.'],
      ['What our server keeps', 'When an agent buys from our demo price service: its public address, its payment channel and what it paid.'],
      ['Who else is involved', 'Our host, Railway, may log IP addresses. The app also connects to Stellar’s testnet server, your wallet, and Stellar Wallets Kit for the wallet logos.'],
      ['Questions?', <a href={`${GITHUB}/issues`} className="font-semibold link">Open an issue on GitHub</a>],
    ],
  },
}
