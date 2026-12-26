import {
  isArkadeSupportedNetworkMode,
  type ArkadeSupportedNetworkMode,
} from '@/lib/arkade/arkade-endpoints'
import { getArkadeLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { subscribeLockLifecycle } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import {
  clearActiveDashboardScopes,
  setActiveDashboardScopes,
} from '@/lib/wallet/session/active-dashboard-scopes'
import { desiredRailScopes } from '@/lib/wallet/session/desired-rail-scopes'
import { readWalletSessionContext } from '@/lib/wallet/session/wallet-session-context'
import type { ActiveDashboardScopes } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useWalletStore } from '@/stores/walletStore'

export function commitActiveDashboardScope(): void {
  const context = readWalletSessionContext()
  if (context.kind !== 'unlocked') {
    clearActiveDashboardScopes()
    return
  }

  const desiredScopes = desiredRailScopes(context)
  const nextScopes: ActiveDashboardScopes = {
    onchain: null,
    lightning: null,
    arkade: null,
    bark: null,
  }

  for (const desired of desiredScopes) {
    if (desired.rail === 'onchain') {
      nextScopes.onchain = desired.scope
    }
    if (desired.rail === 'lightning') {
      nextScopes.lightning = desired.scope
    }
    if (desired.rail === 'bark') {
      nextScopes.bark = desired.scope
    }
    if (desired.rail === 'arkade' && isArkadeSupportedNetworkMode(desired.scope.networkMode)) {
      nextScopes.arkade = loadedArkadeDashboardScope(
        desired.scope.walletId,
        desired.scope.networkMode,
      )
    }
  }

  setActiveDashboardScopes(nextScopes)
}

function loadedArkadeDashboardScope(
  walletId: number,
  networkMode: ArkadeSupportedNetworkMode,
): ArkadeRailScope | null {
  const arkadeAccountId = useWalletStore.getState().activeArkadeAccountId
  const loadSnapshot = getArkadeLoadLifecycleSnapshot()
  if (
    arkadeAccountId == null ||
    loadSnapshot.loadPhase !== 'loaded' ||
    loadSnapshot.railScope == null ||
    loadSnapshot.railScope.walletId !== walletId ||
    loadSnapshot.railScope.networkMode !== networkMode ||
    loadSnapshot.railScope.arkadeAccountId !== arkadeAccountId
  ) {
    return null
  }
  return { walletId, networkMode, arkadeAccountId }
}

export function startActiveDashboardScopeWriter(): () => void {
  commitActiveDashboardScope()
  const unsubscribeWallet = useWalletStore.subscribe(commitActiveDashboardScope)
  const unsubscribeFeatures = useFeatureStore.subscribe(commitActiveDashboardScope)
  const unsubscribeLock = subscribeLockLifecycle(() => {
    commitActiveDashboardScope()
  })
  return () => {
    unsubscribeWallet()
    unsubscribeFeatures()
    unsubscribeLock()
  }
}
