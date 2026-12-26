import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

const getArkadeBalance = vi.hoisted(() => vi.fn())
const arkadeHasOpenSession = vi.hoisted(() => vi.fn())

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({
    getBalance: (...args: unknown[]) => getArkadeBalance(...args),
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

vi.mock('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator')>()
  return {
    ...actual,
    scheduleBackgroundArkadeOperatorSync: vi.fn(),
  }
})

import { useArkadeBalanceQuery } from '@/hooks/useArkadeQueries'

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

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('useArkadeBalanceQuery initialData', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLockLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().clearActiveDashboardScopes()
    useFeatureStore.setState({
      isLightningEnabled: false,
      isArkadeEnabled: true,
      isBarkEnabled: false,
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
      onchain: firstOnchainScope,
      lightning: null,
      arkade: arkadeScope,
      bark: null,
    })
    useWalletStore.getState().writeArkadeDashboard(arkadeScope, {
      balance: {
        offchainSpendableSats: 42,
        boardingSpendableSats: 0,
        boardingPendingSats: 0,
        pendingBatchIntents: [],
      },
    })
    getArkadeBalance.mockImplementation(() => new Promise(() => undefined))
    arkadeHasOpenSession.mockResolvedValue(true)
  })

  it('arkade balance query does not seed initialData from the dashboard store', () => {
    const { result } = renderHook(() => useArkadeBalanceQuery(), {
      wrapper: createWrapper(),
    })

    expect(result.current.data).toBeUndefined()
  })
})
