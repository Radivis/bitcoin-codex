import { closeArkadeSession } from '@/lib/arkade/arkade-session-service'
import { reportArkadeSessionOpenError } from '@/lib/arkade/arkade-session-open-error-toast'
import { closeBarkSession } from '@/lib/bark/bark-session-service'
import { reportBarkSessionOpenError } from '@/lib/bark/bark-session-open-error-toast'
import { removeLightningConnectionsHydrationQueries } from '@/lib/lightning/lightning-connections-hydration'
import { orchestrateArkadeLoad } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { orchestrateBarkLoad } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  orchestrateLightningLoad,
  syncLightningLoadLifecycleWithLockPhase,
} from '@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator'
import { syncLightningSaveLifecycleWithLockPhase } from '@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator'
import { syncLightningSyncLifecycleWithLockPhase } from '@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator'
import { orchestrateOnchainLoad } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { orchestrateOnchainPostUnlockSync } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import type { DesiredRailScope, RailId } from '@/lib/wallet/session/desired-rail-scopes'
import type { RailDriver } from '@/lib/wallet/session/rail-reconciler'
import { reportLightningLoadError } from '@/lib/wallet/rail-sync-error-toast'
import { useLightningStore } from '@/stores/lightningStore'
import { useWalletStore } from '@/stores/walletStore'

const LAB_NETWORK_MODE = 'lab'

let lastLightningWalletId: number | null = null

function lightningWalletIdForStop(): number | null {
  return lastLightningWalletId ?? useWalletStore.getState().activeWalletId
}

async function startOnchainRail(desired: DesiredRailScope): Promise<void> {
  if (desired.rail !== 'onchain') {
    throw new Error('On-chain driver received a different rail scope')
  }
  const { walletId, networkMode, addressType, accountId } = desired.scope
  await orchestrateOnchainLoad({
    walletId,
    networkMode,
    addressType,
    accountId,
    clearLastSyncTime: networkMode !== LAB_NETWORK_MODE,
    allowRetryFromError: true,
  })
  if (networkMode === LAB_NETWORK_MODE) return
  void orchestrateOnchainPostUnlockSync({
    walletId,
    networkMode,
    addressType,
    accountId,
  })
}

async function startLightningRail(desired: DesiredRailScope): Promise<void> {
  if (desired.rail !== 'lightning') {
    throw new Error('Lightning driver received a different rail scope')
  }
  lastLightningWalletId = desired.scope.walletId
  try {
    await orchestrateLightningLoad({
      walletId: desired.scope.walletId,
      networkMode: desired.scope.networkMode,
      allowRetryFromError: true,
    })
  } catch (error) {
    reportLightningLoadError(error)
    throw error
  }
}

async function stopLightningRail(): Promise<void> {
  const walletId = lightningWalletIdForStop()
  if (walletId != null) {
    useLightningStore.getState().removeLightningStateForWallet(walletId)
  }
  syncLightningLoadLifecycleWithLockPhase('locked')
  syncLightningSyncLifecycleWithLockPhase('locked')
  syncLightningSaveLifecycleWithLockPhase('locked')
  removeLightningConnectionsHydrationQueries()
}

async function startArkadeRail(desired: DesiredRailScope): Promise<void> {
  if (desired.rail !== 'arkade') {
    throw new Error('Arkade driver received a different rail scope')
  }
  try {
    await orchestrateArkadeLoad({
      walletId: desired.scope.walletId,
      networkMode: desired.scope.networkMode,
      allowRetryFromError: true,
    })
  } catch (error) {
    reportArkadeSessionOpenError(error)
    throw error
  }
}

async function startBarkRail(desired: DesiredRailScope): Promise<void> {
  if (desired.rail !== 'bark') {
    throw new Error('Bark driver received a different rail scope')
  }
  try {
    await orchestrateBarkLoad({
      walletId: desired.scope.walletId,
      networkMode: desired.scope.networkMode,
      allowRetryFromError: true,
    })
  } catch (error) {
    reportBarkSessionOpenError(error)
    throw error
  }
}

export const productionRailDrivers: Record<RailId, RailDriver> = {
  onchain: {
    start: startOnchainRail,
    stop: async () => undefined,
  },
  lightning: {
    start: startLightningRail,
    stop: stopLightningRail,
  },
  arkade: {
    start: startArkadeRail,
    stop: closeArkadeSession,
  },
  bark: {
    start: startBarkRail,
    stop: closeBarkSession,
  },
}
