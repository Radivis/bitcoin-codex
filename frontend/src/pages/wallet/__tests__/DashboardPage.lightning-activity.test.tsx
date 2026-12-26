import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test-utils/test-providers'
import { DashboardPage } from '@/pages/wallet/DashboardPage'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useLightningStore } from '@/stores/lightningStore'
import {
  markOnchainRailLoadedAfterExternalHydration,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

const lightningHistoryPayments = vi.hoisted(() => [
  {
    connectionId: 'conn-1',
    walletLabel: 'Scope wallet',
    paymentHash: 'hash-from-scope',
    amountSats: 1200,
    feesPaidSats: 0,
    direction: 'incoming' as const,
    memo: '',
    timestamp: 1,
    isPending: false,
  },
])

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
  }
})

vi.mock('@/hooks/useLightningMutations', () => ({
  useLightningHistoryQuery: () => ({
    data: { payments: lightningHistoryPayments, stalePaymentsAsOf: undefined },
    isPending: false,
    isLoading: false,
  }),
  useLightningBalancesForDashboardQuery: () => ({
    data: undefined,
    isPending: false,
    isSuccess: false,
    isLoading: false,
  }),
  useNavigatorOnline: () => true,
}))

vi.mock('@/hooks/useArkadeQueries', () => ({
  useArkadeBalanceQuery: () => ({ isLoading: false, data: undefined }),
  useArkadeHistoryQuery: () => ({ isLoading: false, data: [] }),
  useArkadeRecoverableVtxoFeeQuery: () => ({ isLoading: false, data: null }),
  useArkadeRecoverRecoverableVtxosMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeSignerMigrationMutation: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useArkadeSignerMigrationPartialResultQuery: () => ({ data: null }),
  useArkadeAutonomousModeActive: () => false,
  useArkadeRenewMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeVtxoExpiryQuery: () => ({
    isLoading: false,
    data: { earliestExpiresAt: null, expiringSoonCount: 0 },
  }),
  useHasPendingBatchIntent: () => false,
  useHasPendingBatchIntentKind: () => false,
  usePendingBatchIntent: () => null,
  usePendingBatchIntents: () => [],
  useArkadeBoardingStatusQuery: () => ({ data: undefined }),
  useArkadeCancelPendingBatchIntentMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useArkadeRetryPendingBatchIntentMutation: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/useBarkHistoryQuery', () => ({
  useBarkHistoryQuery: () => ({ data: [], isLoading: false }),
}))

vi.mock('@/hooks/useOnchainLocalTipHeightQuery', () => ({
  useOnchainLocalTipHeightQuery: () => ({ data: null }),
}))

vi.mock('@/hooks/useLabChainStateQuery', () => ({
  useLabChainStateQuery: () => ({ data: null, isPending: false }),
}))

vi.mock('@/hooks/useDashboardActivityPageSize', () => ({
  useDashboardActivityPageSize: () => 10,
}))

vi.mock('@/components/WalletUnlock', () => ({
  WalletUnlock: () => <div data-testid="wallet-unlock">Unlock</div>,
}))

const firstOnchainScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('DashboardPage lightning activity', () => {
  beforeEach(() => {
    resetLockLifecycleStateForTests()
    resetOnchainLoadLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().clearActiveDashboardScopes()
    useFeatureStore.setState({
      isLightningEnabled: true,
      isArkadeEnabled: false,
      isBarkEnabled: false,
      isMainnetAccessEnabled: false,
    })
    useWalletStore.setState({
      activeWalletId: 2,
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
    markOnchainRailLoadedAfterExternalHydration(firstOnchainScope)
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: firstOnchainScope,
      lightning: { walletId: 1, networkMode: 'signet' },
      arkade: null,
      bark: null,
    })
    useLightningStore.setState({
      connectedWallets: [
        {
          id: 'conn-1',
          walletId: 1,
          networkMode: 'signet',
          label: 'Scope wallet',
          config: { type: 'nwc' },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    })
  })

  it('dashboard lightning activity follows the lightning scope', () => {
    renderWithProviders(<DashboardPage />)

    expect(screen.getByTestId('ln-payment-conn-1-hash-from-scope')).toBeInTheDocument()
  })
})
