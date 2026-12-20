import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'

const sendPayment = vi.hoisted(() => vi.fn())
const hasOpenSession = vi.hoisted(() => vi.fn())
const awaitArkadeLoadQuiescence = vi.hoisted(() => vi.fn())

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({
    sendPayment,
    hasOpenSession,
    delegateSpendableVtxos: vi.fn(),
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
  awaitArkadeLoadQuiescence: (...args: unknown[]) => awaitArkadeLoadQuiescence(...args),
  getArkadeLoadLifecycleSnapshot: () => loadedArkadeSnapshot,
}))

vi.mock('@/lib/arkade/arkade-utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/arkade/arkade-utils')>()),
  isArkadeDelegatorConfigured: () => false,
}))

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}))

import { useArkadeSendMutation } from '@/hooks/useArkadeQueries'

function renderSendMutation() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return renderHook(() => useArkadeSendMutation(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  })
}

describe('useArkadeSendMutation', () => {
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
      walletStatus: 'unlocked',
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: { walletId: 1, networkMode: 'mutinynet', arkadeAccountId: 'conn-1' },
      bark: null,
    })
    loadedArkadeSnapshot.railScope = {
      walletId: 1,
      networkMode: 'mutinynet',
      arkadeAccountId: 'conn-1',
    }
    hasOpenSession.mockImplementation(
      async (scope: { walletId: number }) => scope.walletId === 1,
    )
    sendPayment.mockResolvedValue('ark-txid')
    awaitArkadeLoadQuiescence.mockResolvedValue(undefined)
  })

  it('Arkade send skips payment when open session does not match', async () => {
    let resolveQuiescence: (() => void) | undefined
    awaitArkadeLoadQuiescence.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveQuiescence = resolve
        }),
    )

    const { result } = renderSendMutation()
    result.current.mutate({ address: 'tark1recipient', amountSats: 1000 })

    await waitFor(() => expect(awaitArkadeLoadQuiescence).toHaveBeenCalled())

    useWalletStore.setState({
      activeWalletId: 2,
      activeArkadeAccountId: 'conn-2',
    })
    loadedArkadeSnapshot.railScope = {
      walletId: 2,
      networkMode: 'mutinynet',
      arkadeAccountId: 'conn-2',
    }
    hasOpenSession.mockImplementation(
      async (scope: { walletId: number }) => scope.walletId === 2,
    )
    resolveQuiescence?.()

    await waitFor(() => expect(result.current.isSuccess || result.current.isError).toBe(true))
    expect(sendPayment).not.toHaveBeenCalled()
  })
})
