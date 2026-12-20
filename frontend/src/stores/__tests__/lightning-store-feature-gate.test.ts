import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useFeatureStore } from '@/stores/featureStore'
import { useLightningStore } from '@/stores/lightningStore'
import { useWalletStore } from '@/stores/walletStore'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

const createLightningInvoice = vi.fn()

vi.mock('@/lib/lightning/lightning-nwc-calls', () => ({
  createLightningInvoice: (...args: unknown[]) => createLightningInvoice(...args),
}))

describe('lightningStore feature gate', () => {
  beforeEach(() => {
    createLightningInvoice.mockReset()
    useWalletStore.setState({ activeWalletId: 7, networkMode: 'signet' })
    useFeatureStore.setState({ isLightningEnabled: false })
    useLightningStore.setState({
      connectedWallets: [
        {
          id: 'conn-1',
          walletId: 7,
          label: 'Hub',
          networkMode: 'signet',
          config: { type: 'nwc' },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      activeConnectionIds: { 7: { signet: 'conn-1' } },
    })
  })

  it('createInvoice refuses when Lightning is disabled', async () => {
    await expect(
      useLightningStore.getState().createInvoice({
        description: 'coffee',
        networkMode: 'signet',
      }),
    ).rejects.toThrow('Lightning is turned off.')
    expect(createLightningInvoice).not.toHaveBeenCalled()
  })
})
