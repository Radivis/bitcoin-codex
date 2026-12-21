import { useQuery } from '@tanstack/react-query'
import { useActiveRailScopeKey, useRailQueryGate } from '@/hooks/useRailQueryGate'
import { getActiveOnchainDashboardScope } from '@/lib/wallet/session/active-dashboard-scopes'
import { railQueryKey } from '@/lib/wallet/session/rail-query-keys'
import { runIncrementalDashboardWalletSync } from '@/lib/wallet/wallet-utils'
import { usePeriodicSyncRefetchInterval } from '@/lib/wallet/periodic-sync/usePeriodicSyncRefetchInterval'
import { useDashboardStore } from '@/stores/dashboardStore'

/** Sentinel — React Query requires query data to be non-undefined. */
type OnchainPeriodicSyncQueryData = 'completed'

export function onchainPeriodicSyncQueryKey(scopeKey: string | null) {
  return railQueryKey('onchain', scopeKey, 'periodic-sync')
}

/**
 * Background Esplora incremental sync when periodic sync is enabled for the on-chain rail.
 */
export function useOnchainPeriodicSyncQuery(): void {
  const onchainScope = useDashboardStore((state) => state.activeDashboardScopes.onchain)
  const scopeKey = useActiveRailScopeKey('onchain')
  const gate = useRailQueryGate('onchain')
  const refetchInterval = usePeriodicSyncRefetchInterval('onchain')

  const enabled =
    gate.enabled &&
    onchainScope != null &&
    onchainScope.networkMode !== 'lab' &&
    refetchInterval !== false

  useQuery({
    queryKey: onchainPeriodicSyncQueryKey(scopeKey),
    queryFn: async (): Promise<OnchainPeriodicSyncQueryData> => {
      const operationScope = getActiveOnchainDashboardScope()
      if (operationScope == null) {
        return 'completed'
      }
      await runIncrementalDashboardWalletSync({
        networkMode: operationScope.networkMode,
        activeWalletId: operationScope.walletId,
      })
      return 'completed'
    },
    enabled,
    refetchInterval,
    refetchOnWindowFocus: false,
    retry: 1,
  })
}
