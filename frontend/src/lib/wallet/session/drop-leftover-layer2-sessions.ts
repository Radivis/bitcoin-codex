import { tearDownArkadeWorkerAndClientState } from '@/lib/arkade/arkade-session-teardown'
import { abortBarkSessionForNetworkSwitch } from '@/lib/bark/bark-session-service'
import {
  getArkadeLoadLifecycleSnapshot,
  getLastArkadeLoadParams,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import {
  getBarkLoadLifecycleSnapshot,
  getLastBarkLoadParams,
} from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  getLastLightningLoadParams,
  getLightningLoadLifecycleSnapshot,
} from '@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator'
import type { LoadLifecyclePhase } from '@/lib/wallet/lifecycle/rail-lifecycle-types'
import { readWalletSessionContext } from '@/lib/wallet/session/wallet-session-context'
import { getArkadeWorkerIfExists } from '@/workers/arkade-factory'
import { getBarkWorkerIfExists } from '@/workers/bark-factory'
import { terminateLightningWorker } from '@/workers/lightning/factory'

function loadPhaseStillHoldsSession(loadPhase: LoadLifecyclePhase): boolean {
  return loadPhase === 'loading' || loadPhase === 'loaded' || loadPhase === 'load-error'
}

function unlockedActiveWalletId(): number | null {
  const context = readWalletSessionContext()
  if (context.kind !== 'unlocked') return null
  return context.walletId
}

function sessionBelongsToUnlockedActiveWallet(sessionWalletId: number | null): boolean {
  const activeWalletId = unlockedActiveWalletId()
  return activeWalletId != null && sessionWalletId === activeWalletId
}

function shouldDropLeftoverSession(
  sessionLive: boolean,
  sessionWalletId: number | null,
): boolean {
  return sessionLive && !sessionBelongsToUnlockedActiveWallet(sessionWalletId)
}

/**
 * Drop Arkade, Bark, or Lightning sessions that are still alive after the reconciler went idle.
 * Happy-path rail stop stays on the reconciler. This is the lock/switch/delete backstop
 * when a stop was skipped or failed. While the session stays unlocked, a live L2 session
 * for the active wallet is kept so wallet change does not tear down rails the reconciler
 * already started. A Lightning worker that already forgot the previous wallet stays up:
 * wallet switch keeps that worker for the next wallet.
 */
export function dropLeftoverLayer2Sessions(): void {
  dropLeftoverArkadeSession()
  dropLeftoverBarkSession()
  dropLeftoverLightningSession()
}

function dropLeftoverArkadeSession(): void {
  const arkadeSnapshot = getArkadeLoadLifecycleSnapshot()
  const arkadeSessionLive =
    getArkadeWorkerIfExists() != null || loadPhaseStillHoldsSession(arkadeSnapshot.loadPhase)
  const arkadeWalletId =
    arkadeSnapshot.railScope?.walletId ?? getLastArkadeLoadParams()?.walletId ?? null
  if (!shouldDropLeftoverSession(arkadeSessionLive, arkadeWalletId)) return
  tearDownArkadeWorkerAndClientState()
}

function dropLeftoverBarkSession(): void {
  const barkSnapshot = getBarkLoadLifecycleSnapshot()
  const barkSessionLive =
    getBarkWorkerIfExists() != null || loadPhaseStillHoldsSession(barkSnapshot.loadPhase)
  const barkWalletId =
    barkSnapshot.railScope?.walletId ?? getLastBarkLoadParams()?.walletId ?? null
  if (!shouldDropLeftoverSession(barkSessionLive, barkWalletId)) return
  abortBarkSessionForNetworkSwitch()
}

function dropLeftoverLightningSession(): void {
  const lightningSnapshot = getLightningLoadLifecycleSnapshot()
  const lastLightningLoadParams = getLastLightningLoadParams()
  const lightningSessionStillLive =
    loadPhaseStillHoldsSession(lightningSnapshot.loadPhase) || lastLightningLoadParams != null
  const lightningWalletId =
    lightningSnapshot.railScope?.walletId ?? lastLightningLoadParams?.walletId ?? null
  if (!shouldDropLeftoverSession(lightningSessionStillLive, lightningWalletId)) {
    return
  }
  terminateLightningWorker()
}
