import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import type { LockLifecycleSnapshot } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import { syncActiveDashboardScopesFromSession } from '@/lib/wallet/session/sync-active-dashboard-scopes'

const lockSnapshot: LockLifecycleSnapshot = {
  phase: 'locked',
  operation: 'none',
}

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', () => ({
  getLockLifecycleSnapshot: () => lockSnapshot,
}))

describe('syncActiveDashboardScopesFromSession', () => {
  beforeEach(() => {
    lockSnapshot.phase = 'unlocked'
    useWalletStore.setState({
      activeWalletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      walletStatus: 'unlocked',
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
      activeArkadeAccountId: 'conn-1',
    })
    useFeatureStore.setState({
      isLightningEnabled: true,
      isArkadeEnabled: true,
      isBarkEnabled: true,
      isMainnetAccessEnabled: false,
    })
    useDashboardStore.getState().clearActiveDashboardScopes()
  })

  it('temporary writer sets active scopes from the unlocked session', () => {
    syncActiveDashboardScopesFromSession()

    expect(useDashboardStore.getState().activeDashboardScopes).toEqual({
      onchain: {
        walletId: 1,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
      lightning: { walletId: 1, networkMode: 'signet' },
      arkade: { walletId: 1, networkMode: 'signet', arkadeAccountId: 'conn-1' },
      bark: { walletId: 1, networkMode: 'signet' },
    })
  })

  it('temporary writer clears active scopes when the session is locked', () => {
    lockSnapshot.phase = 'locked'
    syncActiveDashboardScopesFromSession()

    expect(useDashboardStore.getState().activeDashboardScopes).toEqual({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: null,
    })
  })
})
