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

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: async () => true,
}))

vi.mock('@/lib/wallet/session/sync-active-dashboard-scopes', () => ({
  commitActiveDashboardScope: vi.fn(),
}))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch', () => ({
  wrapUpOnchainBeforeDescriptorSwitch: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  shouldSkipOutgoingDescriptorSaveOnSyncError: () => true,
  exportChangesetForNetworkSwitch: vi.fn().mockResolvedValue('{}'),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  outgoingChangesetPersistScope: (scope: unknown) => scope,
  orchestrateOnchainLoad: vi.fn().mockResolvedValue(undefined),
  onchainWasmStillHoldsOperationScope: () => true,
  publishOnchainLoadStarting: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  orchestrateOnchainPostUnlockSync: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    isOnchainSaveBlockingLock: () => false,
  }
})

vi.mock('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    isArkadeSaveBlockingLock: () => false,
  }
})

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    isLightningSaveBlockingLock: () => false,
  }
})

vi.mock('@/lib/shared/opfs-writer-lock', () => ({
  withWalletWriterLock: async (work: () => Promise<unknown>) => work(),
}))

import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'

describe('prepareActiveWalletSwitch lock phase', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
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
    expect(getLockLifecycleSnapshot().operation).toBe('none')
    expect(readWalletSessionContext().kind).toBe('unlocked')
  })
})
