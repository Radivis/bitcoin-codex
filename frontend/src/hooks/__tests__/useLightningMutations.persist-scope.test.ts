import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useLightningStore } from '@/stores/lightningStore'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

const fetchLightningPaymentsForActiveWallet = vi.hoisted(() => vi.fn())
const orchestrateLightningSaveSnapshotPatches = vi.hoisted(() => vi.fn())

vi.mock('@/lib/wallet/periodic-sync/usePeriodicSyncRefetchInterval', () => ({
  usePeriodicSyncRefetchInterval: () => false,
}))

vi.mock('@/lib/lightning/lightning-dashboard-sync', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/lightning/lightning-dashboard-sync')>()
  return {
    ...actual,
    fetchLightningPaymentsForActiveWallet: (...args: unknown[]) =>
      fetchLightningPaymentsForActiveWallet(...args),
  }
})

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateLightningSaveSnapshotPatches: (...args: unknown[]) =>
      orchestrateLightningSaveSnapshotPatches(...args),
  }
})

vi.mock('@/hooks/useLightningLifecycleSnapshots', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useLightningLifecycleSnapshots')>()
  return {
    ...actual,
    useIsLightningRailLoaded: () => true,
  }
})

import { useLightningHistoryQuery } from '@/hooks/useLightningMutations'

function renderHistoryQuery() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return renderHook(() => useLightningHistoryQuery(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children),
  })
}

describe('useLightningHistoryQuery persist scope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLockLifecycleStateForTests()
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'unlocked',
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    syncLockLifecycleFromWalletStore()
    useFeatureStore.setState({ isLightningEnabled: true })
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
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: {
        walletId: 1,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
      lightning: { walletId: 1, networkMode: 'signet' },
      arkade: null,
      bark: null,
    })
    orchestrateLightningSaveSnapshotPatches.mockResolvedValue(undefined)
  })

  it('Lightning history persist uses the wallet that started the fetch', async () => {
    let resolveFetch:
      | ((result: {
          payments: unknown[]
          patches: { connectionId: string }[]
          stalePaymentsAsOf?: string
        }) => void)
      | undefined
    fetchLightningPaymentsForActiveWallet.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve
        }),
    )

    renderHistoryQuery()
    await waitFor(() => expect(fetchLightningPaymentsForActiveWallet).toHaveBeenCalled())

    useWalletStore.setState({ activeWalletId: 2 })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: {
        walletId: 2,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
      lightning: { walletId: 2, networkMode: 'signet' },
      arkade: null,
      bark: null,
    })
    resolveFetch?.({
      payments: [],
      patches: [{ connectionId: 'conn-1' }],
    })

    await waitFor(() => expect(orchestrateLightningSaveSnapshotPatches).toHaveBeenCalled())
    expect(orchestrateLightningSaveSnapshotPatches).toHaveBeenCalledWith({
      walletId: 1,
      networkMode: 'signet',
      patches: [{ connectionId: 'conn-1' }],
    })
    expect(fetchLightningPaymentsForActiveWallet).toHaveBeenCalledWith({
      walletId: 1,
      networkMode: 'signet',
    })
  })
})
