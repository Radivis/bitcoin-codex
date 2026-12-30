import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import { onchainRailDescriptorScopesEqual } from '@/lib/wallet/lifecycle/onchain-rail-types'

const signAndExtractTransaction = vi.hoisted(() => vi.fn())
const broadcastTransaction = vi.hoisted(() => vi.fn())
const applyUnconfirmedFundingTx = vi.hoisted(() => vi.fn())
const exportChangeset = vi.hoisted(() => vi.fn())
const updateWalletChangeset = vi.hoisted(() => vi.fn())
const orchestrateOnchainSyncThenSave = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
const toastSuccess = vi.hoisted(() => vi.fn())
const toastWarning = vi.hoisted(() => vi.fn())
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

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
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
}))

vi.mock('@/lib/esplora/esplora-fallback', () => ({
  runWithOptionalEsploraFallback: async (
    _networkMode: string,
    run: (url: string) => Promise<string>,
  ) => run('http://localhost:3002'),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  exportChangesetForPersistence: () => exportChangeset(),
  exportChangesetForPersistenceAfterSyncFailure: () => exportChangeset(),
  awaitOnchainQuiescenceBeforeDescriptorMutation: async () => undefined,
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator')
  >()
  return {
    ...actual,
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

describe('useBroadcastTransactionMutation persist scope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    wasmDescriptorScope.current = {
      walletId: 1,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }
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
    useSendStore.setState({ psbt: 'cHNidA==' })
    signAndExtractTransaction.mockResolvedValue('deadbeef')
    broadcastTransaction.mockResolvedValue('txid-1')
    applyUnconfirmedFundingTx.mockResolvedValue(undefined)
    exportChangeset.mockResolvedValue('{"chain":{}}')
    updateWalletChangeset.mockResolvedValue(undefined)
  })

  it('Broadcast persist uses the captured descriptor coordinates', async () => {
    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(updateWalletChangeset).toHaveBeenCalled())
    expect(updateWalletChangeset).toHaveBeenCalledWith({
      walletId: 1,
      changesetJson: '{"chain":{}}',
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('Broadcast skips sign when WASM already holds another descriptor', async () => {
    wasmDescriptorScope.current = {
      walletId: 2,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }

    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(signAndExtractTransaction).not.toHaveBeenCalled()
    expect(broadcastTransaction).not.toHaveBeenCalled()
    expect(updateWalletChangeset).not.toHaveBeenCalled()
  })

  it('Broadcast skips persist when WASM descriptor scope differs', async () => {
    let resolveExport: ((changesetJson: string) => void) | undefined
    exportChangeset.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveExport = resolve
        }),
    )

    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(exportChangeset).toHaveBeenCalled())
    wasmDescriptorScope.current = {
      walletId: 2,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }
    resolveExport?.('{"chain":{"other":true}}')

    await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true))
    expect(updateWalletChangeset).not.toHaveBeenCalled()
  })

  it('Broadcast records the signed transaction as unconfirmed before persist', async () => {
    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(updateWalletChangeset).toHaveBeenCalled())
    expect(applyUnconfirmedFundingTx).toHaveBeenCalledWith('deadbeef', expect.any(Number))
    expect(broadcastTransaction.mock.invocationCallOrder[0]).toBeLessThan(
      applyUnconfirmedFundingTx.mock.invocationCallOrder[0],
    )
    expect(applyUnconfirmedFundingTx.mock.invocationCallOrder[0]).toBeLessThan(
      exportChangeset.mock.invocationCallOrder[0],
    )
  })

  it('Broadcast does not apply the signed transaction when Esplora broadcast fails', async () => {
    broadcastTransaction.mockRejectedValue(new Error('esplora unavailable'))

    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(applyUnconfirmedFundingTx).not.toHaveBeenCalled()
    expect(updateWalletChangeset).not.toHaveBeenCalled()
  })

  it('Broadcast skips apply when WASM descriptor scope differs after sign', async () => {
    signAndExtractTransaction.mockImplementation(async () => {
      wasmDescriptorScope.current = {
        walletId: 2,
        networkMode: 'signet',
        addressType: 'taproot',
        accountId: 0,
      }
      return 'deadbeef'
    })

    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true))
    expect(broadcastTransaction).toHaveBeenCalled()
    expect(applyUnconfirmedFundingTx).not.toHaveBeenCalled()
    expect(updateWalletChangeset).not.toHaveBeenCalled()
  })

  it('Broadcast apply failure after Esplora accept is not reported as broadcast failure', async () => {
    applyUnconfirmedFundingTx.mockRejectedValue(new Error('session apply failed'))

    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true))
    expect(broadcastTransaction).toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()
    expect(toastWarning).toHaveBeenCalled()
    expect(String(toastWarning.mock.calls[0]?.[0])).not.toMatch(/^Broadcast failed:/)
    expect(String(toastWarning.mock.calls[0]?.[0])).toMatch(/broadcast/i)
  })

  it('Broadcast starts background sync after Esplora accept even if apply fails', async () => {
    applyUnconfirmedFundingTx.mockRejectedValue(new Error('session apply failed'))

    const { result } = renderBroadcastMutation()
    result.current.mutate()

    await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true))
    await waitFor(() => expect(orchestrateOnchainSyncThenSave).toHaveBeenCalled())
    expect(orchestrateOnchainSyncThenSave).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 1,
        syncKind: 'postBroadcast',
      }),
    )
  })
})
