import { useQuery } from '@tanstack/react-query'
import { useRailQueryGate } from '@/hooks/useRailQueryGate'
import { barkScopeQueryKey } from '@/lib/bark/bark-wallet-queries'
import { e2eBarkSyncSettlesExits } from '@/lib/bark/e2e/bark-regtest-env'
import { orchestrateBarkSync } from '@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator'
import { usePeriodicSyncRefetchInterval } from '@/lib/wallet/periodic-sync/usePeriodicSyncRefetchInterval'
import { getActiveBarkDashboardScope } from '@/lib/wallet/session/active-dashboard-scopes'
import { useDashboardStore } from '@/stores/dashboardStore'

type BarkPeriodicSyncQueryData = 'completed'

export function useBarkPeriodicSyncQuery(): void {
  const barkScope = useDashboardStore((state) => state.activeDashboardScopes.bark)
  const gate = useRailQueryGate('bark')
  const refetchInterval = usePeriodicSyncRefetchInterval('bark')

  useQuery({
    queryKey: barkScopeQueryKey(barkScope, 'periodic-sync'),
    queryFn: async (): Promise<BarkPeriodicSyncQueryData> => {
      const operationScope = getActiveBarkDashboardScope()
      if (operationScope == null) {
        return 'completed'
      }
      await orchestrateBarkSync({
        walletId: operationScope.walletId,
        networkMode: operationScope.networkMode,
        throwOnError: false,
        settleExits: e2eBarkSyncSettlesExits(),
      })
      return 'completed'
    },
    enabled: gate.enabled && barkScope != null,
    refetchInterval,
    refetchOnWindowFocus: false,
    retry: 1,
  })
}
