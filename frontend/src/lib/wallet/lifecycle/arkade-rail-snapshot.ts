import { getArkadeLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { getArkadeSyncLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { getArkadeSaveLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import { arkadeRailScopesEqual } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { railPhaseForActiveScope } from '@/lib/wallet/lifecycle/rail-scope-equality'
import { useDashboardStore } from '@/stores/dashboardStore'
import type {
  LoadLifecyclePhase,
  SaveLifecyclePhase,
  SyncLifecyclePhase,
} from '@/lib/wallet/lifecycle/rail-lifecycle-types'

export type ArkadeRailSnapshot = {
  loadPhase: LoadLifecyclePhase
  syncPhase: SyncLifecyclePhase
  savePhase: SaveLifecyclePhase
}

const NOT_CONFIGURED_ARKADE_RAIL: ArkadeRailSnapshot = {
  loadPhase: 'not-configured',
  syncPhase: 'not-configured',
  savePhase: 'not-configured',
}

export function getArkadeRailSnapshot(): ArkadeRailSnapshot {
  const loadSnapshot = getArkadeLoadLifecycleSnapshot()
  const { loadPhase } = loadSnapshot

  if (loadPhase === 'not-configured') {
    return NOT_CONFIGURED_ARKADE_RAIL
  }
  if (
    !arkadeRailScopesEqual(
      loadSnapshot.railScope,
      useDashboardStore.getState().activeDashboardScopes.arkade,
    )
  ) {
    return NOT_CONFIGURED_ARKADE_RAIL
  }
  if (loadPhase === 'load-error') {
    return {
      loadPhase: 'load-error',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    }
  }

  const activeScope = useDashboardStore.getState().activeDashboardScopes.arkade
  const syncSnapshot = getArkadeSyncLifecycleSnapshot()
  const saveSnapshot = getArkadeSaveLifecycleSnapshot()

  return {
    loadPhase,
    syncPhase: railPhaseForActiveScope(
      syncSnapshot.railScope,
      activeScope,
      syncSnapshot.syncPhase,
      arkadeRailScopesEqual,
    ),
    savePhase: railPhaseForActiveScope(
      saveSnapshot.railScope,
      activeScope,
      saveSnapshot.savePhase,
      arkadeRailScopesEqual,
    ),
  }
}
