import { useQuery } from '@tanstack/react-query'
import { useRailQueryGate } from '@/hooks/useRailQueryGate'
import { barkQueryFnForScope, barkScopeQueryKey } from '@/lib/bark/bark-wallet-queries'
import { useDashboardStore } from '@/stores/dashboardStore'
import { getBarkWorker } from '@/workers/bark-factory'
import type { BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'

export function barkHistoryQueryKey(scope: BarkRailScope | null) {
  return barkScopeQueryKey(scope, 'history')
}

export function useBarkHistoryQuery() {
  const barkScope = useDashboardStore((state) => state.activeDashboardScopes.bark)
  const gate = useRailQueryGate('bark')

  return useQuery({
    queryKey: barkHistoryQueryKey(barkScope),
    enabled: gate.enabled && barkScope != null,
    queryFn: () => barkQueryFnForScope(barkScope, () => getBarkWorker().history()),
  })
}
