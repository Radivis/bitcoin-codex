import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'

const fetchLightningPaymentsForActiveWallet = vi.hoisted(() => vi.fn())
const orchestrateLightningSaveSnapshotPatches = vi.hoisted(() => vi.fn())
const walletState = vi.hoisted(() => ({
  activeWalletId: 1 as number | null,
  networkMode: 'signet' as const,
}))
const lightningState = vi.hoisted(() => ({
  connectedWallets: [
    {
      id: 'conn-1',
      walletId: 1,
      networkMode: 'signet' as const,
      label: 'Wallet 1',
      config: { type: 'nwc' as const },
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: Object.assign(
    (selector: (state: typeof walletState) => unknown) => selector(walletState),
    { getState: () => walletState },
  ),
}))

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: (selector: (state: { isLightningEnabled: boolean }) => unknown) =>
    selector({ isLightningEnabled: true }),
}))

vi.mock('@/stores/lightningStore', () => ({
  useLightningStore: (selector: (state: typeof lightningState) => unknown) =>
    selector(lightningState),
}))

vi.mock('@/hooks/useLightningLifecycleSnapshots', () => ({
  useIsLightningRailLoaded: () => true,
}))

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

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', () => ({
  orchestrateLightningSaveSnapshotPatches: (...args: unknown[]) =>
    orchestrateLightningSaveSnapshotPatches(...args),
}))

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
    walletState.activeWalletId = 1
    walletState.networkMode = 'signet'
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

    walletState.activeWalletId = 2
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
