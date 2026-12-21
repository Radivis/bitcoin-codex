import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import {
  getLockLifecycleSnapshot,
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { readWalletSessionContext } from '@/lib/wallet/session/wallet-session-context'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/session/sync-active-dashboard-scopes', () => ({
  commitActiveDashboardScope: vi.fn(),
}))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: vi.fn().mockResolvedValue(undefined),
}))

import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'

describe('prepareActiveWalletSwitch lock phase', () => {
  beforeEach(() => {
    resetLockLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'unlocked',
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    syncLockLifecycleWithActiveWallet(1)
    syncLockLifecycleFromWalletStore()
  })

  it('prepareActiveWalletSwitch keeps the session unlocked when activeWalletId changes', async () => {
    expect(getLockLifecycleSnapshot().phase).toBe('unlocked')

    const sessionKindsWhenActiveWalletChanges: string[] = []
    const unsubscribe = useWalletStore.subscribe((state, previousState) => {
      if (state.activeWalletId === previousState.activeWalletId) return
      sessionKindsWhenActiveWalletChanges.push(readWalletSessionContext().kind)
    })

    await prepareActiveWalletSwitch(42)
    unsubscribe()

    expect(sessionKindsWhenActiveWalletChanges).toEqual(['unlocked'])
    expect(useWalletStore.getState().activeWalletId).toBe(42)
    expect(useWalletStore.getState().walletStatus).toBe('unlocked')
    expect(getLockLifecycleSnapshot().phase).toBe('unlocked')
    expect(readWalletSessionContext().kind).toBe('unlocked')
  })
})
