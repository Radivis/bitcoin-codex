import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConnectedLightningWallet } from '@/lib/lightning/lightning-backend-service'

const listLightningConnectionPayments = vi.hoisted(() => vi.fn())
const getLightningConnectionBalance = vi.hoisted(() => vi.fn())
const readNwcSnapshotMap = vi.hoisted(() => vi.fn())
const walletState = vi.hoisted(() => ({
  activeWalletId: 1 as number | null,
  networkMode: 'signet' as const,
}))
const lightningState = vi.hoisted(() => ({
  connectedWallets: [] as ConnectedLightningWallet[],
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/lightning/lightning-nwc-calls', () => ({
  listLightningConnectionPayments: (...args: unknown[]) =>
    listLightningConnectionPayments(...args),
  getLightningConnectionBalance: (...args: unknown[]) =>
    getLightningConnectionBalance(...args),
}))

vi.mock('@/lib/lightning/lightning-wallet-snapshot-persistence', () => ({
  readNwcSnapshotMap: (...args: unknown[]) => readNwcSnapshotMap(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator', () => ({
  runWithLightningConnectionSync: async (
    _connectionId: string,
    run: () => Promise<unknown>,
  ) => run(),
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => walletState,
  },
}))

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: {
    getState: () => ({ isLightningEnabled: true }),
  },
}))

vi.mock('@/stores/lightningStore', () => ({
  useLightningStore: {
    getState: () => lightningState,
  },
}))

import {
  collectLightningDashboardSyncPatches,
  fetchLightningBalancesForDashboard,
  fetchLightningPaymentsForActiveWallet,
} from '@/lib/lightning/lightning-dashboard-sync'

const walletOneConnection: ConnectedLightningWallet = {
  id: 'conn-1',
  walletId: 1,
  networkMode: 'signet',
  label: 'Wallet 1',
  config: { type: 'nwc' },
  createdAt: '2026-01-01T00:00:00.000Z',
}

const walletTwoConnection: ConnectedLightningWallet = {
  id: 'conn-2',
  walletId: 2,
  networkMode: 'signet',
  label: 'Wallet 2',
  config: { type: 'nwc' },
  createdAt: '2026-01-01T00:00:00.000Z',
}

describe('lightning dashboard fetch scope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    walletState.activeWalletId = 1
    walletState.networkMode = 'signet'
    lightningState.connectedWallets = [walletOneConnection, walletTwoConnection]
    listLightningConnectionPayments.mockResolvedValue([])
    getLightningConnectionBalance.mockResolvedValue({ balanceSats: 1_000 })
    readNwcSnapshotMap.mockResolvedValue(new Map())
  })

  it('Lightning history fetch uses the captured wallet after the active wallet changed', async () => {
    const persistScope = { walletId: 1, networkMode: 'signet' as const }
    walletState.activeWalletId = 2

    await fetchLightningPaymentsForActiveWallet(persistScope)

    expect(listLightningConnectionPayments).toHaveBeenCalledWith({
      walletId: 1,
      connectionId: 'conn-1',
    })
    expect(listLightningConnectionPayments).not.toHaveBeenCalledWith({
      walletId: 2,
      connectionId: 'conn-2',
    })
    expect(readNwcSnapshotMap).toHaveBeenCalledWith(1)
  })

  it('Lightning balance fetch uses the captured wallet after the active wallet changed', async () => {
    const persistScope = { walletId: 1, networkMode: 'signet' as const }
    walletState.activeWalletId = 2

    await fetchLightningBalancesForDashboard(persistScope)

    expect(getLightningConnectionBalance).toHaveBeenCalledWith({
      walletId: 1,
      connectionId: 'conn-1',
    })
    expect(getLightningConnectionBalance).not.toHaveBeenCalledWith({
      walletId: 2,
      connectionId: 'conn-2',
    })
    expect(readNwcSnapshotMap).toHaveBeenCalledWith(1)
  })

  it('Lightning sync patch collection uses the captured wallet after the active wallet changed', async () => {
    const persistScope = { walletId: 1, networkMode: 'signet' as const }
    walletState.activeWalletId = 2

    await collectLightningDashboardSyncPatches(persistScope)

    expect(listLightningConnectionPayments).toHaveBeenCalledWith({
      walletId: 1,
      connectionId: 'conn-1',
    })
    expect(getLightningConnectionBalance).toHaveBeenCalledWith({
      walletId: 1,
      connectionId: 'conn-1',
    })
    expect(listLightningConnectionPayments).not.toHaveBeenCalledWith({
      walletId: 2,
      connectionId: 'conn-2',
    })
    expect(readNwcSnapshotMap).toHaveBeenCalledWith(1)
  })
})
