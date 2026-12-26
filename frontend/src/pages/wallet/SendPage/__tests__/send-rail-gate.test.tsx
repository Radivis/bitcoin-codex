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
import { useSendFlowArkade } from '@/pages/wallet/SendPage/arkade'
import { useSendFlowBark } from '@/pages/wallet/SendPage/bark'

vi.mock('@/hooks/useArkadeQueries', () => ({
  useArkadeBalanceQuery: () => ({
    data: { confirmedSats: 10_000 },
    isSuccess: true,
    isLoading: false,
    isFetching: false,
  }),
  useArkadeSendMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}))

vi.mock('@/hooks/useBarkSendMutation', () => ({
  useBarkSendMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}))

vi.mock('@/hooks/useBarkSyncLifecycleSnapshot', () => ({
  useBarkSyncLifecycleSnapshot: () => ({
    syncPhase: 'not-syncing',
    spendableSats: 10_000,
    exitingSats: 0,
  }),
}))

const arkadeRecipient = 'tark1qvalidaddress'
const barkRecipient =
  'tark1pem36wcfzqqpfx70khldrqd863rjxgq9d26efp0j43rwfpskdvgmkp60d87h443fzqypec02q3nccdj3gajzj92rekcm8qaqvhmnn9m5rr2rgjp82xldkp6q8gx5p7'

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

function unlockSignetWallet() {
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
}

describe('send rail gate', () => {
  beforeEach(() => {
    resetLockLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().clearActiveDashboardScopes()
    useFeatureStore.setState({
      isLightningEnabled: true,
      isArkadeEnabled: true,
      isBarkEnabled: true,
      isMainnetAccessEnabled: false,
    })
    unlockSignetWallet()
  })

  it('arkade send is unavailable when the wallet session is locked', () => {
    useWalletStore.setState({ walletStatus: 'locked' })
    syncLockLifecycleFromWalletStore()

    const { result } = renderHook(
      () =>
        useSendFlowArkade({
          networkMode: 'signet',
          normalizedRecipient: arkadeRecipient,
          amountSats: 1000,
          lightningAvailable: false,
        }),
      { wrapper: createWrapper() },
    )

    expect(result.current.arkadeAvailable).toBe(false)
    expect(result.current.isArkadeSendMode).toBe(false)
  })

  it('bark send is unavailable when the wallet session is locked', () => {
    useWalletStore.setState({ walletStatus: 'locked' })
    syncLockLifecycleFromWalletStore()

    const { result } = renderHook(
      () =>
        useSendFlowBark({
          networkMode: 'signet',
          normalizedRecipient: barkRecipient,
          amountSats: 1000,
          lightningAvailable: false,
          recipientFormatValidWithoutBark: false,
        }),
      { wrapper: createWrapper() },
    )

    expect(result.current.barkAvailable).toBe(false)
    expect(result.current.isBarkSendMode).toBe(false)
  })
})
