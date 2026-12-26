import { useIsArkadeSessionReady } from '@/hooks/useArkadeLifecycleSnapshots'
import { useIsBarkRailLoaded } from '@/hooks/useIsBarkRailLoaded'
import { useIsLightningRailLoaded } from '@/hooks/useLightningLifecycleSnapshots'
import { useIsOnchainRailLoaded } from '@/hooks/useOnchainLifecycleSnapshots'
import { useWalletSessionContext } from '@/hooks/useWalletSessionContext'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { barkRailScopeKey } from '@/lib/wallet/lifecycle/bark-rail-types'
import { lightningRailScopeKey } from '@/lib/wallet/lifecycle/lightning-rail-types'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import {
  desiredRailScopes,
  type DesiredRailScope,
  type RailId,
} from '@/lib/wallet/session/desired-rail-scopes'
import {
  railQueryKeyPrefix,
  type RailQueryKeyPrefix,
} from '@/lib/wallet/session/rail-query-keys'
import { useDashboardStore } from '@/stores/dashboardStore'

export type RailQueryGate = {
  desired: DesiredRailScope | null
  queryKeyPrefix: RailQueryKeyPrefix | null
  enabled: boolean
}

export function useActiveRailScopeKey(rail: RailId): string | null {
  return useDashboardStore((state) => {
    if (rail === 'onchain') {
      return state.activeDashboardScopes.onchain == null
        ? null
        : onchainRailDescriptorScopeKey(state.activeDashboardScopes.onchain)
    }
    if (rail === 'lightning') {
      return state.activeDashboardScopes.lightning == null
        ? null
        : lightningRailScopeKey(state.activeDashboardScopes.lightning)
    }
    if (rail === 'arkade') {
      return state.activeDashboardScopes.arkade == null
        ? null
        : arkadeRailScopeKey(state.activeDashboardScopes.arkade)
    }
    return state.activeDashboardScopes.bark == null
      ? null
      : barkRailScopeKey(state.activeDashboardScopes.bark)
  })
}

function useRailLoadedForActiveScope(rail: RailId): boolean {
  const onchainLoaded = useIsOnchainRailLoaded()
  const lightningLoaded = useIsLightningRailLoaded()
  const arkadeLoaded = useIsArkadeSessionReady()
  const barkLoaded = useIsBarkRailLoaded()
  if (rail === 'onchain') return onchainLoaded
  if (rail === 'lightning') return lightningLoaded
  if (rail === 'arkade') return arkadeLoaded
  return barkLoaded
}

export function useRailQueryGate(rail: RailId): RailQueryGate {
  const context = useWalletSessionContext()
  const desired =
    desiredRailScopes(context).find((candidate) => candidate.rail === rail) ?? null
  const scopeKey = useActiveRailScopeKey(rail)
  const loaded = useRailLoadedForActiveScope(rail)

  return {
    desired,
    queryKeyPrefix:
      desired == null || scopeKey == null ? null : railQueryKeyPrefix(rail, scopeKey),
    enabled: desired != null && loaded,
  }
}
