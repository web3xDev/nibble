import deployment from '../../../../deployments/testnet.json'

export const { factory, demo: testAssets } = deployment

export const explorer = (kind: 'tx' | 'contract' | 'account', id: string) =>
  `https://stellar.expert/explorer/testnet/${kind}/${id}`
