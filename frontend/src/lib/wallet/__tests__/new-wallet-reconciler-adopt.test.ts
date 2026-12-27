import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { TEST_ENCRYPTED_MNEMONIC } from '@/test-utils/signing-load-mocks'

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

const persistNewWalletWithSecrets = vi.hoisted(() => vi.fn())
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

vi.mock('@/db/wallet-persistence', async (importOriginal) => {
  const actual = await (
    await import('@/test-utils/signing-load-mocks')
  ).walletPersistenceModuleWithTestMnemonic(importOriginal)
  return {
    ...actual,
    persistNewWalletWithSecrets: (...args: unknown[]) => persistNewWalletWithSecrets(...args),
  }
})

vi.mock('@/workers/crypto-factory', () => ({
  waitForCryptoWorkerHealthy: (...args: unknown[]) => waitForCryptoWorkerHealthy(...args),
}))

vi.mock('@/lib/wallet/wallet-secrets-session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/wallet-secrets-session')>()
  return {
    ...actual,
    isWalletSecretsSessionActive: async () => true,
  }
})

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

import { persistAndActivateNewWallet } from '@/lib/wallet/new-wallet'
import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'
import {
  resetOnchainLoadLifecycleStateForTests,
  orchestrateOnchainLoad,
  getOnchainWasmDescriptorScope,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { startRailReconciler } from '@/lib/wallet/session/rail-reconciler'
import { productionRailDrivers } from '@/lib/wallet/session/rail-reconciler-drivers'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'
import { useFeatureStore } from '@/stores/featureStore'

const encryptedBlobs = {
  payload: TEST_ENCRYPTED_MNEMONIC,
  mnemonic: TEST_ENCRYPTED_MNEMONIC,
}

function persistParams(walletId: number) {
  return {
    encryptedBlobs,
    firstAddress: 'tb1qnew',
    markNoMnemonicBackup: false,
    existingWalletNames: [] as string[],
    insertWalletRow: async () => walletId,
    queryClient: new QueryClient(),
  }
}

describe('create and import reconciler adopt', () => {
  let stopReconciler: (() => void) | undefined

  beforeEach(() => {
    resetOnchainLoadLifecycleStateForTests()
    resetLockLifecycleStateForTests()
    resetNetworkSwitchQueueForTests()
    vi.clearAllMocks()
    persistNewWalletWithSecrets.mockImplementation(
      async (params: { insertWalletRow: () => Promise<number> }) => params.insertWalletRow(),
    )
    waitForCryptoWorkerHealthy.mockResolvedValue(undefined)
    resolveDescriptorWallet.mockResolvedValue({
      externalDescriptor: 'ext',
      internalDescriptor: 'int',
      changeSet: '{}',
      fullScanDone: false,
    })
    withPersistedChainMismatchRetry.mockImplementation(async (operation, params) => {
      await operation(params)
      return { result: true, usedEmptyChainFallback: false }
    })
    loadWallet.mockResolvedValue(true)
    getCurrentAddress.mockResolvedValue('tb1qnew')
    refreshWalletStoreFromLoadedBdk.mockResolvedValue(undefined)
    invalidateOnchainDashboardQueries.mockReturnValue(undefined)
    orchestrateOnchainSyncThenSave.mockResolvedValue(undefined)
    wrapUpOnchainBeforeDescriptorSwitch.mockResolvedValue(undefined)
    exportChangesetForNetworkSwitch.mockResolvedValue('{"wallet":2}')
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
  })

  it('persistAndActivateNewWallet first create loads WASM once and starts setupInitial without postUnlock', async () => {
    await persistAndActivateNewWallet(persistParams(4))

    expect(loadWallet).toHaveBeenCalledTimes(1)
    expect(getOnchainWasmDescriptorScope()).toEqual({
      walletId: 4,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(orchestrateOnchainSyncThenSave).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 4,
        syncKind: 'setupInitial',
      }),
    )
    expect(orchestrateOnchainSyncThenSave).not.toHaveBeenCalledWith(
      expect.objectContaining({ syncKind: 'postUnlock' }),
    )
  })

  it('persistAndActivateNewWallet add-wallet loads WASM once and starts setupInitial without postUnlock', async () => {
    useWalletStore.setState({
      activeWalletId: 2,
      walletStatus: 'unlocked',
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    syncLockLifecycleWithActiveWallet(2)
    syncLockLifecycleFromWalletStore()
    await orchestrateOnchainLoad({
      walletId: 2,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      clearLastSyncTime: true,
    })
    loadWallet.mockClear()
    orchestrateOnchainSyncThenSave.mockClear()

    await persistAndActivateNewWallet({
      ...persistParams(4),
      existingWalletNames: ['Main Wallet'],
    })

    expect(loadWallet).toHaveBeenCalledTimes(1)
    expect(getOnchainWasmDescriptorScope()).toEqual({
      walletId: 4,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(orchestrateOnchainSyncThenSave).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 4,
        syncKind: 'setupInitial',
      }),
    )
    expect(orchestrateOnchainSyncThenSave).not.toHaveBeenCalledWith(
      expect.objectContaining({ syncKind: 'postUnlock' }),
    )
  })

  it('persistAndActivateNewWallet skips a second WASM load when the new wallet is already loaded', async () => {
    await persistAndActivateNewWallet(persistParams(4))
    loadWallet.mockClear()

    await orchestrateOnchainLoad({
      walletId: 4,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      clearLastSyncTime: true,
    })

    expect(loadWallet).not.toHaveBeenCalled()
    expect(getOnchainWasmDescriptorScope()).toEqual({
      walletId: 4,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('prepareActiveWalletSwitch leaves WASM holding the new wallet', async () => {
    useWalletStore.setState({
      activeWalletId: 2,
      walletStatus: 'unlocked',
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    syncLockLifecycleWithActiveWallet(2)
    syncLockLifecycleFromWalletStore()
    await orchestrateOnchainLoad({
      walletId: 2,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      clearLastSyncTime: true,
    })
    loadWallet.mockClear()

    await prepareActiveWalletSwitch(4)

    expect(loadWallet).toHaveBeenCalledTimes(1)
    expect(getOnchainWasmDescriptorScope()).toEqual({
      walletId: 4,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(useWalletStore.getState().activeWalletId).toBe(4)
    expect(useWalletStore.getState().walletStatus).toBe('unlocked')
  })
})
