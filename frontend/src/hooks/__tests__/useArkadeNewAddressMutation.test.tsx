import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'

const getNewAddress = vi.hoisted(() => vi.fn())
const getAddress = vi.hoisted(() => vi.fn())
const hasOpenSession = vi.hoisted(() => vi.fn())
const writeArkadeDashboard = vi.hoisted(() => vi.fn())

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({
    getNewAddress,
    getAddress,
    hasOpenSession,
  }),
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: async () => true,
}))

const loadedArkadeSnapshot = vi.hoisted(() => ({
  loadPhase: 'loaded' as const,
  networkMode: 'mutinynet' as const,
  railScope: { walletId: 1, networkMode: 'mutinynet' as const, arkadeAccountId: 'conn-1' },
  errorMessage: null,
}))

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator')
  >()),
  awaitArkadeLoadQuiescence: async () => {},
  getArkadeLoadLifecycleSnapshot: () => loadedArkadeSnapshot,
}))

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: async () => {},
}))

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}))

import { useArkadeNewAddressMutation } from '@/hooks/useArkadeQueries'

function renderNewAddressMutation() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return renderHook(() => useArkadeNewAddressMutation(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

describe('useArkadeNewAddressMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWalletStore.setState({
      networkMode: 'mutinynet',
      loadedDescriptorWallet: {
        networkMode: 'mutinynet',
        addressType: useWalletStore.getState().addressType,
        accountId: 0,
      },
      activeWalletId: 1,
      activeArkadeAccountId: 'conn-1',
      writeArkadeDashboard,
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: { walletId: 1, networkMode: 'mutinynet', arkadeAccountId: 'conn-1' },
      bark: null,
    })
    hasOpenSession.mockImplementation(
      async (scope: { walletId: number }) => scope.walletId === 1,
    )
    getAddress.mockResolvedValue('tark1newwallet')
  })

  it('Arkade new address skips dashboard write when open session does not match', async () => {
    let resolveNewAddress: ((address: string) => void) | undefined
    getNewAddress.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveNewAddress = resolve
        }),
    )

    const { result } = renderNewAddressMutation()
    result.current.mutate()

    await waitFor(() => expect(getNewAddress).toHaveBeenCalled())

    useWalletStore.setState({
      activeWalletId: 2,
      activeArkadeAccountId: 'conn-2',
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: { walletId: 2, networkMode: 'mutinynet', arkadeAccountId: 'conn-2' },
      bark: null,
    })
    hasOpenSession.mockImplementation(
      async (scope: { walletId: number }) => scope.walletId === 2,
    )
    resolveNewAddress?.('tark1oldwallet')

    await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true))
    expect(writeArkadeDashboard).not.toHaveBeenCalled()
  })
})
