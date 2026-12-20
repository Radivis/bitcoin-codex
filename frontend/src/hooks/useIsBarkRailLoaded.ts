import { useDashboardStore } from '@/stores/dashboardStore'
import { useBarkLoadLifecycleSnapshot } from '@/hooks/useBarkLoadLifecycleSnapshot'
import { barkRailScopesEqual } from '@/lib/wallet/lifecycle/bark-rail-types'

export function useIsBarkRailLoaded(): boolean {
  const loadSnapshot = useBarkLoadLifecycleSnapshot()
  const activeScope = useDashboardStore((state) => state.activeDashboardScopes.bark)
  if (loadSnapshot.loadPhase !== 'loaded') {
    return false
  }
  return barkRailScopesEqual(loadSnapshot.railScope, activeScope)
}
