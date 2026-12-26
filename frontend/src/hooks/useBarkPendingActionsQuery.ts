import { useQuery } from '@tanstack/react-query'
import { useBarkSyncLifecycleSnapshot } from '@/hooks/useBarkSyncLifecycleSnapshot'
import { useRailQueryGate } from '@/hooks/useRailQueryGate'
import {
  barkQueryFnForScope,
  barkScopeQueryKey,
  keepBarkQueryDataForSameWallet,
} from '@/lib/bark/bark-wallet-queries'
import type { BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'
import { useDashboardStore } from '@/stores/dashboardStore'
import { getBarkWorker } from '@/workers/bark-factory'

export function barkPendingActionsQueryKey(
  scope: BarkRailScope | null,
  lastSuccessfulSyncAt: string | null,
) {
  return barkScopeQueryKey(scope, 'pending-actions', lastSuccessfulSyncAt)
}

export function useBarkPendingActionsQuery() {
  const barkScope = useDashboardStore((state) => state.activeDashboardScopes.bark)
  const gate = useRailQueryGate('bark')
  const syncSnapshot = useBarkSyncLifecycleSnapshot()
  const walletFreeForList = syncSnapshot.syncPhase !== 'syncing'

  return useQuery({
    queryKey: barkPendingActionsQueryKey(barkScope, syncSnapshot.lastSuccessfulSyncAt),
    enabled: gate.enabled && barkScope != null && walletFreeForList,
    placeholderData: (previousData, previousQuery) =>
      keepBarkQueryDataForSameWallet(
        previousData,
        previousQuery?.queryKey,
        barkScope,
      ),
    retry: false,
    queryFn: () =>
      barkQueryFnForScope(barkScope, () => getBarkWorker().listPendingActions()),
  })
}
