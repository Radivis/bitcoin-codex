import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import { NO_ACTIVE_WALLET_WASM_MESSAGE } from '@/lib/shared/wasm-crypto-error'

const exportChangeset = vi.hoisted(() => vi.fn())
const updateWalletChangeset = vi.hoisted(() => vi.fn())
const abandonInFlightOnchainSync = vi.hoisted(() => vi.fn())
const abortLoadedWalletScanForPersist = vi.hoisted(() => vi.fn())
const awaitOnchainSyncQuiescence = vi.hoisted(() => vi.fn())
const awaitOnchainSaveQuiescence = vi.hoisted(() => vi.fn())
const awaitOnchainLoadQuiescence = vi.hoisted(() => vi.fn())

const syncSnapshot = vi.hoisted(() => ({
  syncPhase: 'not-syncing' as 'not-syncing' | 'syncing' | 'sync-error',
  descriptorScope: null as null | {
    walletId: number
    networkMode: 'signet' | 'testnet' | 'lab'
    addressType: AddressType
    accountId: number
  },
  errorMessage: null as string | null,
}))

const loadSnapshot = vi.hoisted(() => ({
  loadPhase: 'loaded' as 'loaded' | 'loading',
  networkMode: 'signet' as const,
  errorMessage: null as string | null,
}))

const saveSnapshot = vi.hoisted(() => ({
  savePhase: 'not-saving' as 'not-saving' | 'saving',
  errorMessage: null as string | null,
  descriptorScope: null,
}))

vi.mock('@/lib/wallet/wallet-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/wallet-utils')>()
  return {
    ...actual,
    updateWalletChangeset: (...args: unknown[]) => updateWalletChangeset(...args),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  abandonInFlightOnchainSync: (...args: unknown[]) => abandonInFlightOnchainSync(...args),
  abortLoadedWalletScanForPersist: (...args: unknown[]) =>
    abortLoadedWalletScanForPersist(...args),
  awaitOnchainSyncQuiescence: (...args: unknown[]) => awaitOnchainSyncQuiescence(...args),
  getOnchainSyncLifecycleSnapshot: () => syncSnapshot,
  isOnchainSyncInFlight: () => syncSnapshot.syncPhase === 'syncing',
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    awaitOnchainLoadQuiescence: (...args: unknown[]) => awaitOnchainLoadQuiescence(...args),
    getOnchainLoadLifecycleSnapshot: () => loadSnapshot,
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', () => ({
  awaitOnchainSaveQuiescence: (...args: unknown[]) => awaitOnchainSaveQuiescence(...args),
  getOnchainSaveLifecycleSnapshot: () => saveSnapshot,
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({ exportChangeset }),
  },
}))

import { persistCapturedOnchainChangeset } from '@/lib/wallet/persist-captured-onchain-changeset'
import {
  noteOnchainWasmDescriptorScope,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { useWalletStore } from '@/stores/walletStore'

const operationScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('persistCapturedOnchainChangeset during in-flight sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetOnchainLoadLifecycleStateForTests()
    noteOnchainWasmDescriptorScope(operationScope)
    useWalletStore.setState({
      activeWalletId: operationScope.walletId,
      networkMode: operationScope.networkMode,
      addressType: operationScope.addressType,
      accountId: operationScope.accountId,
    })
    syncSnapshot.syncPhase = 'not-syncing'
    syncSnapshot.descriptorScope = null
    syncSnapshot.errorMessage = null
    loadSnapshot.loadPhase = 'loaded'
    saveSnapshot.savePhase = 'not-saving'
    awaitOnchainLoadQuiescence.mockResolvedValue(undefined)
    awaitOnchainSaveQuiescence.mockResolvedValue(undefined)
    awaitOnchainSyncQuiescence.mockResolvedValue(undefined)
    abandonInFlightOnchainSync.mockResolvedValue(undefined)
    abortLoadedWalletScanForPersist.mockResolvedValue(undefined)
    exportChangeset.mockResolvedValue('{"chain":{}}')
    updateWalletChangeset.mockResolvedValue(undefined)
  })

  it('persistCapturedOnchainChangeset writes while the aborted scan is still running', async () => {
    syncSnapshot.syncPhase = 'syncing'
    syncSnapshot.descriptorScope = operationScope
    let walletSessionLoaded = true
    abandonInFlightOnchainSync.mockImplementation(async () => {
      walletSessionLoaded = false
      syncSnapshot.syncPhase = 'not-configured'
    })
    abortLoadedWalletScanForPersist.mockImplementation(async () => {
      syncSnapshot.syncPhase = 'syncing'
    })
    awaitOnchainSyncQuiescence.mockImplementation(
      () =>
        new Promise<void>(() => {
          // Persist must not wait for this scan.
        }),
    )
    exportChangeset.mockImplementation(async () => {
      if (!walletSessionLoaded) {
        throw new Error(NO_ACTIVE_WALLET_WASM_MESSAGE)
      }
      return '{"spend":true}'
    })

    await persistCapturedOnchainChangeset(operationScope)

    expect(abandonInFlightOnchainSync).not.toHaveBeenCalled()
    expect(abortLoadedWalletScanForPersist).toHaveBeenCalled()
    expect(awaitOnchainSyncQuiescence).not.toHaveBeenCalled()
    expect(updateWalletChangeset).toHaveBeenCalledWith({
      walletId: 1,
      changesetJson: '{"spend":true}',
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('persistEvenWhenSyncFailed writes after a non-repair sync-error', async () => {
    syncSnapshot.syncPhase = 'sync-error'
    syncSnapshot.descriptorScope = operationScope
    syncSnapshot.errorMessage = 'Esplora is unavailable'

    await persistCapturedOnchainChangeset(operationScope, {
      persistEvenWhenSyncFailed: true,
    })

    expect(updateWalletChangeset).toHaveBeenCalledWith({
      walletId: 1,
      changesetJson: '{"chain":{}}',
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('persistEvenWhenSyncFailed stays blocked after BadLocalChainStateError', async () => {
    syncSnapshot.syncPhase = 'sync-error'
    syncSnapshot.descriptorScope = operationScope
    syncSnapshot.errorMessage =
      'Saved wallet blockchain data does not match data from Esplora. Use Full rescan on the wallet dashboard to repair.'

    await expect(
      persistCapturedOnchainChangeset(operationScope, {
        persistEvenWhenSyncFailed: true,
      }),
    ).rejects.toThrow(/Cannot save wallet chain data/)
    expect(updateWalletChangeset).not.toHaveBeenCalled()
  })
})
