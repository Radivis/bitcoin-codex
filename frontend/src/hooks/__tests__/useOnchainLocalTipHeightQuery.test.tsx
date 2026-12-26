import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, type ReactNode } from '@tanstack/react-query'

import { bdkChangesetJson } from '@/test-utils/bdk-changeset-json-fixtures'
import { useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import {
  markOnchainRailLoadedAfterExternalHydration,
  noteOnchainWasmDescriptorScope,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { railQueryKey } from '@/lib/wallet/session/rail-query-keys'
import type { TransactionDetails } from '@/workers/crypto-types'

const exportChangeset = vi.hoisted(() => vi.fn())

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({ exportChangeset }),
  },
}))

import { useOnchainLocalTipHeightQuery } from '@/hooks/useOnchainLocalTipHeightQuery'

const confirmedTransaction: TransactionDetails = {
  txid: 'aa',
  sentSats: 0,
  receivedSats: 1,
  feeSats: null,
  confirmationBlockHeight: 100,
  confirmationTime: 1,
  isConfirmed: true,
  isLabTx: false,
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
}

function createWrapper(queryClient = createQueryClient()) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

const firstOnchainScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: 'taproot' as const,
  accountId: 0,
}

const secondOnchainScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: 'segwit' as const,
  accountId: 0,
}

describe('useOnchainLocalTipHeightQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const onchainScope = {
      walletId: 1,
      networkMode: 'signet' as const,
      addressType: 'taproot' as const,
      accountId: 0,
    }
    resetLockLifecycleStateForTests()
    resetOnchainLoadLifecycleStateForTests()
    useWalletStore.setState({
      networkMode: 'signet',
      activeWalletId: 1,
      walletStatus: 'unlocked',
      addressType: 'taproot',
      accountId: 0,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: 'taproot',
        accountId: 0,
      },
      onchainDashboardByScope: {},
    })
    syncLockLifecycleFromWalletStore()
    useWalletStore.getState().writeOnchainDashboard(onchainScope, {
      transactions: [confirmedTransaction],
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: onchainScope,
      lightning: null,
      arkade: null,
      bark: null,
    })
    exportChangeset.mockResolvedValue(bdkChangesetJson({ blockHeights: [150] }))
    markOnchainRailLoadedAfterExternalHydration(firstOnchainScope)
  })

  it('on-chain local tip height query stays disabled until the rail is loaded for the active scope', async () => {
    resetOnchainLoadLifecycleStateForTests()

    renderHook(() => useOnchainLocalTipHeightQuery(), {
      wrapper: createWrapper(),
    })

    await new Promise((resolve) => {
      setTimeout(resolve, 20)
    })
    expect(exportChangeset).not.toHaveBeenCalled()
  })

  it('on-chain local tip height query does not cache a tip from a different WASM descriptor', async () => {
    const queryClient = createQueryClient()
    markOnchainRailLoadedAfterExternalHydration(secondOnchainScope)
    noteOnchainWasmDescriptorScope(firstOnchainScope)
    useWalletStore.setState({ addressType: 'segwit' })
    useWalletStore.getState().writeOnchainDashboard(secondOnchainScope, {
      transactions: [confirmedTransaction],
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: secondOnchainScope,
      lightning: null,
      arkade: null,
      bark: null,
    })
    exportChangeset.mockResolvedValue(bdkChangesetJson({ blockHeights: [150] }))

    const { result } = renderHook(() => useOnchainLocalTipHeightQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(result.current.fetchStatus === 'idle' || result.current.isError).toBe(true)
    })
    expect(
      queryClient.getQueryData(
        railQueryKey(
          'onchain',
          onchainRailDescriptorScopeKey(secondOnchainScope),
          'local-tip-height',
          0,
        ),
      ),
    ).not.toBe(150)
  })

  it('reads the local tip from the loaded wallet changeset', async () => {
    const { result } = renderHook(() => useOnchainLocalTipHeightQuery(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(result.current.data).toBe(150)
    })
    expect(exportChangeset).toHaveBeenCalledTimes(1)
  })

  it('does not export a changeset on lab', async () => {
    useWalletStore.setState({ networkMode: 'lab' })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: {
        walletId: 1,
        networkMode: 'lab',
        addressType: 'taproot',
        accountId: 0,
      },
      lightning: null,
      arkade: null,
      bark: null,
    })

    renderHook(() => useOnchainLocalTipHeightQuery(), { wrapper: createWrapper() })

    await new Promise((resolve) => {
      setTimeout(resolve, 20)
    })
    expect(exportChangeset).not.toHaveBeenCalled()
  })

  it('reports an unknown tip when the changeset cannot be exported', async () => {
    exportChangeset.mockRejectedValue(new Error('wallet locked'))

    const { result } = renderHook(() => useOnchainLocalTipHeightQuery(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true)
    })
    expect(result.current.data).toBeNull()
  })

  it('reads the tip again when the transaction list is replaced', async () => {
    const { result } = renderHook(() => useOnchainLocalTipHeightQuery(), {
      wrapper: createWrapper(),
    })
    await waitFor(() => {
      expect(result.current.data).toBe(150)
    })

    exportChangeset.mockResolvedValue(bdkChangesetJson({ blockHeights: [180] }))
    act(() => {
      useWalletStore.getState().writeOnchainDashboard(
        {
          walletId: 1,
          networkMode: 'signet',
          addressType: 'taproot',
          accountId: 0,
        },
        { transactions: [{ ...confirmedTransaction }] },
      )
    })

    await waitFor(() => {
      expect(result.current.data).toBe(180)
    })
    expect(exportChangeset).toHaveBeenCalledTimes(2)
  })
})
