import { useMemo } from 'react'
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

export function barkExitTopologyQueryKey(
  scope: BarkRailScope | null,
  vtxoIds: string[],
  lastSuccessfulSyncAt: string | null,
) {
  return barkScopeQueryKey(scope, 'exit-topology', vtxoIds, lastSuccessfulSyncAt)
}

export function useBarkExitTopologyQuery(vtxoIds: string[]) {
  const barkScope = useDashboardStore((state) => state.activeDashboardScopes.bark)
  const gate = useRailQueryGate('bark')
  const syncSnapshot = useBarkSyncLifecycleSnapshot()
  const sortedVtxoIds = useMemo(() => [...vtxoIds].sort(), [vtxoIds])
  const walletFreeForList = syncSnapshot.syncPhase !== 'syncing'

  return useQuery({
    queryKey: barkExitTopologyQueryKey(
      barkScope,
      sortedVtxoIds,
      syncSnapshot.lastSuccessfulSyncAt,
    ),
    enabled:
      gate.enabled &&
      barkScope != null &&
      walletFreeForList &&
      sortedVtxoIds.length > 0,
    placeholderData: (previousData, previousQuery) =>
      keepBarkQueryDataForSameWallet(
        previousData,
        previousQuery?.queryKey,
        barkScope,
      ),
    retry: false,
    queryFn: () =>
      barkQueryFnForScope(barkScope, () => getBarkWorker().exitTopology(sortedVtxoIds)),
  })
}
