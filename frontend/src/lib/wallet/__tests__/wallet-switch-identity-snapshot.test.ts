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
const wrapUpOnchainBeforeDescriptorSwitch = vi.hoisted(() => vi.fn())
const exportChangesetForNetworkSwitch = vi.hoisted(() => vi.fn())
const updateDescriptorWalletChangeset = vi.hoisted(() => vi.fn())
const loadCustomEsploraUrl = vi.hoisted(() => vi.fn())
const syncActiveWalletAndUpdateState = vi.hoisted(() => vi.fn())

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

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      loadWallet,
      getCurrentAddress,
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
    syncActiveWalletAndUpdateState: (...args: unknown[]) =>
      syncActiveWalletAndUpdateState(...args),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateOnchainSave: vi.fn().mockResolvedValue(undefined),
  }
})

import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'
import {
  getOnchainLoadLifecycleSnapshot,
  orchestrateOnchainLoad,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  orchestrateOnchainSyncThenSave,
  resetOnchainSyncLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'
import { startRailReconciler } from '@/lib/wallet/session/rail-reconciler'
import { productionRailDrivers } from '@/lib/wallet/session/rail-reconciler-drivers'
import { useFeatureStore } from '@/stores/featureStore'

const TAPROOT_SCOPE = {
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('wallet switch identity and on-chain snapshot', () => {
  let stopReconciler: (() => void) | undefined

  beforeEach(() => {
    resetOnchainLoadLifecycleStateForTests()
    resetOnchainSyncLifecycleStateForTests()
    resetLockLifecycleStateForTests()
    resetNetworkSwitchQueueForTests()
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
    wrapUpOnchainBeforeDescriptorSwitch.mockResolvedValue(undefined)
    exportChangesetForNetworkSwitch.mockResolvedValue('{"wallet":2}')
    updateDescriptorWalletChangeset.mockResolvedValue(undefined)
    loadCustomEsploraUrl.mockResolvedValue(null)
    syncActiveWalletAndUpdateState.mockResolvedValue(undefined)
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
  }

  it('wallet switch publishes the destination loading snapshot before changing wallet id', async () => {
    await unlockLoadedWallet(2)
    const callOrder: string[] = []
    const unsubscribe = useWalletStore.subscribe((state, previous) => {
      if (state.activeWalletId !== previous.activeWalletId) {
        callOrder.push(`setActiveWallet:${getOnchainLoadLifecycleSnapshot().loadPhase}:${getOnchainLoadLifecycleSnapshot().railScope?.walletId}`)
      }
    })

    await prepareActiveWalletSwitch(4)
    unsubscribe()

    expect(callOrder[0]).toBe('setActiveWallet:loading:4')
  })

  it('at wallet-switch identity change the load snapshot already names the destination wallet', async () => {
    await unlockLoadedWallet(2)
    let snapshotAtIdentityChange: ReturnType<typeof getOnchainLoadLifecycleSnapshot> | null =
      null
    const unsubscribe = useWalletStore.subscribe((state, previous) => {
      if (state.activeWalletId === 4 && previous.activeWalletId === 2) {
        snapshotAtIdentityChange = getOnchainLoadLifecycleSnapshot()
      }
    })

    await prepareActiveWalletSwitch(4)
    unsubscribe()

    expect(snapshotAtIdentityChange).toEqual({
      loadPhase: 'loading',
      networkMode: 'signet',
      railScope: {
        walletId: 4,
        ...TAPROOT_SCOPE,
      },
      errorMessage: null,
    })
  })

  it('sync for the destination wallet is rejected while the switch load is still in flight', async () => {
    await unlockLoadedWallet(2)
    let syncAtIdentityChange: Promise<void> | undefined
    const unsubscribe = useWalletStore.subscribe((state, previous) => {
      if (state.activeWalletId === 4 && previous.activeWalletId === 2) {
        syncAtIdentityChange = orchestrateOnchainSyncThenSave({
          walletId: 4,
          ...TAPROOT_SCOPE,
          syncKind: 'incrementalDashboard',
          useFullScan: false,
          markFullScanDone: false,
        })
      }
    })

    await prepareActiveWalletSwitch(4)
    unsubscribe()

    expect(syncAtIdentityChange).toBeDefined()
    await expect(syncAtIdentityChange).rejects.toThrow(
      'On-chain sync requires loaded WASM wallet',
    )
  })
})
