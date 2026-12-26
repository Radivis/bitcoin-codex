import { ensureSchemaAndDataMigrated } from '@/db/database'
import { getOnchainSyncLifecycleSnapshot } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import { appQueryClient } from '@/lib/shared/app-query-client'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import { loadLastSuccessfulEsploraSyncAtForDescriptorWallet } from '@/lib/wallet/onchain-esplora-sync-metadata'
import { getActiveOnchainDashboardScope } from '@/lib/wallet/session/active-dashboard-scopes'
import { readOnchainDashboardValuesForScope } from '@/lib/wallet/session/active-dashboard-values'
import {
  railQueryKey,
  railQueryKeyHasResource,
  type RailQueryKey,
} from '@/lib/wallet/session/rail-query-keys'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'

/** React Query key prefix for on-chain dashboard queries. */
export const ONCHAIN_DASHBOARD_QUERY_KEY = ['wallet', 'onchain'] as const

export function onchainEsploraSyncMetadataQueryKey(
  scopeKey: string | null,
): RailQueryKey<'onchain', readonly ['esplora']> {
  return railQueryKey('onchain', scopeKey, 'esplora')
}

export interface OnchainEsploraSyncMetadataResult {
  isStaleOnchain: boolean
  lastSuccessfulEsploraSyncAt?: string
}

export async function resolveOnchainEsploraSyncMetadata(
  operationScope: OnchainRailDescriptorScope | null = getActiveOnchainDashboardScope(),
): Promise<OnchainEsploraSyncMetadataResult> {
  if (operationScope == null || operationScope.networkMode === 'lab') {
    return { isStaleOnchain: false }
  }
  if (getOnchainSyncLifecycleSnapshot().syncPhase === 'syncing') {
    return { isStaleOnchain: false }
  }

  await ensureSchemaAndDataMigrated()
  const lastSuccessfulEsploraSyncAt =
    await loadLastSuccessfulEsploraSyncAtForDescriptorWallet({
      walletId: operationScope.walletId,
      network: toBitcoinNetwork(operationScope.networkMode),
      addressType: operationScope.addressType,
      accountId: operationScope.accountId,
    })

  const isStaleOnchain =
    readOnchainDashboardValuesForScope(operationScope).lastSyncTime == null &&
    lastSuccessfulEsploraSyncAt != null

  return {
    isStaleOnchain,
    ...(lastSuccessfulEsploraSyncAt != null
      ? { lastSuccessfulEsploraSyncAt }
      : {}),
  }
}

export function invalidateOnchainDashboardQueries(): void {
  void appQueryClient.invalidateQueries({
    predicate: (query) =>
      railQueryKeyHasResource(query.queryKey, 'onchain', 'esplora'),
  })
}

