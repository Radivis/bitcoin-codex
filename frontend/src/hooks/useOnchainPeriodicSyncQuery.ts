import { useQuery } from '@tanstack/react-query'
import { useActiveRailScopeKey, useRailQueryGate } from '@/hooks/useRailQueryGate'
import { requireOnchainWasmHoldsOperationScope } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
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
      if (onchainScope == null) {
        return 'completed'
      }
      requireOnchainWasmHoldsOperationScope(onchainScope)
      await runIncrementalDashboardWalletSync({
        networkMode: onchainScope.networkMode,
        activeWalletId: onchainScope.walletId,
        addressType: onchainScope.addressType,
        accountId: onchainScope.accountId,
      })
      requireOnchainWasmHoldsOperationScope(onchainScope)
      return 'completed'
    },
    enabled,
    refetchInterval,
    refetchOnWindowFocus: false,
    retry: 1,
  })
}
