import { tearDownArkadeWorkerAndClientState } from '@/lib/arkade/arkade-session-teardown'
import { abortBarkSessionForNetworkSwitch } from '@/lib/bark/bark-session-service'
import { getArkadeLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { getBarkLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  getLastLightningLoadParams,
  getLightningLoadLifecycleSnapshot,
} from '@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator'
import type { LoadLifecyclePhase } from '@/lib/wallet/lifecycle/rail-lifecycle-types'
import { getArkadeWorkerIfExists } from '@/workers/arkade-factory'
import { getBarkWorkerIfExists } from '@/workers/bark-factory'
import { terminateLightningWorker } from '@/workers/lightning/factory'

function loadPhaseStillHoldsSession(loadPhase: LoadLifecyclePhase): boolean {
  return loadPhase === 'loading' || loadPhase === 'loaded' || loadPhase === 'load-error'
}

/**
 * Drop Arkade, Bark, or Lightning sessions that are still alive after the reconciler went idle.
 * Happy-path rail stop stays on the reconciler. This is the lock/switch/delete backstop
 * when a stop was skipped or failed. A Lightning worker that already forgot the previous
 * wallet stays up: wallet switch keeps that worker for the next wallet.
 */
export function dropLeftoverLayer2Sessions(): void {
  const arkadeLoadPhase = getArkadeLoadLifecycleSnapshot().loadPhase
  if (getArkadeWorkerIfExists() != null || loadPhaseStillHoldsSession(arkadeLoadPhase)) {
    tearDownArkadeWorkerAndClientState()
  }

  const barkLoadPhase = getBarkLoadLifecycleSnapshot().loadPhase
  if (getBarkWorkerIfExists() != null || loadPhaseStillHoldsSession(barkLoadPhase)) {
    abortBarkSessionForNetworkSwitch()
  }

  dropLeftoverLightningSession()
}

function dropLeftoverLightningSession(): void {
  const lightningSessionStillLive =
    loadPhaseStillHoldsSession(getLightningLoadLifecycleSnapshot().loadPhase) ||
    getLastLightningLoadParams() != null
  if (!lightningSessionStillLive) {
    return
  }
  terminateLightningWorker()
}
