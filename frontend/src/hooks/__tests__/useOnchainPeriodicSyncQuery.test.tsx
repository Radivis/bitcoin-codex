import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider, type ReactNode } from '@tanstack/react-query'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import {
  markOnchainRailLoadedAfterExternalHydration,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

const runIncrementalDashboardWalletSync = vi.hoisted(() => vi.fn())
const usePeriodicSyncRefetchInterval = vi.hoisted(() => vi.fn())

vi.mock('@/lib/wallet/wallet-utils', () => ({
  runIncrementalDashboardWalletSync: (...args: unknown[]) =>
    runIncrementalDashboardWalletSync(...args),
}))

vi.mock('@/lib/wallet/periodic-sync/usePeriodicSyncRefetchInterval', () => ({
  usePeriodicSyncRefetchInterval: (...args: unknown[]) =>
    usePeriodicSyncRefetchInterval(...args),
}))

import { useOnchainPeriodicSyncQuery } from '@/hooks/useOnchainPeriodicSyncQuery'

const onchainScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('useOnchainPeriodicSyncQuery PER-SYNC-20', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLockLifecycleStateForTests()
    resetOnchainLoadLifecycleStateForTests()
    useWalletStore.setState({
      networkMode: 'signet',
      activeWalletId: 1,
      walletStatus: 'unlocked',
      addressType: AddressType.Taproot,
      accountId: 0,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    syncLockLifecycleFromWalletStore()
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: onchainScope,
      lightning: null,
      arkade: null,
      bark: null,
    })
    markOnchainRailLoadedAfterExternalHydration(onchainScope)
    runIncrementalDashboardWalletSync.mockResolvedValue(undefined)
  })

  it('does not run queryFn when periodic sync is off', async () => {
    usePeriodicSyncRefetchInterval.mockReturnValue(false)

    await act(async () => {
      renderHook(() => useOnchainPeriodicSyncQuery(), { wrapper: createWrapper() })
      await new Promise((resolve) => {
        setTimeout(resolve, 50)
      })
    })

    expect(runIncrementalDashboardWalletSync).not.toHaveBeenCalled()
  })

  it('runs queryFn when periodic sync is on and rail loaded', async () => {
    usePeriodicSyncRefetchInterval.mockReturnValue(300_000)

    renderHook(() => useOnchainPeriodicSyncQuery(), { wrapper: createWrapper() })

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
