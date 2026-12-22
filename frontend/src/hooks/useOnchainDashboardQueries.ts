import { useQuery } from '@tanstack/react-query'
import { useActiveOnchainDashboardValues } from '@/hooks/useActiveDashboardValues'
import { useActiveRailScopeKey, useRailQueryGate } from '@/hooks/useRailQueryGate'
import {
  onchainEsploraSyncMetadataQueryKey,
  resolveOnchainEsploraSyncMetadata,
} from '@/lib/wallet/onchain-dashboard-sync'
import { useDashboardStore } from '@/stores/dashboardStore'

export function useOnchainEsploraSyncMetadataQuery() {
  const lastSyncTime = useActiveOnchainDashboardValues().lastSyncTime
  const onchainScope = useDashboardStore((state) => state.activeDashboardScopes.onchain)
  const scopeKey = useActiveRailScopeKey('onchain')
  const gate = useRailQueryGate('onchain')

  return useQuery({
    queryKey: [
      ...onchainEsploraSyncMetadataQueryKey(scopeKey),
      lastSyncTime?.toISOString() ?? null,
    ],
    queryFn: () => resolveOnchainEsploraSyncMetadata(onchainScope),
    enabled:
      gate.enabled &&
      onchainScope != null &&
      onchainScope.networkMode !== 'lab',
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
}
