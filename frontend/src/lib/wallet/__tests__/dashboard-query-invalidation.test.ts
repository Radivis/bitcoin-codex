import { afterEach, describe, expect, it } from 'vitest'
import { appQueryClient } from '@/lib/shared/app-query-client'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { lightningRailScopeKey } from '@/lib/wallet/lifecycle/lightning-rail-types'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import { railQueryKey } from '@/lib/wallet/session/rail-query-keys'
import { invalidateOnchainDashboardQueries } from '@/lib/wallet/onchain-dashboard-sync'
import {
  invalidateArkadeDashboardQueries,
} from '@/lib/arkade/arkade-dashboard-sync'
import {
  invalidateLightningDashboardQueries,
  invalidateLightningSyncMetadataQueries,
} from '@/lib/lightning/lightning-dashboard-sync'
import { arkadeBalanceQueryKey } from '@/lib/arkade/arkade-query-keys'
import { onchainPeriodicSyncQueryKey } from '@/hooks/useOnchainPeriodicSyncQuery'

const onchainScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}
const lightningScope = { walletId: 1, networkMode: 'signet' as const }
const arkadeScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  arkadeAccountId: 'acct-1',
}

function queryIsInvalidated(queryKey: readonly unknown[]): boolean {
  return appQueryClient.getQueryState(queryKey)?.isInvalidated === true
}

describe('dashboard query invalidation prefixes', () => {
  afterEach(() => {
    appQueryClient.clear()
  })

  it('lightning metadata invalidation leaves history and balances alone', () => {
    const scopeKey = lightningRailScopeKey(lightningScope)
    const historyKey = railQueryKey('lightning', scopeKey, 'history', 'conn-1')
    const balancesKey = railQueryKey('lightning', scopeKey, 'balances', 'conn-1')
    const metadataKey = railQueryKey('lightning', scopeKey, 'sync-metadata', 'conn-1')
    appQueryClient.setQueryData(historyKey, { payments: [] })
    appQueryClient.setQueryData(balancesKey, { totalSats: 1 })
    appQueryClient.setQueryData(metadataKey, { lastSyncedAt: null })

    invalidateLightningSyncMetadataQueries()

    expect(queryIsInvalidated(metadataKey)).toBe(true)
    expect(queryIsInvalidated(historyKey)).toBe(false)
    expect(queryIsInvalidated(balancesKey)).toBe(false)
  })

  it('lightning dashboard invalidation still refreshes history', () => {
    const scopeKey = lightningRailScopeKey(lightningScope)
    const historyKey = railQueryKey('lightning', scopeKey, 'history', 'conn-1')
    appQueryClient.setQueryData(historyKey, { payments: [] })

    invalidateLightningDashboardQueries()

    expect(queryIsInvalidated(historyKey)).toBe(true)
  })

  it('on-chain dashboard invalidation leaves periodic sync alone', () => {
    const scopeKey = onchainRailDescriptorScopeKey(onchainScope)
    const metadataKey = railQueryKey('onchain', scopeKey, 'esplora')
    const periodicSyncKey = onchainPeriodicSyncQueryKey(scopeKey)
    appQueryClient.setQueryData(metadataKey, { isStaleOnchain: false })
    appQueryClient.setQueryData(periodicSyncKey, 'completed')

    invalidateOnchainDashboardQueries()

    expect(queryIsInvalidated(metadataKey)).toBe(true)
    expect(queryIsInvalidated(periodicSyncKey)).toBe(false)
  })

  it('arkade dashboard invalidation leaves balance queries alone', () => {
    const scopeKey = arkadeRailScopeKey(arkadeScope)
    const metadataKey = railQueryKey('arkade', scopeKey, 'operator')
    const balanceKey = arkadeBalanceQueryKey(arkadeScope)
    appQueryClient.setQueryData(metadataKey, { isStaleArkade: false })
    appQueryClient.setQueryData(balanceKey, { offchainSpendableSats: 1 })

    invalidateArkadeDashboardQueries()

    expect(queryIsInvalidated(metadataKey)).toBe(true)
    expect(queryIsInvalidated(balanceKey)).toBe(false)
  })
})
