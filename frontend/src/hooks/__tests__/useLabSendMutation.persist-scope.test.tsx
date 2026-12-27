import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import { onchainRailDescriptorScopesEqual } from '@/lib/wallet/lifecycle/onchain-rail-types'

const getLabChangeAddress = vi.hoisted(() => vi.fn())
const buildAndSignLabTransaction = vi.hoisted(() => vi.fn())
const exportChangeset = vi.hoisted(() => vi.fn())
const updateWalletChangeset = vi.hoisted(() => vi.fn())
const prepareLabWalletTransaction = vi.hoisted(() => vi.fn())
const labOpAddSignedTransaction = vi.hoisted(() => vi.fn())
const wasmDescriptorScope = vi.hoisted(() => ({
  current: {
    walletId: 1,
    networkMode: 'lab' as const,
    addressType: 'taproot' as const,
    accountId: 0,
  } as {
    walletId: number
    networkMode: 'lab'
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
        getLabChangeAddress,
        buildAndSignLabTransaction,
      }),
    {
      getState: () => ({
        getLabChangeAddress,
        buildAndSignLabTransaction,
        exportChangeset,
      }),
    },
  ),
}))

vi.mock('@/hooks/useActiveDashboardValues', () => ({
  useActiveOnchainDashboardValues: () => ({
    currentAddress: 'bcrt1qsender',
  }),
}))

vi.mock('@/lib/wallet/wallet-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/wallet-utils')>()
  return {
    ...actual,
    updateWalletChangeset: (...args: unknown[]) => updateWalletChangeset(...args),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  exportChangesetForPersistence: () => exportChangeset(),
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

vi.mock('@/workers/lab-factory', () => ({
  getLabWorker: () => ({
    prepareLabWalletTransaction,
  }),
  initLabWorkerWithState: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/lab/lab-coordinator', () => ({
  runLabOp: async (run: () => Promise<unknown>) => run(),
}))

vi.mock('@/lib/lab/lab-worker-operations', () => ({
  labOpAddSignedTransaction: (...args: unknown[]) => labOpAddSignedTransaction(...args),
}))

vi.mock('@/hooks/useLabChainStateQuery', () => ({
  setLabChainStateCache: vi.fn(),
}))

vi.mock('@/lib/lab/lab-paginated-queries', () => ({
  invalidateLabPaginatedQueries: vi.fn(),
}))

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}))

import { useWalletStore } from '@/stores/walletStore'
import { useLabSendMutation } from '@/hooks/useSendMutations'

function renderLabSendMutation() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return renderHook(() => useLabSendMutation(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

describe('useLabSendMutation persist scope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    wasmDescriptorScope.current = {
      walletId: 1,
      networkMode: 'lab',
      addressType: 'taproot',
      accountId: 0,
    }
    useWalletStore.setState({
      activeWalletId: 1,
      networkMode: 'lab',
      addressType: AddressType.Taproot,
      accountId: 0,
      loadedDescriptorWallet: {
        networkMode: 'lab',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    getLabChangeAddress.mockResolvedValue('bcrt1qchange')
    prepareLabWalletTransaction.mockResolvedValue({
      utxosJson: '[]',
      mempoolMetadata: {
        sender: 'wallet-1',
        outputsDetail: [{ address: 'bcrt1qrecipient', amountSats: 40_000 }],
      },
      totalInput: 50_000,
    })
    buildAndSignLabTransaction.mockResolvedValue({
      signedTxHex: 'labdeadbeef',
      feeSats: 200,
      hasChange: true,
      finalAmountSats: 40_000,
      originalAmountSats: 40_000,
      isRaisedToMinDust: false,
      isBumpedChangeFree: false,
    })
    labOpAddSignedTransaction.mockResolvedValue({ mempool: [] })
    exportChangeset.mockResolvedValue('{"chain":{"lab":true}}')
    updateWalletChangeset.mockResolvedValue(undefined)
  })

  it('Lab send persists the committed session changeset after sign', async () => {
    const { result } = renderLabSendMutation()
    result.current.mutate({
      normalizedRecipient: 'bcrt1qrecipient',
      amountSats: 40_000,
      effectiveFeeRate: 1,
    })

    await waitFor(() => expect(labOpAddSignedTransaction).toHaveBeenCalled())
    await waitFor(() => expect(updateWalletChangeset).toHaveBeenCalled())
    expect(buildAndSignLabTransaction.mock.invocationCallOrder[0]).toBeLessThan(
      updateWalletChangeset.mock.invocationCallOrder[0],
    )
    expect(updateWalletChangeset).toHaveBeenCalledWith({
      walletId: 1,
      changesetJson: '{"chain":{"lab":true}}',
      networkMode: 'lab',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })
})
