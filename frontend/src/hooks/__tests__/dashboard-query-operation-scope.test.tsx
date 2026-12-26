import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { barkRailScopeKey } from '@/lib/wallet/lifecycle/bark-rail-types'
import {
  markOnchainRailLoadedAfterExternalHydration,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { resetOnchainSyncLifecycleStateForTests } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import { resetOnchainSaveLifecycleStateForTests } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import {
  replaceBarkLoadLifecycleSnapshotForTests,
  resetBarkLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { railQueryKey } from '@/lib/wallet/session/rail-query-keys'

const getArkadeBalance = vi.hoisted(() => vi.fn())
const arkadeHasOpenSession = vi.hoisted(() => vi.fn())
const barkHistory = vi.hoisted(() => vi.fn())
const runIncrementalDashboardWalletSync = vi.hoisted(() => vi.fn())
const usePeriodicSyncRefetchInterval = vi.hoisted(() => vi.fn())

vi.mock('@/lib/wallet/periodic-sync/usePeriodicSyncRefetchInterval', () => ({
  usePeriodicSyncRefetchInterval: (...args: unknown[]) =>
    usePeriodicSyncRefetchInterval(...args),
}))

vi.mock('@/lib/wallet/wallet-utils', () => ({
  runIncrementalDashboardWalletSync: (...args: unknown[]) =>
    runIncrementalDashboardWalletSync(...args),
}))

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({
    getBalance: (...args: unknown[]) => getArkadeBalance(...args),
    hasOpenSession: (...args: unknown[]) => arkadeHasOpenSession(...args),
  }),
  getArkadeWorkerIfExists: vi.fn(() => null),
  terminateArkadeWorker: vi.fn(),
}))

vi.mock('@/workers/bark-factory', () => ({
  getBarkWorker: () => ({
    history: (...args: unknown[]) => barkHistory(...args),
  }),
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: vi.fn(async () => true),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator')>()
  return {
    ...actual,
    scheduleBackgroundArkadeOperatorSync: vi.fn(),
  }
})

vi.mock('@/hooks/useArkadeLifecycleSnapshots', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useArkadeLifecycleSnapshots')>()
  return {
    ...actual,
    useIsArkadeSessionReady: () => true,
  }
})

vi.mock('@/lib/arkade/arkade-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/arkade/arkade-utils')>()
  return {
    ...actual,
    isArkadeActiveForNetworkMode: () => true,
  }
})

import { useArkadeBalanceQuery } from '@/hooks/useArkadeQueries'
import { useBarkHistoryQuery } from '@/hooks/useBarkHistoryQuery'
import { useOnchainPeriodicSyncQuery } from '@/hooks/useOnchainPeriodicSyncQuery'

const firstOnchainScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

const arkadeScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  arkadeAccountId: 'acct-1',
}
const secondArkadeScope = {
  walletId: 2,
  networkMode: 'signet' as const,
  arkadeAccountId: 'acct-2',
}
const barkScope = { walletId: 1, networkMode: 'signet' as const }
const secondBarkScope = { walletId: 2, networkMode: 'signet' as const }

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
}

function unlockSignetWallet() {
  useWalletStore.setState({
    activeWalletId: 1,
    walletStatus: 'unlocked',
    networkMode: 'signet',
    addressType: AddressType.Taproot,
    accountId: 0,
    activeArkadeAccountId: 'acct-1',
    loadedDescriptorWallet: {
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    },
  })
  syncLockLifecycleFromWalletStore()
}

describe('dashboard query operation scope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLockLifecycleStateForTests()
    resetOnchainLoadLifecycleStateForTests()
    resetOnchainSyncLifecycleStateForTests()
    resetOnchainSaveLifecycleStateForTests()
    resetBarkLoadLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().clearActiveDashboardScopes()
    useFeatureStore.setState({
      isLightningEnabled: true,
      isArkadeEnabled: true,
      isBarkEnabled: true,
      isMainnetAccessEnabled: false,
    })
    unlockSignetWallet()
    getArkadeBalance.mockResolvedValue({
      offchainSpendableSats: 1,
      boardingSpendableSats: 0,
      boardingPendingSats: 0,
      pendingBatchIntents: [],
    })
    arkadeHasOpenSession.mockResolvedValue(true)
    barkHistory.mockResolvedValue([])
    runIncrementalDashboardWalletSync.mockResolvedValue(undefined)
    usePeriodicSyncRefetchInterval.mockReturnValue(300_000)
  })

  it('bark history query does not store the next wallet rows under the previous scope key', async () => {
    const queryClient = createQueryClient()
    const historyResolvers: Array<(rows: { id: string }[]) => void> = []
    barkHistory.mockImplementation(
      () =>
        new Promise<{ id: string }[]>((resolve) => {
          historyResolvers.push(resolve)
        }),
    )
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: null,
      arkade: null,
      bark: barkScope,
    })
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: barkScope,
      errorMessage: null,
      receiveKeyIndex: 0,
    })

    const { rerender } = renderHook(() => useBarkHistoryQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => expect(barkHistory).toHaveBeenCalled())

    act(() => {
      useWalletStore.setState({ activeWalletId: 2 })
      useDashboardStore.getState().setActiveDashboardScopes({
        onchain: { ...firstOnchainScope, walletId: 2 },
        lightning: null,
        arkade: null,
        bark: secondBarkScope,
      })
      replaceBarkLoadLifecycleSnapshotForTests({
        loadPhase: 'loaded',
        networkMode: 'signet',
        railScope: secondBarkScope,
        errorMessage: null,
        receiveKeyIndex: 0,
      })
    })
    rerender()

    historyResolvers[0]?.([{ id: 'from-wallet-2' }])

    await waitFor(() => {
      expect(queryClient.getQueryState(railQueryKey('bark', barkRailScopeKey(barkScope), 'history'))?.fetchStatus).toBe(
        'idle',
      )
    })
    expect(
      queryClient.getQueryData(railQueryKey('bark', barkRailScopeKey(barkScope), 'history')),
    ).not.toEqual([{ id: 'from-wallet-2' }])
  })

  it('completed arkade balance fetch writes the starting scope key', async () => {
    const queryClient = createQueryClient()
    const startingBalance = {
      offchainSpendableSats: 42,
      boardingSpendableSats: 0,
      boardingPendingSats: 0,
      pendingBatchIntents: [] as never[],
    }
    getArkadeBalance.mockResolvedValue(startingBalance)
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: null,
      arkade: arkadeScope,
      bark: null,
    })

    const { result } = renderHook(() => useArkadeBalanceQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(result.current.data).toEqual(startingBalance)
    })
    expect(
      queryClient.getQueryData(
        railQueryKey('arkade', arkadeRailScopeKey(arkadeScope), 'balance'),
      ),
    ).toEqual(startingBalance)
  })

  it('arkade balance query does not store the next wallet balance under the previous scope key', async () => {
    const queryClient = createQueryClient()
    const balanceResolvers: Array<
      (balance: {
        offchainSpendableSats: number
        boardingSpendableSats: number
        boardingPendingSats: number
        pendingBatchIntents: never[]
      }) => void
    > = []
    getArkadeBalance.mockImplementation(
      () =>
        new Promise((resolve) => {
          balanceResolvers.push(resolve)
        }),
    )
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: null,
      arkade: arkadeScope,
      bark: null,
    })

    const { rerender } = renderHook(() => useArkadeBalanceQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => expect(getArkadeBalance).toHaveBeenCalled())

    act(() => {
      useWalletStore.setState({
        activeWalletId: 2,
        activeArkadeAccountId: 'acct-2',
      })
      useDashboardStore.getState().setActiveDashboardScopes({
        onchain: { ...firstOnchainScope, walletId: 2 },
        lightning: null,
        arkade: secondArkadeScope,
        bark: null,
      })
      arkadeHasOpenSession.mockImplementation(
        async (params: { walletId: number; arkadeAccountId: string }) =>
          params.walletId === 2 && params.arkadeAccountId === 'acct-2',
      )
    })
    rerender()

    balanceResolvers[0]?.({
      offchainSpendableSats: 99,
      boardingSpendableSats: 0,
      boardingPendingSats: 0,
      pendingBatchIntents: [],
    })

    await waitFor(() => {
      expect(
        queryClient.getQueryState(
          railQueryKey('arkade', arkadeRailScopeKey(arkadeScope), 'balance'),
        )?.fetchStatus,
      ).toBe('idle')
    })
    expect(
      queryClient.getQueryData(
        railQueryKey('arkade', arkadeRailScopeKey(arkadeScope), 'balance'),
      ),
    ).not.toEqual(expect.objectContaining({ offchainSpendableSats: 99 }))
  })

  it('on-chain periodic sync uses the captured descriptor scope', async () => {
    const queryClient = createQueryClient()
    markOnchainRailLoadedAfterExternalHydration(firstOnchainScope)
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: null,
      arkade: null,
      bark: null,
    })

    renderHook(() => useOnchainPeriodicSyncQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(runIncrementalDashboardWalletSync).toHaveBeenCalledWith({
        networkMode: 'signet',
        activeWalletId: 1,
        addressType: AddressType.Taproot,
        accountId: 0,
      })
    })
  })
})
