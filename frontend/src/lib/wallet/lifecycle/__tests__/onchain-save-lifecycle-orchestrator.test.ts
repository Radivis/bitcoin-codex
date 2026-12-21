import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/stores/walletStore'

const updateDescriptorWalletChangeset = vi.fn()
const exportChangesetForPersistenceBypass = vi.fn()
const writeOnchainDashboard = vi.fn()
const invalidateOnchainDashboardQueries = vi.fn()
const invalidateLightningDashboardQueries = vi.fn()

vi.mock('@/lib/wallet/descriptor-wallet-manager', () => ({
  updateDescriptorWalletChangeset: (...args: unknown[]) =>
    updateDescriptorWalletChangeset(...args),
}))

vi.mock('@/lib/wallet/onchain-dashboard-sync', () => ({
  invalidateOnchainDashboardQueries: (...args: unknown[]) =>
    invalidateOnchainDashboardQueries(...args),
}))

vi.mock('@/lib/lightning/lightning-dashboard-sync', () => ({
  invalidateLightningDashboardQueries: (...args: unknown[]) =>
    invalidateLightningDashboardQueries(...args),
}))

const walletStoreState = {
  loadedDescriptorWallet: null as {
    networkMode: 'testnet'
    addressType: AddressType
    accountId: number
  } | null,
  networkMode: 'testnet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => ({
        ...walletStoreState,
        writeOnchainDashboard,
      }),
    },
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  exportChangesetForPersistenceBypass: (...args: unknown[]) =>
    exportChangesetForPersistenceBypass(...args),
}))

import {
  acknowledgeOnchainSaveErrorForForcedLock,
  getOnchainSaveLifecycleSnapshot,
  isOnchainSaveBlockingLock,
  orchestrateOnchainRetrySave,
  orchestrateOnchainSave,
  resetOnchainSaveLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import {
  abortOnchainSyncAwaitsForTeardown,
  onchainSyncTeardownSignal,
} from '@/lib/wallet/lifecycle/onchain-sync-teardown'
import {
  noteOnchainWasmDescriptorScope,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'

const saveParams = {
  walletId: 1,
  networkMode: 'testnet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
  markFullScanDone: true,
}

const saveScope = {
  walletId: saveParams.walletId,
  networkMode: saveParams.networkMode,
  addressType: saveParams.addressType,
  accountId: saveParams.accountId,
}

describe('onchain-save-lifecycle-orchestrator', () => {
  beforeEach(() => {
    resetOnchainSaveLifecycleStateForTests()
    resetOnchainLoadLifecycleStateForTests()
    vi.clearAllMocks()
    exportChangesetForPersistenceBypass.mockResolvedValue('{}')
    updateDescriptorWalletChangeset.mockResolvedValue(undefined)
    walletStoreState.loadedDescriptorWallet = null
    noteOnchainWasmDescriptorScope(saveScope)
  })

  it('does not export or write when the sync attempt was detached', async () => {
    await orchestrateOnchainSave({
      ...saveParams,
      shouldSkipPersist: () => true,
    })

    expect(exportChangesetForPersistenceBypass).not.toHaveBeenCalled()
    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
    expect(writeOnchainDashboard).not.toHaveBeenCalled()
  })

  it('post-sync save skips the write when WASM holds another wallet', async () => {
    noteOnchainWasmDescriptorScope({
      ...saveScope,
      walletId: 2,
    })

    await orchestrateOnchainSave(saveParams)

    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
    expect(writeOnchainDashboard).not.toHaveBeenCalled()
  })

  it('post-sync save skips the write when WASM scope changes during export', async () => {
    exportChangesetForPersistenceBypass.mockImplementation(async () => {
      noteOnchainWasmDescriptorScope({
        ...saveScope,
        walletId: 2,
      })
      return '{"wallet":2}'
    })

    await orchestrateOnchainSave(saveParams)

    expect(exportChangesetForPersistenceBypass).toHaveBeenCalled()
    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
    expect(writeOnchainDashboard).not.toHaveBeenCalled()
  })

  it('persistChangesetOnly skips the write when WASM scope changes during export', async () => {
    exportChangesetForPersistenceBypass.mockImplementation(async () => {
      noteOnchainWasmDescriptorScope({
        ...saveScope,
        walletId: 2,
      })
      return '{"wallet":2}'
    })

    await orchestrateOnchainSave({
      ...saveParams,
      persistChangesetOnly: true,
    })

    expect(exportChangesetForPersistenceBypass).toHaveBeenCalled()
    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
  })

  it('does not write a changeset exported after the sync attempt was detached', async () => {
    let skipPersist = false
    exportChangesetForPersistenceBypass.mockImplementation(async () => {
      skipPersist = true
      return '{"replaced":true}'
    })

    await orchestrateOnchainSave({
      ...saveParams,
      shouldSkipPersist: () => skipPersist,
    })

    expect(exportChangesetForPersistenceBypass).toHaveBeenCalled()
    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
    expect(writeOnchainDashboard).not.toHaveBeenCalled()
  })

  it('on-chain save persists the operation descriptor after the active scope changes', async () => {
    walletStoreState.loadedDescriptorWallet = {
      networkMode: 'testnet',
      addressType: AddressType.SegWit,
      accountId: 9,
    }
    walletStoreState.networkMode = 'testnet'
    walletStoreState.addressType = AddressType.SegWit
    walletStoreState.accountId = 9

    await orchestrateOnchainSave(saveParams)

    expect(updateDescriptorWalletChangeset).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 1,
        addressType: AddressType.Taproot,
        accountId: 0,
      }),
    )
  })

  it('save success transitions saving to not-saving', async () => {
    const phases: string[] = []
    const { subscribeOnchainSaveLifecycle } = await import(
      '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
    )
    subscribeOnchainSaveLifecycle((next) => phases.push(next.savePhase))

    await orchestrateOnchainSave(saveParams)

    expect(phases).toContain('saving')
    expect(getOnchainSaveLifecycleSnapshot()).toEqual({
      savePhase: 'not-saving',
      errorMessage: null,
      descriptorScope: {
        walletId: 1,
        networkMode: 'testnet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    expect(updateDescriptorWalletChangeset).toHaveBeenCalled()
    expect(writeOnchainDashboard).toHaveBeenCalled()
  })

  it('save failure sets save-error', async () => {
    updateDescriptorWalletChangeset.mockRejectedValue(new Error('disk full'))

    await expect(orchestrateOnchainSave(saveParams)).rejects.toThrow('disk full')
    expect(getOnchainSaveLifecycleSnapshot().savePhase).toBe('save-error')
    expect(getOnchainSaveLifecycleSnapshot().errorMessage).toBeTruthy()
  })

  it('orchestrateOnchainRetrySave succeeds after save-error', async () => {
    updateDescriptorWalletChangeset.mockRejectedValueOnce(new Error('disk full'))
    await expect(orchestrateOnchainSave(saveParams)).rejects.toThrow()

    updateDescriptorWalletChangeset.mockResolvedValue(undefined)
    await orchestrateOnchainRetrySave()

    expect(getOnchainSaveLifecycleSnapshot().savePhase).toBe('not-saving')
  })

  it('acknowledgeOnchainSaveErrorForForcedLock clears block', async () => {
    updateDescriptorWalletChangeset.mockRejectedValue(new Error('disk full'))
    await expect(orchestrateOnchainSave(saveParams)).rejects.toThrow()
    expect(isOnchainSaveBlockingLock()).toBe(true)

    acknowledgeOnchainSaveErrorForForcedLock()

    expect(isOnchainSaveBlockingLock()).toBe(false)
    expect(getOnchainSaveLifecycleSnapshot().savePhase).toBe('not-saving')
  })

  it('isOnchainSaveBlockingLock true only on save-error', () => {
    expect(isOnchainSaveBlockingLock()).toBe(false)
  })

  it('does not write when teardown aborts the changeset export', async () => {
    exportChangesetForPersistenceBypass.mockReturnValue(new Promise(() => {}))

    const saving = orchestrateOnchainSave({
      ...saveParams,
      teardownSignal: onchainSyncTeardownSignal(),
    })
    await vi.waitFor(() => {
      expect(exportChangesetForPersistenceBypass).toHaveBeenCalled()
    })

    abortOnchainSyncAwaitsForTeardown()
    await saving

    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
    expect(writeOnchainDashboard).not.toHaveBeenCalled()
    expect(getOnchainSaveLifecycleSnapshot().savePhase).toBe('not-saving')
  })

  it('waits for a changeset write that teardown cannot cancel', async () => {
    let releaseWrite: () => void = () => {}
    updateDescriptorWalletChangeset.mockReturnValue(
      new Promise<void>((resolve) => {
        releaseWrite = resolve
      }),
    )

    const saving = orchestrateOnchainSave({
      ...saveParams,
      teardownSignal: onchainSyncTeardownSignal(),
    })
    await vi.waitFor(() => {
      expect(updateDescriptorWalletChangeset).toHaveBeenCalled()
    })

    abortOnchainSyncAwaitsForTeardown()
    expect(getOnchainSaveLifecycleSnapshot().savePhase).toBe('saving')
    expect(writeOnchainDashboard).not.toHaveBeenCalled()

    releaseWrite()
    await saving

    expect(writeOnchainDashboard).toHaveBeenCalled()
    expect(getOnchainSaveLifecycleSnapshot().savePhase).toBe('not-saving')
  })
})
