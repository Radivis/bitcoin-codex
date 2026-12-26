import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useLightningStore } from '@/stores/lightningStore'
import { getLightningConnectionsForActiveWallet } from '@/lib/lightning/lightning-connection-utils'
import {
  lightningConnectionsFingerprint,
  lightningSyncMetadataQueryKey,
  resolveLightningSyncMetadata,
} from '@/lib/lightning/lightning-dashboard-sync'
import { useActiveRailScopeKey, useRailQueryGate } from '@/hooks/useRailQueryGate'
import { lightningRailScopeFromKey } from '@/lib/wallet/lifecycle/lightning-rail-types'
import { RAIL_QUERY_SCOPE_KEY_INDEX } from '@/lib/wallet/session/rail-query-keys'
import { useDashboardStore } from '@/stores/dashboardStore'

export function useLightningSyncMetadataQuery() {
  const lightningScope = useDashboardStore((state) => state.activeDashboardScopes.lightning)
  const scopeKey = useActiveRailScopeKey('lightning')
  const gate = useRailQueryGate('lightning')
  const connectedWallets = useLightningStore((lightningState) => lightningState.connectedWallets)

  const matchingConnections = useMemo(
    () =>
      lightningScope == null
        ? []
        : getLightningConnectionsForActiveWallet({
            connectedLightningWallets: connectedWallets,
            activeWalletId: lightningScope.walletId,
            networkMode: lightningScope.networkMode,
            isLightningEnabled: true,
          }),
    [connectedWallets, lightningScope],
  )

  const fingerprint = lightningConnectionsFingerprint(matchingConnections)

  return useQuery({
    queryKey: lightningSyncMetadataQueryKey(fingerprint, scopeKey),
    queryFn: ({ queryKey }) =>
      resolveLightningSyncMetadata(
        lightningRailScopeFromKey(queryKey[RAIL_QUERY_SCOPE_KEY_INDEX]),
      ),
    enabled: gate.enabled && matchingConnections.length > 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
}
