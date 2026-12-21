import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useLightningStore } from '@/stores/lightningStore'
import { useWalletStore } from '@/stores/walletStore'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

const refreshRail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const reloadLightningRailAfterConnectionsChanged = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)
const loadLightningConnectionsForWallet = vi.hoisted(() => vi.fn().mockResolvedValue([]))
const orchestrateLightningSaveConnections = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  refreshRail: (...args: unknown[]) => refreshRail(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  reloadLightningRailAfterConnectionsChanged: (...args: unknown[]) =>
    reloadLightningRailAfterConnectionsChanged(...args),
}))

vi.mock('@/lib/lightning/lightning-wallet-secrets', () => ({
  loadLightningConnectionsForWallet: (...args: unknown[]) =>
    loadLightningConnectionsForWallet(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', () => ({
  orchestrateLightningSaveConnections: (...args: unknown[]) =>
    orchestrateLightningSaveConnections(...args),
}))

describe('lightningStore rail refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWalletStore.setState({ activeWalletId: 7, networkMode: 'signet' })
    useLightningStore.setState({
      connectedWallets: [],
      activeConnectionIds: {},
    })
    loadLightningConnectionsForWallet.mockResolvedValue([])
    orchestrateLightningSaveConnections.mockResolvedValue(undefined)
    refreshRail.mockResolvedValue(undefined)
  })

  it('lightning addConnection refreshes Lightning through the reconciler', async () => {
    await useLightningStore.getState().addConnection({
      walletId: 7,
      label: 'Hub',
      networkMode: 'signet',
      connectionString: 'nostr+walletconnect://example',
    })

    expect(refreshRail).toHaveBeenCalledWith('lightning')
    expect(reloadLightningRailAfterConnectionsChanged).not.toHaveBeenCalled()
  })
})
