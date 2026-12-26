import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useLightningStore } from '@/stores/lightningStore'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { lightningRailScopeKey } from '@/lib/wallet/lifecycle/lightning-rail-types'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { barkRailScopeKey } from '@/lib/wallet/lifecycle/bark-rail-types'
import {
  markOnchainRailLoadedAfterExternalHydration,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { resetOnchainSyncLifecycleStateForTests } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import { resetOnchainSaveLifecycleStateForTests } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import {
  replaceLightningLoadLifecycleSnapshotForTests,
  resetLightningLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator'
import {
  replaceArkadeLoadLifecycleSnapshotForTests,
  resetArkadeLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import {
  replaceBarkLoadLifecycleSnapshotForTests,
  resetBarkLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { railQueryKey } from '@/lib/wallet/session/rail-query-keys'

const resolveOnchainEsploraSyncMetadata = vi.hoisted(() => vi.fn())
const fetchLightningPaymentsForActiveWallet = vi.hoisted(() => vi.fn())
const getArkadeBalance = vi.hoisted(() => vi.fn())
const barkHistory = vi.hoisted(() => vi.fn())

vi.mock('@/lib/wallet/onchain-dashboard-sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/onchain-dashboard-sync')>()
  return {
    ...actual,
    resolveOnchainEsploraSyncMetadata: (...args: unknown[]) =>
      resolveOnchainEsploraSyncMetadata(...args),
  }
})

vi.mock('@/lib/lightning/lightning-dashboard-sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/lightning/lightning-dashboard-sync')>()
  return {
    ...actual,
    fetchLightningPaymentsForActiveWallet: (...args: unknown[]) =>
      fetchLightningPaymentsForActiveWallet(...args),
  }
})

vi.mock('@/lib/wallet/periodic-sync/usePeriodicSyncRefetchInterval', () => ({
  usePeriodicSyncRefetchInterval: () => false,
}))

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({
    getBalance: (...args: unknown[]) => getArkadeBalance(...args),
    hasOpenSession: vi.fn(async () => true),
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

import { useOnchainEsploraSyncMetadataQuery } from '@/hooks/useOnchainDashboardQueries'
import { useLightningHistoryQuery } from '@/hooks/useLightningMutations'
import { useArkadeBalanceQuery } from '@/hooks/useArkadeQueries'
import { useArkadeSyncMetadataQuery } from '@/hooks/useArkadeDashboardQueries'
import { useBarkHistoryQuery } from '@/hooks/useBarkHistoryQuery'

const firstOnchainScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

const secondOnchainScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.SegWit,
  accountId: 0,
}

const lightningScope = { walletId: 1, networkMode: 'signet' as const }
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

describe('dashboard query scope reads', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLockLifecycleStateForTests()
    resetOnchainLoadLifecycleStateForTests()
    resetOnchainSyncLifecycleStateForTests()
    resetOnchainSaveLifecycleStateForTests()
    resetLightningLoadLifecycleStateForTests()
    resetArkadeLoadLifecycleStateForTests()
    resetBarkLoadLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().clearActiveDashboardScopes()
    useFeatureStore.setState({
      isLightningEnabled: true,
      isArkadeEnabled: true,
      isBarkEnabled: true,
      isMainnetAccessEnabled: false,
    })
    useLightningStore.setState({
      connectedWallets: [
        {
          id: 'conn-1',
          walletId: 1,
          networkMode: 'signet',
          label: 'Wallet 1',
          config: { type: 'nwc' },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    })
    unlockSignetWallet()
    resolveOnchainEsploraSyncMetadata.mockResolvedValue({ isStaleOnchain: false })
    fetchLightningPaymentsForActiveWallet.mockResolvedValue({
      payments: [],
      patches: [],
    })
    getArkadeBalance.mockResolvedValue({
      offchainSpendableSats: 1,
      boardingSpendableSats: 0,
      boardingPendingSats: 0,
      pendingBatchIntents: [],
    })
    barkHistory.mockResolvedValue([])
  })

  it('on-chain metadata query reads the active scope key', async () => {
    const queryClient = createQueryClient()
    const scopeKey = onchainRailDescriptorScopeKey(firstOnchainScope)
    const queryKey = railQueryKey('onchain', scopeKey, 'esplora', null)
    queryClient.setQueryData(queryKey, {
      isStaleOnchain: true,
      lastSuccessfulEsploraSyncAt: '2026-01-01T00:00:00.000Z',
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: null,
      arkade: null,
      bark: null,
    })
    markOnchainRailLoadedAfterExternalHydration(firstOnchainScope)

    const { result } = renderHook(() => useOnchainEsploraSyncMetadataQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(result.current.data?.isStaleOnchain).toBe(true)
    })
  })

  it('lightning history query reads the active scope key', async () => {
    const queryClient = createQueryClient()
    fetchLightningPaymentsForActiveWallet.mockResolvedValue({
      payments: [{ paymentHash: 'from-wallet-1' }],
      patches: [],
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: lightningScope,
      arkade: null,
      bark: null,
    })
    replaceLightningLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: lightningScope,
      errorMessage: null,
    })

    const { result } = renderHook(() => useLightningHistoryQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(result.current.data?.payments).toEqual([{ paymentHash: 'from-wallet-1' }])
    })
    expect(fetchLightningPaymentsForActiveWallet).toHaveBeenCalled()
    expect(
      queryClient.getQueryData(
        railQueryKey(
          'lightning',
          lightningRailScopeKey(lightningScope),
          'history',
          'conn-1',
        ),
      ),
    ).toEqual({
      payments: [{ paymentHash: 'from-wallet-1' }],
      stalePaymentsAsOf: undefined,
    })
  })

  it('arkade balance query reads the active scope key', async () => {
    const queryClient = createQueryClient()
    getArkadeBalance.mockResolvedValue({
      offchainSpendableSats: 42,
      boardingSpendableSats: 0,
      boardingPendingSats: 0,
      pendingBatchIntents: [],
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: null,
      arkade: arkadeScope,
      bark: null,
    })
    replaceArkadeLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: arkadeScope,
      errorMessage: null,
    })

    const { result } = renderHook(() => useArkadeBalanceQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(result.current.data?.offchainSpendableSats).toBe(42)
    })
    expect(getArkadeBalance).toHaveBeenCalled()
    expect(
      queryClient.getQueryData(
        railQueryKey('arkade', arkadeRailScopeKey(arkadeScope), 'balance'),
      ),
    ).toEqual({
      offchainSpendableSats: 42,
      boardingSpendableSats: 0,
      boardingPendingSats: 0,
      pendingBatchIntents: [],
    })
  })

  it('bark history query reads the active scope key', async () => {
    const queryClient = createQueryClient()
    const scopeKey = barkRailScopeKey(barkScope)
    const queryKey = railQueryKey('bark', scopeKey, 'history')
    queryClient.setQueryData(queryKey, [{ id: 'cached-bark' }])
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

    const { result } = renderHook(() => useBarkHistoryQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(result.current.data).toEqual([{ id: 'cached-bark' }])
    })
  })

  it('descriptor switch does not keep previous on-chain query data', async () => {
    const queryClient = createQueryClient()
    queryClient.setQueryData(
      railQueryKey('onchain', onchainRailDescriptorScopeKey(firstOnchainScope), 'esplora', null),
      { isStaleOnchain: true },
    )
    queryClient.setQueryData(
      railQueryKey('onchain', onchainRailDescriptorScopeKey(secondOnchainScope), 'esplora', null),
      { isStaleOnchain: false },
    )
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: null,
      arkade: null,
      bark: null,
    })
    markOnchainRailLoadedAfterExternalHydration(firstOnchainScope)

    const { result, rerender } = renderHook(() => useOnchainEsploraSyncMetadataQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(result.current.data?.isStaleOnchain).toBe(true)
    })

    act(() => {
      useWalletStore.setState({ addressType: AddressType.SegWit })
      useDashboardStore.getState().setActiveDashboardScopes({
        onchain: secondOnchainScope,
        lightning: null,
        arkade: null,
        bark: null,
      })
      markOnchainRailLoadedAfterExternalHydration(secondOnchainScope)
    })
    rerender()

    await waitFor(() => {
      expect(result.current.data?.isStaleOnchain).toBe(false)
    })
  })

  it('completed bark history fetch writes the starting scope key', async () => {
    const queryClient = createQueryClient()
    barkHistory.mockResolvedValue([{ id: 'from-wallet-1' }])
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

    const { result } = renderHook(() => useBarkHistoryQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(result.current.data).toEqual([{ id: 'from-wallet-1' }])
    })
    expect(
      queryClient.getQueryData(
        railQueryKey('bark', barkRailScopeKey(barkScope), 'history'),
      ),
    ).toEqual([{ id: 'from-wallet-1' }])
  })

  it('late bark history fetch is dropped after the scope changes', async () => {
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

    const { result, rerender } = renderHook(() => useBarkHistoryQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => expect(barkHistory).toHaveBeenCalled())

    const secondBarkScope = { walletId: 2, networkMode: 'signet' as const }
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

    historyResolvers[0]?.([{ id: 'from-wallet-1' }])

    await waitFor(() => {
      expect(
        queryClient.getQueryState(
          railQueryKey('bark', barkRailScopeKey(barkScope), 'history'),
        )?.fetchStatus,
      ).toBe('idle')
    })
    expect(
      queryClient.getQueryData(
        railQueryKey('bark', barkRailScopeKey(barkScope), 'history'),
      ),
    ).not.toEqual([{ id: 'from-wallet-1' }])
    expect(result.current.data).not.toEqual([{ id: 'from-wallet-1' }])
  })

  it('keepPreviousData does not carry previous-scope rows', async () => {
    const queryClient = createQueryClient()
    queryClient.setQueryData(
      railQueryKey('arkade', arkadeRailScopeKey(arkadeScope), 'operator', null),
      { isStaleArkade: true },
    )
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: null,
      arkade: arkadeScope,
      bark: null,
    })
    replaceArkadeLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: arkadeScope,
      errorMessage: null,
    })

    const { result, rerender } = renderHook(() => useArkadeSyncMetadataQuery(), {
      wrapper: createWrapper(queryClient),
    })

    await waitFor(() => {
      expect(result.current.data).toEqual({ isStaleArkade: true })
    })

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
      replaceArkadeLoadLifecycleSnapshotForTests({
        loadPhase: 'loaded',
        networkMode: 'signet',
        railScope: secondArkadeScope,
        errorMessage: null,
      })
    })
    rerender()

    expect(result.current.data).not.toEqual({ isStaleArkade: true })
    expect(result.current.isPlaceholderData).toBe(false)
  })
})
