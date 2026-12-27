import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: async () => true,
}))

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', () => ({
  syncLockLifecycleFromWalletStore: vi.fn(),
}))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: vi.fn(),
}))

vi.mock('@/lib/wallet/session/sync-active-dashboard-scopes', () => ({
  commitActiveDashboardScope: vi.fn(),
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

const PREVIOUS_ONCHAIN_SCOPE = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('prepareActiveWalletSwitch dashboard maps', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    useWalletStore.getState().resetWallet()
    useWalletStore.getState().setActiveWallet(1)
    useWalletStore.getState().setWalletStatus('unlocked')
    useWalletStore.getState().writeOnchainDashboard(PREVIOUS_ONCHAIN_SCOPE, {
      currentAddress: 'tb1qkeep',
    })
  })

  it('prepareActiveWalletSwitch keeps previous keyed dashboard values', async () => {
    await prepareActiveWalletSwitch(2)

    const previousKey = onchainRailDescriptorScopeKey(PREVIOUS_ONCHAIN_SCOPE)
    expect(useWalletStore.getState().activeWalletId).toBe(2)
    expect(useWalletStore.getState().walletStatus).toBe('unlocked')
    expect(useWalletStore.getState().onchainDashboardByScope[previousKey]?.currentAddress).toBe(
      'tb1qkeep',
    )
  })
})
