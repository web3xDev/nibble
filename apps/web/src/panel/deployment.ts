import deployment from '../../../../deployments/testnet.json'

export const { factory, blend, demo: testAssets } = deployment

export const explorer = (kind: 'tx' | 'contract' | 'account', id: string) =>
  `https://stellar.expert/explorer/testnet/${kind}/${id}`
