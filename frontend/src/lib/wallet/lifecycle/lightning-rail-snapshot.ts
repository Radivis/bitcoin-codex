import { getLightningLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator'
import { getLightningSyncLifecycleSnapshot } from '@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator'
import { getLightningSaveLifecycleSnapshot } from '@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator'
import { lightningRailScopesEqual } from '@/lib/wallet/lifecycle/lightning-rail-types'
import { railPhaseForActiveScope } from '@/lib/wallet/lifecycle/rail-scope-equality'
import { useDashboardStore } from '@/stores/dashboardStore'
import type {
  LoadLifecyclePhase,
  SaveLifecyclePhase,
  SyncLifecyclePhase,
} from '@/lib/wallet/lifecycle/rail-lifecycle-types'

export type LightningRailSnapshot = {
  loadPhase: LoadLifecyclePhase
  syncPhase: SyncLifecyclePhase
  savePhase: SaveLifecyclePhase
}

const NOT_CONFIGURED_LIGHTNING_RAIL: LightningRailSnapshot = {
  loadPhase: 'not-configured',
  syncPhase: 'not-configured',
  savePhase: 'not-configured',
}

export function getLightningRailSnapshot(): LightningRailSnapshot {
  const loadSnapshot = getLightningLoadLifecycleSnapshot()
  const { loadPhase } = loadSnapshot

  if (loadPhase === 'not-configured') {
    return NOT_CONFIGURED_LIGHTNING_RAIL
  }
  if (
    !lightningRailScopesEqual(
      loadSnapshot.railScope,
      useDashboardStore.getState().activeDashboardScopes.lightning,
    )
  ) {
    return NOT_CONFIGURED_LIGHTNING_RAIL
  }
  if (loadPhase === 'load-error') {
    return {
      loadPhase: 'load-error',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    }
  }

  const activeScope = useDashboardStore.getState().activeDashboardScopes.lightning
  const syncSnapshot = getLightningSyncLifecycleSnapshot()
  const saveSnapshot = getLightningSaveLifecycleSnapshot()

  return {
    loadPhase,
    syncPhase: railPhaseForActiveScope(
      syncSnapshot.railScope,
      activeScope,
      syncSnapshot.syncPhase,
      lightningRailScopesEqual,
    ),
    savePhase: railPhaseForActiveScope(
      saveSnapshot.railScope,
      activeScope,
      saveSnapshot.savePhase,
      lightningRailScopesEqual,
    ),
  }
}
