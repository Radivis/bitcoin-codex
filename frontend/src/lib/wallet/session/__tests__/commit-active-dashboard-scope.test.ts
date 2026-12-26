import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import type { LockLifecycleSnapshot } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import { commitActiveDashboardScope } from '@/lib/wallet/session/sync-active-dashboard-scopes'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import {
  replaceArkadeLoadLifecycleSnapshotForTests,
  resetArkadeLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'

const lockSnapshot: LockLifecycleSnapshot = {
  phase: 'unlocked',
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

const PREVIOUS_ONCHAIN_SCOPE = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('commitActiveDashboardScope', () => {
  beforeEach(() => {
    resetArkadeLoadLifecycleStateForTests()
    replaceArkadeLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 1, networkMode: 'signet', arkadeAccountId: 'conn-1' },
      errorMessage: null,
    })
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

  it('commitActiveDashboardScope writes desired scopes while unlocked', () => {
    commitActiveDashboardScope()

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

  it('commitActiveDashboardScope clears scopes when locked', () => {
    useDashboardStore.getState().setActiveDashboardScopes({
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
    lockSnapshot.phase = 'locked'
    commitActiveDashboardScope()

    expect(useDashboardStore.getState().activeDashboardScopes).toEqual({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: null,
    })
  })

  it('commitActiveDashboardScope leaves previous keyed on-chain values in the map', () => {
    useWalletStore.getState().writeOnchainDashboard(PREVIOUS_ONCHAIN_SCOPE, {
      currentAddress: 'tb1qprevious',
    })
    useWalletStore.setState({
      activeWalletId: 2,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })

    commitActiveDashboardScope()

    const previousKey = onchainRailDescriptorScopeKey(PREVIOUS_ONCHAIN_SCOPE)
    expect(useWalletStore.getState().onchainDashboardByScope[previousKey]?.currentAddress).toBe(
      'tb1qprevious',
    )
    expect(useDashboardStore.getState().activeDashboardScopes.onchain).toEqual({
      walletId: 2,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('wallet switch does not publish a hybrid Arkade dashboard scope', () => {
    commitActiveDashboardScope()
    expect(useDashboardStore.getState().activeDashboardScopes.arkade).toEqual({
      walletId: 1,
      networkMode: 'signet',
      arkadeAccountId: 'conn-1',
    })

    useWalletStore.setState({
      activeWalletId: 2,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    commitActiveDashboardScope()

    expect(useDashboardStore.getState().activeDashboardScopes.arkade).toBeNull()
  })
})
