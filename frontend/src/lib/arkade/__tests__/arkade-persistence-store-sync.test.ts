import { beforeEach, describe, expect, it, vi } from 'vitest'

const getLiveDashboardMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    balance: { confirmedSats: 47_000, totalSats: 47_000 },
    payments: [
      {
        direction: 'incoming',
        amountSats: 5_000,
        timestamp: 1_700_000_100,
        txid: 'feedfacefeedfacefeedfacefeedfacefeedfacefeedfacefeedfacefeedface',
        memo: null,
      },
    ],
  }),
)
const getAddressMock = vi.hoisted(() => vi.fn().mockResolvedValue('tark1qreceive'))

const setQueryDataMock = vi.hoisted(() => vi.fn())
const invalidateQueriesMock = vi.hoisted(() => vi.fn())

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorker: () => ({
    getLiveDashboard: getLiveDashboardMock,
    getAddress: getAddressMock,
  }),
}))

vi.mock('@/lib/shared/app-query-client', () => ({
  appQueryClient: {
    setQueryData: (...args: unknown[]) => setQueryDataMock(...args),
    invalidateQueries: (...args: unknown[]) => invalidateQueriesMock(...args),
  },
}))

import { refreshArkadeStoreFromLoadedWasm } from '@/lib/arkade/arkade-persistence-store-sync'
import {
  arkadeAddressQueryKey,
  arkadeBalanceQueryKey,
  arkadeHistoryQueryKey,
  arkadeReceiveGapQueryKey,
} from '@/lib/arkade/arkade-query-keys'
import { useWalletStore } from '@/stores/walletStore'

describe('refreshArkadeStoreFromLoadedWasm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWalletStore.getState().resetWallet()
    useWalletStore.setState({
      activeWalletId: 1,
      networkMode: 'mutinynet',
      activeArkadeAccountId: 'conn-1',
    })
  })

  it('updates wallet store and React Query caches for balance, history, and address', async () => {
    const operationScope = {
      walletId: 1,
      networkMode: 'mutinynet' as const,
      arkadeAccountId: 'conn-1',
    }
    await refreshArkadeStoreFromLoadedWasm(operationScope)

    const { arkadeRailScopeKey } = await import('@/lib/wallet/lifecycle/arkade-rail-types')
    const dashboard = useWalletStore.getState().arkadeDashboardByScope[arkadeRailScopeKey(operationScope)]
    expect(dashboard?.balance).toEqual({ confirmedSats: 47_000, totalSats: 47_000 })
    expect(dashboard?.payments).toHaveLength(1)
    expect(dashboard?.receiveAddress).toBe('tark1qreceive')

    expect(setQueryDataMock).toHaveBeenCalledWith(
      arkadeBalanceQueryKey({
        walletId: 1,
        networkMode: 'mutinynet',
        arkadeAccountId: 'conn-1',
      }),
      { confirmedSats: 47_000, totalSats: 47_000 },
    )
    expect(setQueryDataMock).toHaveBeenCalledWith(
      arkadeHistoryQueryKey({
        walletId: 1,
        networkMode: 'mutinynet',
        arkadeAccountId: 'conn-1',
      }),
      dashboard?.payments,
    )
    expect(setQueryDataMock).toHaveBeenCalledWith(
      arkadeAddressQueryKey({
        walletId: 1,
        networkMode: 'mutinynet',
        arkadeAccountId: 'conn-1',
      }),
      'tark1qreceive',
    )
    expect(invalidateQueriesMock).toHaveBeenCalledWith({
      queryKey: arkadeReceiveGapQueryKey({
        walletId: 1,
        networkMode: 'mutinynet',
        arkadeAccountId: 'conn-1',
      }),
    })
  })

  it('late arkade write lands in the operation scope', async () => {
    const { useDashboardStore } = await import('@/stores/dashboardStore')
    const { readActiveArkadeDashboardValues } = await import(
      '@/lib/wallet/session/active-dashboard-values'
    )
    const { arkadeRailScopeKey } = await import('@/lib/wallet/lifecycle/arkade-rail-types')
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: { walletId: 2, networkMode: 'mutinynet', arkadeAccountId: 'conn-2' },
      bark: null,
    })

    await refreshArkadeStoreFromLoadedWasm({
      walletId: 1,
      networkMode: 'mutinynet',
      arkadeAccountId: 'conn-1',
    })

    const operationKey = arkadeRailScopeKey({
      walletId: 1,
      networkMode: 'mutinynet',
      arkadeAccountId: 'conn-1',
    })
    expect(useWalletStore.getState().arkadeDashboardByScope[operationKey]?.balance).toEqual({
      confirmedSats: 47_000,
      totalSats: 47_000,
    })
    expect(readActiveArkadeDashboardValues().balance).toBeNull()
  })
})
