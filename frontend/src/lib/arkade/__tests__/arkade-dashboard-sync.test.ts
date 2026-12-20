import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => undefined),
    removeItem: vi.fn(async () => undefined),
  },
}))

const loadActiveArkadeAccountForNetworkMock = vi.fn()
const removeQueriesMock = vi.hoisted(() => vi.fn())
const arkadeSyncPhaseRef = vi.hoisted(() => ({ syncPhase: 'not-syncing' as const }))
const arkadeSavePhaseRef = vi.hoisted(() => ({ savePhase: 'not-saving' as const }))

vi.mock('@/lib/shared/app-query-client', () => ({
  appQueryClient: {
    invalidateQueries: vi.fn(),
    removeQueries: (...args: unknown[]) => removeQueriesMock(...args),
  },
}))

vi.mock('@/lib/arkade/arkade-accounts', () => ({
  loadActiveArkadeAccountForNetwork: (...args: unknown[]) =>
    loadActiveArkadeAccountForNetworkMock(...args),
}))

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn(async () => undefined),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator', () => ({
  getArkadeSyncLifecycleSnapshot: () => ({ syncPhase: arkadeSyncPhaseRef.syncPhase }),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator', () => ({
  getArkadeSaveLifecycleSnapshot: () => ({ savePhase: arkadeSavePhaseRef.savePhase }),
}))

import { useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import {
  ARKADE_DASHBOARD_QUERY_KEY,
  removeArkadeDashboardSyncQueries,
  resolveArkadeOperatorSyncMetadata,
} from '@/lib/arkade/arkade-dashboard-sync'

describe('resolveArkadeOperatorSyncMetadata', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    arkadeSyncPhaseRef.syncPhase = 'not-syncing'
    arkadeSavePhaseRef.savePhase = 'not-saving'
    const arkadeScope = {
      walletId: 1,
      networkMode: 'mutinynet' as const,
      arkadeAccountId: 'conn-1',
    }
    useWalletStore.setState({
      networkMode: 'mutinynet',
      activeWalletId: 1,
      walletStatus: 'unlocked',
      activeArkadeAccountId: 'conn-1',
      arkadeDashboardByScope: {},
    })
    useWalletStore.getState().writeArkadeDashboard(arkadeScope, {
      balance: { confirmedSats: 1000, totalSats: 1000 },
      payments: [],
      receiveAddress: 'tark1qtest',
      lastOperatorSyncTime: null,
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: arkadeScope,
      bark: null,
    })
  })

  it('returns not stale when lastOperatorSyncTime is set this session', async () => {
    const isoTimestamp = '2020-01-02T00:00:00.000Z'
    loadActiveArkadeAccountForNetworkMock.mockResolvedValue({
      id: 'conn-1',
      lastSuccessfulOperatorSyncAt: isoTimestamp,
    })
    useWalletStore.getState().writeArkadeDashboard(
      { walletId: 1, networkMode: 'mutinynet', arkadeAccountId: 'conn-1' },
      { lastOperatorSyncTime: new Date() },
    )
    const result = await resolveArkadeOperatorSyncMetadata()
    expect(result.isStaleArkade).toBe(false)
    expect(result.lastSuccessfulOperatorSyncAt).toBe(isoTimestamp)
    expect(loadActiveArkadeAccountForNetworkMock).toHaveBeenCalled()
  })

  it('returns stale when persisted operator sync timestamp exists on account', async () => {
    const isoTimestamp = '2020-01-02T00:00:00.000Z'
    loadActiveArkadeAccountForNetworkMock.mockResolvedValue({
      id: 'conn-1',
      lastSuccessfulOperatorSyncAt: isoTimestamp,
    })
    const result = await resolveArkadeOperatorSyncMetadata()
    expect(result.isStaleArkade).toBe(true)
    expect(result.lastSuccessfulOperatorSyncAt).toBe(isoTimestamp)
  })

  it('returns not stale when account has no prior operator sync', async () => {
    loadActiveArkadeAccountForNetworkMock.mockResolvedValue({ id: 'conn-1' })
    const result = await resolveArkadeOperatorSyncMetadata()
    expect(result.isStaleArkade).toBe(false)
  })

  it('returns persisted last sync timestamp while operator sync is in progress', async () => {
    const isoTimestamp = '2020-01-02T00:00:00.000Z'
    arkadeSyncPhaseRef.syncPhase = 'syncing'
    loadActiveArkadeAccountForNetworkMock.mockResolvedValue({
      id: 'conn-1',
      lastSuccessfulOperatorSyncAt: isoTimestamp,
    })

    const result = await resolveArkadeOperatorSyncMetadata()

    expect(result.isStaleArkade).toBe(false)
    expect(result.lastSuccessfulOperatorSyncAt).toBe(isoTimestamp)
    expect(loadActiveArkadeAccountForNetworkMock).toHaveBeenCalled()
  })

  it('returns persisted last sync timestamp while operator save is in progress', async () => {
    const isoTimestamp = '2020-01-02T00:00:00.000Z'
    arkadeSavePhaseRef.savePhase = 'saving'
    loadActiveArkadeAccountForNetworkMock.mockResolvedValue({
      id: 'conn-1',
      lastSuccessfulOperatorSyncAt: isoTimestamp,
    })

    const result = await resolveArkadeOperatorSyncMetadata()

    expect(result.isStaleArkade).toBe(false)
    expect(result.lastSuccessfulOperatorSyncAt).toBe(isoTimestamp)
  })
})

describe('removeArkadeDashboardSyncQueries', () => {
  it('removes cached arkade dashboard query entries', () => {
    removeArkadeDashboardSyncQueries()
    expect(removeQueriesMock).toHaveBeenCalledWith({
      queryKey: ARKADE_DASHBOARD_QUERY_KEY,
    })
  })
})
