import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/db/database', async (importOriginal) =>
  (await import('@/test-utils/signing-load-mocks')).databaseModuleWithStubConnection(
    importOriginal,
  ),
)

vi.mock('@/db/wallet-persistence', async (importOriginal) =>
  (await import('@/test-utils/signing-load-mocks')).walletPersistenceModuleWithTestMnemonic(
    importOriginal,
  ),
)

const waitForCryptoWorkerHealthy = vi.hoisted(() => vi.fn())
const resolveDescriptorWallet = vi.hoisted(() => vi.fn())
const withPersistedChainMismatchRetry = vi.hoisted(() => vi.fn())
const refreshWalletStoreFromLoadedBdk = vi.hoisted(() => vi.fn())
const invalidateOnchainDashboardQueries = vi.hoisted(() => vi.fn())
const loadWallet = vi.hoisted(() => vi.fn())
const getCurrentAddress = vi.hoisted(() => vi.fn())
const orchestrateOnchainSyncThenSave = vi.hoisted(() => vi.fn())
const wrapUpOnchainBeforeDescriptorSwitch = vi.hoisted(() => vi.fn())
const exportChangesetForNetworkSwitch = vi.hoisted(() => vi.fn())
const updateDescriptorWalletChangeset = vi.hoisted(() => vi.fn())
const loadCustomEsploraUrl = vi.hoisted(() => vi.fn())

vi.mock('@/workers/crypto-factory', () => ({
  waitForCryptoWorkerHealthy: (...args: unknown[]) => waitForCryptoWorkerHealthy(...args),
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: async () => true,
}))

vi.mock('@/lib/wallet/descriptor-wallet-manager', () => ({
  resolveDescriptorWallet: (...args: unknown[]) => resolveDescriptorWallet(...args),
  updateDescriptorWalletChangeset: (...args: unknown[]) =>
    updateDescriptorWalletChangeset(...args),
}))

vi.mock('@/lib/wallet/persisted-chain-mismatch', () => ({
  withPersistedChainMismatchRetry: (...args: unknown[]) =>
    withPersistedChainMismatchRetry(...args),
}))

vi.mock('@/lib/wallet/onchain-bdk-store-sync', () => ({
  refreshWalletStoreFromLoadedBdk: (...args: unknown[]) =>
    refreshWalletStoreFromLoadedBdk(...args),
}))

vi.mock('@/lib/wallet/onchain-dashboard-sync', () => ({
  invalidateOnchainDashboardQueries: (...args: unknown[]) =>
    invalidateOnchainDashboardQueries(...args),
}))

vi.mock('@/stores/sessionStore', () => ({
  startAutoLockTimer: vi.fn(),
}))

const lockAndPurgeSensitiveRuntimeState = vi.hoisted(() => vi.fn())

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      loadWallet,
      getCurrentAddress,
      lockAndPurgeSensitiveRuntimeState,
    }),
  },
}))

vi.mock('@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch', () => ({
  wrapUpOnchainBeforeDescriptorSwitch: (...args: unknown[]) =>
    wrapUpOnchainBeforeDescriptorSwitch(...args),
  wrapUpRailsBeforeNetworkSwitch: (...args: unknown[]) =>
    wrapUpOnchainBeforeDescriptorSwitch(...args),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  shouldSkipOutgoingDescriptorSaveOnSyncError: () => false,
  exportChangesetForNetworkSwitch: (...args: unknown[]) =>
    exportChangesetForNetworkSwitch(...args),
}))

vi.mock('@/lib/wallet/wallet-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/wallet-utils')>()
  return {
    ...actual,
    loadCustomEsploraUrl: (...args: unknown[]) => loadCustomEsploraUrl(...args),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateOnchainSyncThenSave: (...args: unknown[]) =>
      orchestrateOnchainSyncThenSave(...args),
    orchestrateOnchainPostUnlockSync: (params: {
      walletId: number
      networkMode: string
      addressType: string
      accountId: number
    }) =>
      orchestrateOnchainSyncThenSave({
        ...params,
        syncKind: 'postUnlock',
      }),
  }
})

import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'
import {
  getOnchainWasmDescriptorScope,
  orchestrateOnchainLoad,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import * as onchainSyncOrchestrator from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import {
  orchestrateLock,
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import {
  enqueueNetworkSwitch,
  inFlightWalletSwitchTarget,
  resetNetworkSwitchQueueForTests,
} from '@/lib/settings/network-switch-abort'
import { executeNetworkSwitch } from '@/lib/settings/network-mode-switch'
import { startRailReconciler } from '@/lib/wallet/session/rail-reconciler'
import { productionRailDrivers } from '@/lib/wallet/session/rail-reconciler-drivers'
import { useFeatureStore } from '@/stores/featureStore'
import { useDashboardStore } from '@/stores/dashboardStore'

async function waitUntilWalletSwitchTargets(walletId: number): Promise<void> {
  await vi.waitFor(() => {
    expect(inFlightWalletSwitchTarget()).toBe(walletId)
  })
}

const TAPROOT_SCOPE = {
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

const DESTINATION_WALLET_ID = 4

const DESTINATION_ONCHAIN_SCOPE = {
  walletId: DESTINATION_WALLET_ID,
  ...TAPROOT_SCOPE,
}

describe('wallet switch queue and abort', () => {
  let stopReconciler: (() => void) | undefined

  beforeEach(() => {
    resetOnchainLoadLifecycleStateForTests()
    resetLockLifecycleStateForTests()
    resetNetworkSwitchQueueForTests()
    useDashboardStore.setState({ dashboardSwitchLoading: null })
    vi.clearAllMocks()
    waitForCryptoWorkerHealthy.mockResolvedValue(undefined)
    resolveDescriptorWallet.mockResolvedValue({
      externalDescriptor: 'ext',
      internalDescriptor: 'int',
      changeSet: '{}',
      fullScanDone: true,
    })
    withPersistedChainMismatchRetry.mockImplementation(async (operation, params) => {
      await operation(params)
      return { result: true, usedEmptyChainFallback: false }
    })
    loadWallet.mockResolvedValue(true)
    getCurrentAddress.mockResolvedValue('tb1qswitch')
    refreshWalletStoreFromLoadedBdk.mockResolvedValue(undefined)
    invalidateOnchainDashboardQueries.mockReturnValue(undefined)
    orchestrateOnchainSyncThenSave.mockResolvedValue(undefined)
    wrapUpOnchainBeforeDescriptorSwitch.mockResolvedValue(undefined)
    lockAndPurgeSensitiveRuntimeState.mockImplementation(async () => {
      useWalletStore.getState().lockWallet()
    })
    exportChangesetForNetworkSwitch.mockImplementation(async () => {
      const wasmWalletId = getOnchainWasmDescriptorScope()?.walletId ?? null
      return JSON.stringify({ wasmWalletId })
    })
    updateDescriptorWalletChangeset.mockResolvedValue(undefined)
    loadCustomEsploraUrl.mockResolvedValue(null)
    useFeatureStore.setState({
      isLightningEnabled: false,
      isArkadeEnabled: false,
      isBarkEnabled: false,
      isMainnetAccessEnabled: false,
    })
    useWalletStore.getState().resetWallet()
    useWalletStore.setState({
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    stopReconciler = startRailReconciler(productionRailDrivers)
  })

  afterEach(() => {
    stopReconciler?.()
    stopReconciler = undefined
    useWalletStore.getState().resetWallet()
    resetNetworkSwitchQueueForTests()
    useDashboardStore.setState({ dashboardSwitchLoading: null })
  })

  async function unlockLoadedWallet(walletId: number): Promise<void> {
    useWalletStore.setState({
      activeWalletId: walletId,
      walletStatus: 'unlocked',
      loadedDescriptorWallet: TAPROOT_SCOPE,
    })
    syncLockLifecycleWithActiveWallet(walletId)
    syncLockLifecycleFromWalletStore()
    await orchestrateOnchainLoad({
      walletId,
      ...TAPROOT_SCOPE,
      clearLastSyncTime: true,
    })
    loadWallet.mockClear()
    updateDescriptorWalletChangeset.mockClear()
  }

  it('wallet switch detaches the in-flight scan before loadWallet replaces it', async () => {
    await unlockLoadedWallet(2)
    const detach = vi.spyOn(
      onchainSyncOrchestrator,
      'detachInFlightOnchainSyncForWalletReplacement',
    )

    await prepareActiveWalletSwitch(4)

    expect(detach).toHaveBeenCalledTimes(1)
    expect(detach.mock.invocationCallOrder[0]).toBeLessThan(
      loadWallet.mock.invocationCallOrder[0],
    )
  })

  it('wallet switch resolves the destination descriptor for the committed triple', async () => {
    await unlockLoadedWallet(2)
    resolveDescriptorWallet.mockClear()

    await prepareActiveWalletSwitch(DESTINATION_WALLET_ID)

    expect(resolveDescriptorWallet).toHaveBeenCalledWith({
      walletId: DESTINATION_WALLET_ID,
      targetNetwork: 'signet',
      targetAddressType: AddressType.Taproot,
      targetAccountId: 0,
    })
  })

  it('wallet switch hydrates the destination dashboard from BDK', async () => {
    await unlockLoadedWallet(2)
    refreshWalletStoreFromLoadedBdk.mockClear()

    await prepareActiveWalletSwitch(DESTINATION_WALLET_ID)

    expect(refreshWalletStoreFromLoadedBdk).toHaveBeenCalledWith(DESTINATION_ONCHAIN_SCOPE)
  })

  it('wallet switch starts background Esplora for the destination wallet', async () => {
    await unlockLoadedWallet(2)
    orchestrateOnchainSyncThenSave.mockClear()

    await prepareActiveWalletSwitch(DESTINATION_WALLET_ID)

    expect(orchestrateOnchainSyncThenSave).toHaveBeenCalledWith(
      expect.objectContaining({
        ...DESTINATION_ONCHAIN_SCOPE,
        syncKind: 'postUnlock',
      }),
    )
  })

  it('overlapping wallet switches do not persist the previous WASM changeset under the in-flight wallet', async () => {
    await unlockLoadedWallet(2)
    let releaseFirstLoad: (() => void) | undefined
    loadWallet.mockImplementation(async () => {
      if (releaseFirstLoad == null && useWalletStore.getState().activeWalletId === 4) {
        await new Promise<void>((resolve) => {
          releaseFirstLoad = resolve
        })
      }
      return true
    })

    const firstSwitch = prepareActiveWalletSwitch(4)
    await vi.waitFor(() => {
      expect(useWalletStore.getState().activeWalletId).toBe(4)
    })
    const secondSwitch = prepareActiveWalletSwitch(5)
    await waitUntilWalletSwitchTargets(5)
    releaseFirstLoad?.()
    await Promise.allSettled([firstSwitch, secondSwitch])

    expect(updateDescriptorWalletChangeset.mock.calls.map((call) => call[0])).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          walletId: 4,
          changesetJson: '{"wasmWalletId":2}',
        }),
      ]),
    )
    expect(useWalletStore.getState().activeWalletId).toBe(5)
    expect(getOnchainWasmDescriptorScope()?.walletId).toBe(5)
  })

  it('wallet switch waits for an in-flight network switch', async () => {
    await unlockLoadedWallet(2)
    let releaseNetworkSwitch = () => {}
    const networkSwitch = enqueueNetworkSwitch(async () => {
      await new Promise<void>((resolve) => {
        releaseNetworkSwitch = resolve
      })
    })

    const walletSwitch = prepareActiveWalletSwitch(4)
    await new Promise((resolve) => {
      setTimeout(resolve, 30)
    })
    expect(wrapUpOnchainBeforeDescriptorSwitch).not.toHaveBeenCalled()
    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
    expect(loadWallet).not.toHaveBeenCalled()

    releaseNetworkSwitch()
    await networkSwitch
    await walletSwitch

    expect(useWalletStore.getState().activeWalletId).toBe(4)
    expect(getOnchainWasmDescriptorScope()?.walletId).toBe(4)
  })

  it('network switch waits for an in-flight wallet switch', async () => {
    await unlockLoadedWallet(2)
    let releaseWalletLoad: (() => void) | undefined
    loadWallet.mockImplementation(async () => {
      if (releaseWalletLoad == null && useWalletStore.getState().activeWalletId === 4) {
        await new Promise<void>((resolve) => {
          releaseWalletLoad = resolve
        })
      }
      return true
    })

    const walletSwitch = prepareActiveWalletSwitch(4)
    await vi.waitFor(() => {
      expect(releaseWalletLoad).toBeTypeOf('function')
    })

    let networkSwitchStarted = false
    const networkSwitch = executeNetworkSwitch({
      targetNetwork: 'testnet',
    }).then(() => {
      networkSwitchStarted = true
    })
    await new Promise((resolve) => {
      setTimeout(resolve, 30)
    })
    expect(networkSwitchStarted).toBe(false)
    expect(useWalletStore.getState().networkMode).toBe('signet')

    releaseWalletLoad?.()
    await walletSwitch
    await networkSwitch
    expect(networkSwitchStarted).toBe(true)
  })

  it('re-selecting the committed network while a wallet switch runs aborts that switch', async () => {
    await unlockLoadedWallet(2)
    let releaseWalletLoad: (() => void) | undefined
    loadWallet.mockImplementation(async () => {
      if (releaseWalletLoad == null && useWalletStore.getState().activeWalletId === 4) {
        await new Promise<void>((resolve) => {
          releaseWalletLoad = resolve
        })
      }
      return true
    })

    const walletSwitch = prepareActiveWalletSwitch(4)
    await vi.waitFor(() => {
      expect(releaseWalletLoad).toBeTypeOf('function')
    })

    const networkSwitch = executeNetworkSwitch({ targetNetwork: 'signet' })
    releaseWalletLoad?.()
    await Promise.allSettled([walletSwitch, networkSwitch])

    expect(useWalletStore.getState().activeWalletId).toBe(2)
    expect(useWalletStore.getState().networkMode).toBe('signet')
    expect(getOnchainWasmDescriptorScope()?.walletId).toBe(2)
  })

  it('aborted wallet switch does not start Esplora for the superseded wallet', async () => {
    await unlockLoadedWallet(2)
    let releaseFirstLoad: (() => void) | undefined
    loadWallet.mockImplementation(async () => {
      if (releaseFirstLoad == null && useWalletStore.getState().activeWalletId === 4) {
        await new Promise<void>((resolve) => {
          releaseFirstLoad = resolve
        })
      }
      return true
    })

    const firstSwitch = prepareActiveWalletSwitch(4)
    await vi.waitFor(() => {
      expect(useWalletStore.getState().activeWalletId).toBe(4)
    })
    const secondSwitch = prepareActiveWalletSwitch(5)
    await waitUntilWalletSwitchTargets(5)
    releaseFirstLoad?.()
    await Promise.allSettled([firstSwitch, secondSwitch])

    expect(orchestrateOnchainSyncThenSave).not.toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 4,
        syncKind: 'postUnlock',
      }),
    )
    expect(orchestrateOnchainSyncThenSave).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 5,
        syncKind: 'postUnlock',
      }),
    )
  })

  it('newer wallet switch aborts the previous switch and does not leave the superseded wallet active', async () => {
    await unlockLoadedWallet(2)
    let releaseFirstLoad: (() => void) | undefined
    loadWallet.mockImplementation(async () => {
      if (releaseFirstLoad == null && useWalletStore.getState().activeWalletId === 4) {
        await new Promise<void>((resolve) => {
          releaseFirstLoad = resolve
        })
      }
      return true
    })

    const firstSwitch = prepareActiveWalletSwitch(4)
    await vi.waitFor(() => {
      expect(useWalletStore.getState().activeWalletId).toBe(4)
    })
    const secondSwitch = prepareActiveWalletSwitch(5)
    await waitUntilWalletSwitchTargets(5)
    releaseFirstLoad?.()
    await Promise.allSettled([firstSwitch, secondSwitch])

    expect(updateDescriptorWalletChangeset.mock.calls.map((call) => call[0])).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          walletId: 4,
        }),
      ]),
    )
    expect(useWalletStore.getState().activeWalletId).toBe(5)
    expect(getOnchainWasmDescriptorScope()?.walletId).toBe(5)
  })

  it('choosing the wallet already loading is ignored', async () => {
    await unlockLoadedWallet(2)
    let releaseLoad: (() => void) | undefined
    loadWallet.mockImplementation(async () => {
      await new Promise<void>((resolve) => {
        releaseLoad = resolve
      })
      return true
    })

    const firstSwitch = prepareActiveWalletSwitch(4)
    await vi.waitFor(() => {
      expect(releaseLoad).toBeTypeOf('function')
    })
    const repeatedSwitch = prepareActiveWalletSwitch(4)
    releaseLoad?.()
    await firstSwitch
    await repeatedSwitch

    expect(wrapUpOnchainBeforeDescriptorSwitch).toHaveBeenCalledTimes(1)
    expect(loadWallet).toHaveBeenCalledTimes(1)
    expect(useWalletStore.getState().activeWalletId).toBe(4)
  })

  it('re-selecting the committed wallet while a switch runs reloads that wallet', async () => {
    await unlockLoadedWallet(2)
    let releaseLoad: (() => void) | undefined
    loadWallet.mockImplementation(async () => {
      if (releaseLoad == null && useWalletStore.getState().activeWalletId === 4) {
        await new Promise<void>((resolve) => {
          releaseLoad = resolve
        })
      }
      return true
    })

    const firstSwitch = prepareActiveWalletSwitch(4)
    await vi.waitFor(() => {
      expect(useWalletStore.getState().activeWalletId).toBe(4)
    })
    const revertSwitch = prepareActiveWalletSwitch(2)
    await waitUntilWalletSwitchTargets(2)
    releaseLoad?.()
    await Promise.allSettled([firstSwitch, revertSwitch])

    expect(updateDescriptorWalletChangeset.mock.calls.map((call) => call[0])).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          walletId: 4,
        }),
      ]),
    )
    expect(useWalletStore.getState().activeWalletId).toBe(2)
    expect(getOnchainWasmDescriptorScope()?.walletId).toBe(2)
  })

  it('lock during wallet switch restores the outgoing wallet and then locks', async () => {
    await unlockLoadedWallet(2)
    let releaseLoad: (() => void) | undefined
    loadWallet.mockImplementation(async () => {
      if (releaseLoad == null && useWalletStore.getState().activeWalletId === 4) {
        await new Promise<void>((resolve) => {
          releaseLoad = resolve
        })
      }
      return true
    })

    const walletSwitch = prepareActiveWalletSwitch(4)
    await vi.waitFor(() => {
      expect(useWalletStore.getState().activeWalletId).toBe(4)
    })
    const lockPromise = orchestrateLock()
    releaseLoad?.()
    await Promise.allSettled([walletSwitch, lockPromise])

    expect(useWalletStore.getState().activeWalletId).toBe(2)
    expect(useWalletStore.getState().walletStatus).toBe('locked')
    expect(getOnchainWasmDescriptorScope()?.walletId).not.toBe(4)
  })
})
