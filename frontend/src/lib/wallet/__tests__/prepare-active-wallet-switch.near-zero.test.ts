import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'
import { WalletUnlockRequiredError } from '@/lib/wallet/require-unlocked-wallet'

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

const mockOrchestrateOnchainLoad = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  outgoingChangesetPersistScope: (scope: unknown) => scope,
  orchestrateOnchainLoad: (...args: unknown[]) => mockOrchestrateOnchainLoad(...args),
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

const mockIsWalletSecretsSessionActive = vi.hoisted(() => vi.fn())
const mockRestoreNearZeroSecretsSessionForOperation = vi.hoisted(() => vi.fn())

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: () => mockIsWalletSecretsSessionActive(),
}))

vi.mock('@/lib/wallet/restore-near-zero-secrets-session', () => ({
  restoreNearZeroSecretsSessionForOperation: () =>
    mockRestoreNearZeroSecretsSessionForOperation(),
}))

import {
  NearZeroWalletSwitchRestoreError,
  prepareActiveWalletSwitch,
} from '@/lib/wallet/prepare-active-wallet-switch'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

describe('prepareActiveWalletSwitch near-zero session', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    resetLockLifecycleStateForTests()
    vi.clearAllMocks()
    mockOrchestrateOnchainLoad.mockResolvedValue(undefined)
    mockIsWalletSecretsSessionActive.mockResolvedValue(true)
    mockRestoreNearZeroSecretsSessionForOperation.mockResolvedValue(true)
    useNearZeroSecurityStore.setState({ active: true })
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

  it('unlocked near-zero switch reuses a live secrets session', async () => {
    await prepareActiveWalletSwitch(42)

    expect(mockRestoreNearZeroSecretsSessionForOperation).not.toHaveBeenCalled()
    expect(mockOrchestrateOnchainLoad).toHaveBeenCalledWith(
      expect.objectContaining({ walletId: 42 }),
    )
    expect(useWalletStore.getState().activeWalletId).toBe(42)
    expect(useWalletStore.getState().walletStatus).toBe('unlocked')
  })

  it('cold near-zero session restores on a non-wallet route and keeps the wallet unlocked', async () => {
    mockIsWalletSecretsSessionActive
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true)
    mockRestoreNearZeroSecretsSessionForOperation.mockImplementation(async () => {
      mockIsWalletSecretsSessionActive.mockResolvedValue(true)
      return true
    })

    await prepareActiveWalletSwitch(42)

    expect(mockRestoreNearZeroSecretsSessionForOperation).toHaveBeenCalledTimes(1)
    expect(mockOrchestrateOnchainLoad).toHaveBeenCalledWith(
      expect.objectContaining({ walletId: 42 }),
    )
    expect(useWalletStore.getState().activeWalletId).toBe(42)
    expect(useWalletStore.getState().walletStatus).toBe('unlocked')
  })

  it('failed near-zero restore does not change activeWalletId', async () => {
    mockIsWalletSecretsSessionActive.mockResolvedValue(false)
    mockRestoreNearZeroSecretsSessionForOperation.mockResolvedValue(false)

    await expect(prepareActiveWalletSwitch(42)).rejects.toBeInstanceOf(
      NearZeroWalletSwitchRestoreError,
    )

    expect(useWalletStore.getState().activeWalletId).toBe(1)
    expect(mockOrchestrateOnchainLoad).not.toHaveBeenCalled()
  })

  it('locked near-zero switch with an inactive session does not restore', async () => {
    mockIsWalletSecretsSessionActive.mockResolvedValue(false)
    useWalletStore.setState({ walletStatus: 'locked' })
    syncLockLifecycleFromWalletStore()

    await expect(prepareActiveWalletSwitch(42)).rejects.toBeInstanceOf(
      WalletUnlockRequiredError,
    )

    expect(mockRestoreNearZeroSecretsSessionForOperation).not.toHaveBeenCalled()
    expect(mockIsWalletSecretsSessionActive).not.toHaveBeenCalled()
    expect(useWalletStore.getState().activeWalletId).toBe(1)
    expect(mockOrchestrateOnchainLoad).not.toHaveBeenCalled()
  })
})
