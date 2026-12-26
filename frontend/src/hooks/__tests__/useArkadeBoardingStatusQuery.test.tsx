import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { arkadeBoardingStatusQueryKey } from '@/lib/arkade/arkade-query-keys'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

const getBoardingStatus = vi.hoisted(() => vi.fn())
const arkadeHasOpenSession = vi.hoisted(() => vi.fn())

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({
    getBoardingStatus: (...args: unknown[]) => getBoardingStatus(...args),
    hasOpenSession: (...args: unknown[]) => arkadeHasOpenSession(...args),
  }),
  getArkadeWorkerIfExists: vi.fn(() => null),
  terminateArkadeWorker: vi.fn(),
}))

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

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: vi.fn(async () => true),
}))

import { useArkadeBoardingStatusQuery } from '@/hooks/useArkadeQueries'

const arkadeScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  arkadeAccountId: 'acct-1',
}

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('useArkadeBoardingStatusQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLockLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().clearActiveDashboardScopes()
    useFeatureStore.setState({
      isArkadeEnabled: true,
      isMainnetAccessEnabled: false,
    })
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
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: {
        walletId: 1,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
      lightning: null,
      arkade: arkadeScope,
      bark: null,
    })
    arkadeHasOpenSession.mockResolvedValue(true)
    getBoardingStatus.mockResolvedValue({
      boardingAddress: 'tb1qboard',
      trackedAddresses: ['tb1qboard'],
      spendableSats: 200000,
      pendingSats: 0,
      expiredSats: 0,
      pendingBatchIntents: [],
    })
  })

  it('arkade boarding status query reads the active scope', async () => {
    const { result } = renderHook(() => useArkadeBoardingStatusQuery(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(result.current.data?.spendableSats).toBe(200000)
    })
    expect(getBoardingStatus).toHaveBeenCalled()
    expect(arkadeHasOpenSession).toHaveBeenCalledWith(arkadeScope)
    expect(arkadeBoardingStatusQueryKey(arkadeScope)[2]).toBe('1:signet:acct-1')
  })
})
