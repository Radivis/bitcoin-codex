import { ensureSchemaAndDataMigrated } from '@/db/database'
import { getArkadeSaveLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import { getArkadeSyncLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { appQueryClient } from '@/lib/shared/app-query-client'
import { loadActiveArkadeAccountForNetwork } from '@/lib/arkade/arkade-accounts'
import { isArkadeSupportedNetworkMode } from '@/lib/arkade/arkade-endpoints'
import { getActiveArkadeDashboardScope } from '@/lib/wallet/session/active-dashboard-scopes'
import { arkadeRailScopeKey, type ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import {
  railQueryKey,
  railQueryKeyHasResource,
  type RailQueryKey,
} from '@/lib/wallet/session/rail-query-keys'
import {
  selectCommittedAccountId,
  selectCommittedAddressType,
  useWalletStore,
} from '@/stores/walletStore'
import { readArkadeDashboardValuesForScope } from '@/lib/wallet/session/active-dashboard-values'

export const ARKADE_DASHBOARD_QUERY_KEY = ['wallet', 'arkade'] as const

export function arkadeOperatorSyncMetadataQueryKey(
  scopeKey: string | null,
): RailQueryKey<'arkade', readonly ['operator']> {
  return railQueryKey('arkade', scopeKey, 'operator')
}

export interface ArkadeOperatorSyncMetadataResult {
  isStaleArkade: boolean
  lastSuccessfulOperatorSyncAt?: string
}

export async function resolveArkadeOperatorSyncMetadata(
  operationScope: ArkadeRailScope | null = getActiveArkadeDashboardScope(),
): Promise<ArkadeOperatorSyncMetadataResult> {
  const syncPhase = getArkadeSyncLifecycleSnapshot().syncPhase
  const savePhase = getArkadeSaveLifecycleSnapshot().savePhase
  const operatorWorkInProgress = syncPhase === 'syncing' || savePhase === 'saving'

  if (
    operationScope == null ||
    !isArkadeSupportedNetworkMode(operationScope.networkMode)
  ) {
    return { isStaleArkade: false }
  }

  await ensureSchemaAndDataMigrated()
  const account = await loadActiveArkadeAccountForNetwork({
    walletId: operationScope.walletId,
    networkMode: operationScope.networkMode,
  })
  const lastSuccessfulOperatorSyncAt = account?.lastSuccessfulOperatorSyncAt

  const isStaleArkade =
    !operatorWorkInProgress &&
    readArkadeDashboardValuesForScope(operationScope).lastOperatorSyncTime == null &&
    lastSuccessfulOperatorSyncAt != null

  return {
    isStaleArkade,
    ...(lastSuccessfulOperatorSyncAt != null
      ? { lastSuccessfulOperatorSyncAt }
      : {}),
  }
}

export function invalidateArkadeDashboardQueries(): void {
  void appQueryClient.invalidateQueries({
    predicate: (query) =>
      railQueryKeyHasResource(query.queryKey, 'arkade', 'operator'),
  })
}

export function removeArkadeDashboardSyncQueries(): void {
  appQueryClient.removeQueries({ queryKey: ARKADE_DASHBOARD_QUERY_KEY })
}

/** @internal Used by stale metadata hook — validates committed descriptor context exists. */
export function hasActiveDescriptorWalletContext(): boolean {
  const walletState = useWalletStore.getState()
  if (walletState.networkMode === 'lab' || walletState.activeWalletId == null) {
    return false
  }
  void selectCommittedAddressType(walletState)
  void selectCommittedAccountId(walletState)
  return true
}

export function activeArkadeDashboardScopeKey(): string | null {
  const scope = getActiveArkadeDashboardScope()
  return scope == null ? null : arkadeRailScopeKey(scope)
}
