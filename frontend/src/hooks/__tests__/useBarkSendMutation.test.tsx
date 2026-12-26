import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useBarkSendMutation } from '@/hooks/useBarkSendMutation'
import { createTestQueryClient } from '@/test-utils/test-providers'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useWalletStore } from '@/stores/walletStore'
import {
  replaceBarkLoadLifecycleSnapshotForTests,
  resetBarkLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

const sendArkoorPayment = vi.hoisted(() => vi.fn())

vi.mock('@/workers/bark-factory', () => ({
  getBarkWorker: () => ({
    sendArkoorPayment: (...args: unknown[]) => sendArkoorPayment(...args),
  }),
}))

vi.mock('@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator', () => ({
  commitBarkArkoorSend: (run: () => Promise<unknown>) => run(),
}))

function createWrapper() {
  const queryClient = createTestQueryClient()
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('useBarkSendMutation', () => {
  beforeEach(() => {
    resetBarkLoadLifecycleStateForTests()
    resetLockLifecycleStateForTests()
    useFeatureStore.setState({ isBarkEnabled: true })
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'unlocked',
      networkMode: 'signet',
    })
    syncLockLifecycleFromWalletStore()
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: { walletId: 1, networkMode: 'signet' },
    })
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 1, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 0,
    })
    sendArkoorPayment.mockReset()
  })

  it('bark send after scope switch does not hit the new session', async () => {
    let resolveSend: ((value: { txid: string }) => void) | undefined
    sendArkoorPayment.mockImplementation(
      () =>
        new Promise<{ txid: string }>((resolve) => {
          resolveSend = resolve
        }),
    )

    const { result } = renderHook(() => useBarkSendMutation(), {
      wrapper: createWrapper(),
    })
    result.current.mutate({
      address: 'tark1qqdest',
      amountSats: 1000,
    })
    await waitFor(() => expect(sendArkoorPayment).toHaveBeenCalled())

    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 2, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 0,
    })
    resolveSend?.({ txid: 'aa' })

    await waitFor(() => {
      expect(result.current.isError).toBe(true)
    })
  })
})
