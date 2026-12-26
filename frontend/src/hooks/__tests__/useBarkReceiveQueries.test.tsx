import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  useBarkReceiveAddressQuery,
  useBarkReceivePaymentCountQuery,
  useBarkRevealReceiveAddressMutation,
} from '@/hooks/useBarkReceiveQueries'
import { createTestQueryClient } from '@/test-utils/test-providers'
import { useFeatureStore } from '@/stores/featureStore'
import { useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import {
  getBarkLoadLifecycleSnapshot,
  replaceBarkLoadLifecycleSnapshotForTests,
  resetBarkLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'

const workerMocks = vi.hoisted(() => ({
  peekReceiveAddress: vi.fn(),
  receivePaymentCount: vi.fn(),
  revealNextReceiveAddress: vi.fn(),
}))

vi.mock('@/workers/bark-factory', () => ({
  getBarkWorker: () => workerMocks,
}))

function createWrapper() {
  const queryClient = createTestQueryClient()
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('useBarkReceiveAddressQuery', () => {
  beforeEach(() => {
    resetBarkLoadLifecycleStateForTests()
    resetLockLifecycleStateForTests()
    useFeatureStore.setState({ isBarkEnabled: true })
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'unlocked',
      networkMode: 'signet',
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: useWalletStore.getState().addressType,
        accountId: 0,
      },
    })
    syncLockLifecycleFromWalletStore()
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: { walletId: 1, networkMode: 'signet' },
    })
    workerMocks.peekReceiveAddress.mockReset()
    workerMocks.receivePaymentCount.mockReset()
    workerMocks.revealNextReceiveAddress.mockReset()
    workerMocks.peekReceiveAddress.mockResolvedValue('tark1qqpeek')
    workerMocks.receivePaymentCount.mockResolvedValue(2)
    workerMocks.revealNextReceiveAddress.mockResolvedValue({
      address: 'tark1qqnext',
      index: 1,
    })
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 1, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 2,
    })
  })

  it('peeks the stored index and does not reveal on render or rerender', async () => {
    const { result, rerender } = renderHook(() => useBarkReceiveAddressQuery(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(result.current.data).toBe('tark1qqpeek')
    })
    rerender()

    expect(workerMocks.peekReceiveAddress).toHaveBeenCalledWith(2)
    expect(workerMocks.revealNextReceiveAddress).not.toHaveBeenCalled()
  })

  it('does not peek or reveal when the receive index is missing', () => {
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 1, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: null,
    })
    renderHook(() => useBarkReceiveAddressQuery(), { wrapper: createWrapper() })
    expect(workerMocks.peekReceiveAddress).not.toHaveBeenCalled()
    expect(workerMocks.revealNextReceiveAddress).not.toHaveBeenCalled()
  })
})

describe('useBarkReceivePaymentCountQuery', () => {
  beforeEach(() => {
    resetBarkLoadLifecycleStateForTests()
    resetLockLifecycleStateForTests()
    useFeatureStore.setState({ isBarkEnabled: true })
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'unlocked',
      networkMode: 'signet',
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: useWalletStore.getState().addressType,
        accountId: 0,
      },
    })
    syncLockLifecycleFromWalletStore()
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: { walletId: 1, networkMode: 'signet' },
    })
    workerMocks.peekReceiveAddress.mockReset()
    workerMocks.receivePaymentCount.mockReset()
    workerMocks.peekReceiveAddress.mockResolvedValue('tark1qqpeek')
    workerMocks.receivePaymentCount.mockResolvedValue(2)
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 1, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 2,
    })
  })

  it('counts the address once that address is on screen', async () => {
    const { result } = renderHook(() => useBarkReceivePaymentCountQuery(), {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(result.current.data).toBe(2)
    })
    expect(workerMocks.peekReceiveAddress).toHaveBeenCalledWith(2)
    expect(workerMocks.receivePaymentCount).toHaveBeenCalledWith(2)
  })

  it('does not count when the receive index is missing', () => {
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 1, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: null,
    })
    renderHook(() => useBarkReceivePaymentCountQuery(), { wrapper: createWrapper() })
    expect(workerMocks.receivePaymentCount).not.toHaveBeenCalled()
  })
})

describe('useBarkRevealReceiveAddressMutation', () => {
  beforeEach(() => {
    resetBarkLoadLifecycleStateForTests()
    resetLockLifecycleStateForTests()
    useFeatureStore.setState({ isBarkEnabled: true })
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'unlocked',
      networkMode: 'signet',
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: useWalletStore.getState().addressType,
        accountId: 0,
      },
    })
    syncLockLifecycleFromWalletStore()
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: { walletId: 1, networkMode: 'signet' },
    })
    workerMocks.revealNextReceiveAddress.mockReset()
    workerMocks.revealNextReceiveAddress.mockResolvedValue({
      address: 'tark1qqnext',
      index: 1,
    })
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 1, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 0,
    })
  })

  it('calls reveal once and keeps the new index', async () => {
    const { result } = renderHook(() => useBarkRevealReceiveAddressMutation(), {
      wrapper: createWrapper(),
    })
    result.current.mutate()

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true)
    })
    expect(workerMocks.revealNextReceiveAddress).toHaveBeenCalledTimes(1)
    expect(getBarkLoadLifecycleSnapshot().receiveKeyIndex).toBe(1)
  })

  it('bark reveal after scope switch does not write the new session', async () => {
    let resolveReveal:
      | ((revealed: { address: string; index: number }) => void)
      | undefined
    workerMocks.revealNextReceiveAddress.mockImplementation(
      () =>
        new Promise<{ address: string; index: number }>((resolve) => {
          resolveReveal = resolve
        }),
    )

    const { result } = renderHook(() => useBarkRevealReceiveAddressMutation(), {
      wrapper: createWrapper(),
    })
    result.current.mutate()
    await waitFor(() => expect(workerMocks.revealNextReceiveAddress).toHaveBeenCalled())

    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 2, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 4,
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: { walletId: 2, networkMode: 'signet' },
    })
    resolveReveal?.({ address: 'tark1qqnext', index: 1 })

    await waitFor(() => {
      expect(result.current.isError).toBe(true)
    })
    expect(getBarkLoadLifecycleSnapshot().receiveKeyIndex).toBe(4)
    expect(getBarkLoadLifecycleSnapshot().railScope).toEqual({
      walletId: 2,
      networkMode: 'signet',
    })
  })
})
