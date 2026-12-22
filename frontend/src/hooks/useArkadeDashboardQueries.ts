import { useQuery } from '@tanstack/react-query'
import {
  arkadeOperatorSyncMetadataQueryKey,
  resolveArkadeOperatorSyncMetadata,
} from '@/lib/arkade/arkade-dashboard-sync'
import { useActiveArkadeDashboardValues } from '@/hooks/useActiveDashboardValues'
import { useActiveRailScopeKey, useRailQueryGate } from '@/hooks/useRailQueryGate'
import { useDashboardStore } from '@/stores/dashboardStore'

export function useArkadeSyncMetadataQuery() {
  const lastOperatorSyncTime = useActiveArkadeDashboardValues().lastOperatorSyncTime
  const arkadeScope = useDashboardStore((state) => state.activeDashboardScopes.arkade)
  const scopeKey = useActiveRailScopeKey('arkade')
  const gate = useRailQueryGate('arkade')

  return useQuery({
    queryKey: [
      ...arkadeOperatorSyncMetadataQueryKey(scopeKey),
      lastOperatorSyncTime?.toISOString() ?? null,
    ],
    queryFn: () => resolveArkadeOperatorSyncMetadata(arkadeScope),
    enabled: gate.enabled && scopeKey != null,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
}
