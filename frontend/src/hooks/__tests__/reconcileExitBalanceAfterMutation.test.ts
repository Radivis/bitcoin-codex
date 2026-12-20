import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { arkadeBalanceQueryKey } from '@/lib/arkade/arkade-query-keys'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useWalletStore } from '@/stores/walletStore'

const getBalance = vi.hoisted(() => vi.fn())
const hasOpenSession = vi.hoisted(() => vi.fn())

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({
    getBalance,
    hasOpenSession,
  }),
}))

import { reconcileExitBalanceAfterMutation } from '@/hooks/useArkadeQueries'

describe('reconcileExitBalanceAfterMutation', () => {
  const operationScope = {
    walletId: 1,
    networkMode: 'mutinynet' as const,
    arkadeAccountId: 'conn-1',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: { walletId: 2, networkMode: 'mutinynet', arkadeAccountId: 'conn-2' },
      bark: null,
    })
    getBalance.mockResolvedValue({
      confirmedSats: 50_000,
      totalSats: 50_000,
    })
    hasOpenSession.mockResolvedValue(false)
  })

  it('Exit reconcile skips dashboard write when open session does not match', async () => {
    const queryClient = new QueryClient()
    const context = {
      balanceKey: arkadeBalanceQueryKey(operationScope),
      previousBalance: {
        confirmedSats: 200_000,
        totalSats: 200_000,
      },
      deductedSats: 10_000,
      exitField: 'unilateralExitInProgressSats' as const,
      operationScope,
    }

    await reconcileExitBalanceAfterMutation(queryClient, context)

    expect(
      useWalletStore.getState().arkadeDashboardByScope[arkadeRailScopeKey(operationScope)],
    ).toBeUndefined()
  })
})
