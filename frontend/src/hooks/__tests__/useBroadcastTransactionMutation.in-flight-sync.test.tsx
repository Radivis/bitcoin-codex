import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import { onchainRailDescriptorScopesEqual } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { NO_ACTIVE_WALLET_WASM_MESSAGE } from '@/lib/shared/wasm-crypto-error'

const signAndExtractTransaction = vi.hoisted(() => vi.fn())
const broadcastTransaction = vi.hoisted(() => vi.fn())
const applyUnconfirmedFundingTx = vi.hoisted(() => vi.fn())
const exportChangeset = vi.hoisted(() => vi.fn())
const updateWalletChangeset = vi.hoisted(() => vi.fn())
const orchestrateOnchainSyncThenSave = vi.hoisted(() => vi.fn())
const abandonInFlightOnchainSync = vi.hoisted(() => vi.fn())
const awaitOnchainSyncQuiescence = vi.hoisted(() => vi.fn())
const awaitOnchainSaveQuiescence = vi.hoisted(() => vi.fn())
const awaitOnchainLoadQuiescence = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
const toastSuccess = vi.hoisted(() => vi.fn())
const toastWarning = vi.hoisted(() => vi.fn())
const navigateTo = vi.hoisted(() => vi.fn())

const wasmDescriptorScope = vi.hoisted(() => ({
  current: {
    walletId: 1,
    networkMode: 'signet' as const,
    addressType: 'taproot' as const,
    accountId: 0,
  } as {
    walletId: number
    networkMode: 'signet'
    addressType: 'taproot'
    accountId: number
  } | null,
}))

const syncSnapshot = vi.hoisted(() => ({
  syncPhase: 'not-syncing' as 'not-syncing' | 'syncing' | 'sync-error' | 'not-configured',
  descriptorScope: null as null | {
    walletId: number
    networkMode: 'signet'
    addressType: 'taproot'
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

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateTo,
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) =>
      selector({
        signAndExtractTransaction,
        broadcastTransaction,
        applyUnconfirmedFundingTx,
        exportChangeset,
      }),
    {
      getState: () => ({
        signAndExtractTransaction,
        broadcastTransaction,
        applyUnconfirmedFundingTx,
        exportChangeset,
      }),
    },
  ),
}))

vi.mock('@/lib/wallet/wallet-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/wallet-utils')>()
  return {
    ...actual,
    updateWalletChangeset: (...args: unknown[]) => updateWalletChangeset(...args),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  orchestrateOnchainSyncThenSave: (...args: unknown[]) => orchestrateOnchainSyncThenSave(...args),
  abandonInFlightOnchainSync: (...args: unknown[]) => abandonInFlightOnchainSync(...args),
  awaitOnchainSyncQuiescence: (...args: unknown[]) => awaitOnchainSyncQuiescence(...args),
  getOnchainSyncLifecycleSnapshot: () => syncSnapshot,
  isOnchainSyncInFlight: () => syncSnapshot.syncPhase === 'syncing',
}))

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', () => ({
  awaitOnchainSaveQuiescence: (...args: unknown[]) => awaitOnchainSaveQuiescence(...args),
  getOnchainSaveLifecycleSnapshot: () => saveSnapshot,
}))

vi.mock('@/lib/esplora/esplora-fallback', () => ({
  runWithOptionalEsploraFallback: async (
    _networkMode: string,
    run: (url: string) => Promise<string>,
  ) => run('http://localhost:3002'),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    awaitOnchainLoadQuiescence: (...args: unknown[]) => awaitOnchainLoadQuiescence(...args),
    getOnchainLoadLifecycleSnapshot: () => loadSnapshot,
    getOnchainWasmDescriptorScope: () => wasmDescriptorScope.current,
    onchainWasmStillHoldsOperationScope: (
      operationScope: Parameters<typeof actual.onchainWasmStillHoldsOperationScope>[0],
    ) => onchainRailDescriptorScopesEqual(wasmDescriptorScope.current, operationScope),
    requireOnchainWasmHoldsOperationScope: (
      operationScope: Parameters<typeof actual.requireOnchainWasmHoldsOperationScope>[0],
    ) => {
      if (
        operationScope == null ||
        !onchainRailDescriptorScopesEqual(wasmDescriptorScope.current, operationScope)
      ) {
        throw new Error('On-chain WASM wallet changed')
      }
    },
  }
})

vi.mock('sonner', () => ({
  toast: { error: toastError, success: toastSuccess, warning: toastWarning },
}))

import { useWalletStore } from '@/stores/walletStore'
import { useSendStore } from '@/stores/sendStore'
import { useBroadcastTransactionMutation } from '@/hooks/useSendMutations'

function renderBroadcastMutation() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return renderHook(() => useBroadcastTransactionMutation(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

describe('useBroadcastTransactionMutation during in-flight sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    wasmDescriptorScope.current = {
      walletId: 1,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }
    syncSnapshot.syncPhase = 'syncing'
    syncSnapshot.descriptorScope = {
      walletId: 1,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }
    syncSnapshot.errorMessage = null
    loadSnapshot.loadPhase = 'loaded'
    saveSnapshot.savePhase = 'not-saving'
    useWalletStore.setState({
      activeWalletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    useSendStore.setState({
      step: 2,
      psbt: 'cHNidA==',
      recipient: 'tb1qrecipient',
      amount: '5000',
    })
    signAndExtractTransaction.mockResolvedValue('deadbeef')
    broadcastTransaction.mockResolvedValue('txid-broadcast-1')
    applyUnconfirmedFundingTx.mockResolvedValue(undefined)
    updateWalletChangeset.mockResolvedValue(undefined)
    orchestrateOnchainSyncThenSave.mockResolvedValue(undefined)
    awaitOnchainLoadQuiescence.mockResolvedValue(undefined)
    awaitOnchainSaveQuiescence.mockResolvedValue(undefined)
  })

  it('broadcast while a sync is in flight records the spend without No active wallet', async () => {
    let walletSessionLoaded = true
    abandonInFlightOnchainSync.mockImplementation(async () => {
      walletSessionLoaded = false
      syncSnapshot.syncPhase = 'not-configured'
    })
    awaitOnchainSyncQuiescence.mockImplementation(async () => {
      if (walletSessionLoaded) {
        syncSnapshot.syncPhase = 'not-syncing'
      }
    })
    exportChangeset.mockImplementation(async () => {
      if (!walletSessionLoaded) {
        throw new Error(NO_ACTIVE_WALLET_WASM_MESSAGE)
      }
      return '{"spend":true}'
    })

    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(abandonInFlightOnchainSync).not.toHaveBeenCalled()
    expect(applyUnconfirmedFundingTx).toHaveBeenCalledWith('deadbeef', expect.any(Number))
    expect(updateWalletChangeset).toHaveBeenCalledWith({
      walletId: 1,
      changesetJson: '{"spend":true}',
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    expect(toastError).not.toHaveBeenCalled()
    expect(String(toastSuccess.mock.calls[0]?.[0])).not.toMatch(/No active wallet/)
  })

  it('after Esplora accept, review is cleared even when recording fails', async () => {
    applyUnconfirmedFundingTx.mockRejectedValue(new Error('session apply failed'))

    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(broadcastTransaction).toHaveBeenCalled()
    expect(useSendStore.getState().psbt).toBeNull()
    expect(useSendStore.getState().step).toBe(1)
    expect(navigateTo).toHaveBeenCalledWith({ to: '/wallet' })
  })

  it('record failure after broadcast is a dismissible warning with txid, not a stuck error toast', async () => {
    applyUnconfirmedFundingTx.mockRejectedValue(new Error('session apply failed'))

    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(toastError).not.toHaveBeenCalled()
    expect(toastWarning).toHaveBeenCalled()
    const warningCall = toastWarning.mock.calls[0]
    expect(String(warningCall?.[0])).toMatch(/txid-broadcast-1/)
    expect(String(warningCall?.[0])).toMatch(/broadcast/i)
    expect(warningCall?.[1]).toEqual(
      expect.objectContaining({
        duration: expect.any(Number),
      }),
    )
    expect(warningCall?.[1]?.duration).toBeGreaterThan(0)
    expect(warningCall?.[1]?.duration).not.toBe(Number.POSITIVE_INFINITY)
  })
})
