import { isArkadeSupportedNetworkMode } from '@/lib/arkade/arkade-endpoints'
import { desiredRailScopes } from '@/lib/wallet/session/desired-rail-scopes'
import { readWalletSessionContext } from '@/lib/wallet/session/wallet-session-context'
import { setActiveDashboardScopes, clearActiveDashboardScopes } from '@/lib/wallet/session/active-dashboard-scopes'
import { subscribeLockLifecycle } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { useFeatureStore } from '@/stores/featureStore'
import { useWalletStore } from '@/stores/walletStore'
import type { ActiveDashboardScopes } from '@/stores/dashboardStore'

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
      const arkadeAccountId = useWalletStore.getState().activeArkadeAccountId
      nextScopes.arkade =
        arkadeAccountId == null
          ? null
          : {
              walletId: desired.scope.walletId,
              networkMode: desired.scope.networkMode,
              arkadeAccountId,
            }
    }
  }

  setActiveDashboardScopes(nextScopes)
}

/** @deprecated Use commitActiveDashboardScope. Kept for the existing WSW-04 tests. */
export function syncActiveDashboardScopesFromSession(): void {
  commitActiveDashboardScope()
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
