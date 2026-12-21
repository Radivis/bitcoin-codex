import {
  closeArkadeSession,
  closeArkadeSessionForWalletSwitch,
} from '@/lib/arkade/arkade-session-service'
import { tearDownArkadeWorkerAndClientState } from '@/lib/arkade/arkade-session-teardown'
import { reportArkadeSessionOpenError } from '@/lib/arkade/arkade-session-open-error-toast'
import {
  abortBarkSessionForNetworkSwitch,
  closeBarkSession,
  closeBarkSessionForWalletChange,
} from '@/lib/bark/bark-session-service'
import { reportBarkSessionOpenError } from '@/lib/bark/bark-session-open-error-toast'
import { removeLightningConnectionsHydrationQueries } from '@/lib/lightning/lightning-connections-hydration'
import {
  awaitLightningPaymentQuiescence,
  LightningWorkerTerminatedError,
  rejectOnLightningWorkerTermination,
} from '@/lib/lightning/lightning-rpc-inflight'
import {
  getArkadeLoadLifecycleSnapshot,
  orchestrateArkadeLoad,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import {
  getBarkLoadLifecycleSnapshot,
  orchestrateBarkLoad,
} from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  awaitLightningLoadQuiescence,
  forceResetLightningLoadLifecycleForTeardown,
  getLastLightningLoadParams,
  getLightningLoadLifecycleSnapshot,
  orchestrateLightningLoad,
} from '@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator'
import {
  awaitLightningSaveQuiescence,
  forceResetLightningSaveLifecycleForTeardown,
} from '@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator'
import {
  awaitLightningSyncQuiescence,
  forceResetLightningSyncLifecycleForTeardown,
} from '@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator'
import { getLockLifecycleSnapshot } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import {
  getOnchainLoadLifecycleSnapshot,
  onchainWasmStillHoldsOperationScope,
  orchestrateOnchainLoad,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { onchainRailDescriptorScopesEqual } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { orchestrateOnchainPostUnlockSync } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import type { DesiredRailScope, RailId } from '@/lib/wallet/session/desired-rail-scopes'
import type { RailDriver } from '@/lib/wallet/session/rail-reconciler'
import { reportLightningLoadError } from '@/lib/wallet/rail-sync-error-toast'
import { useLightningStore } from '@/stores/lightningStore'
import { useWalletStore } from '@/stores/walletStore'
import { getLightningWorkerIfExists, terminateLightningWorker } from '@/workers/lightning/factory'

const LAB_NETWORK_MODE = 'lab'
const UNLOCKED_WALLET_REQUIRED = 'Rail driver start requires an unlocked wallet'

function assertUnlockedWalletForDriverStart(): void {
  if (getLockLifecycleSnapshot().phase !== 'unlocked') {
    throw new Error(UNLOCKED_WALLET_REQUIRED)
  }
}

function lightningWalletIdForStop(): number | null {
  return (
    getLightningLoadLifecycleSnapshot().railScope?.walletId ??
    getLastLightningLoadParams()?.walletId ??
    useWalletStore.getState().activeWalletId
  )
}

async function forgetLightningWalletInWorker(walletId: number): Promise<void> {
  const lightningWorker = getLightningWorkerIfExists()
  if (lightningWorker == null) return
  try {
    await rejectOnLightningWorkerTermination(
      lightningWorker.forgetLightningWallet(walletId),
    )
  } catch (error) {
    if (!(error instanceof LightningWorkerTerminatedError)) {
      throw error
    }
  }
}

async function startRailLoad(params: {
  desired: DesiredRailScope
  expectedRail: RailId
  wrongRailMessage: string
  load: () => Promise<void>
  reportError: (error: unknown) => void
}): Promise<void> {
  assertUnlockedWalletForDriverStart()
  if (params.desired.rail !== params.expectedRail) {
    throw new Error(params.wrongRailMessage)
  }
  try {
    await params.load()
  } catch (error) {
    params.reportError(error)
    throw error
  }
}

async function startOnchainRail(desired: DesiredRailScope): Promise<void> {
  assertUnlockedWalletForDriverStart()
  if (desired.rail !== 'onchain') {
    throw new Error('On-chain driver received a different rail scope')
  }
  const { walletId, networkMode, addressType, accountId } = desired.scope
  const loadSnapshot = getOnchainLoadLifecycleSnapshot()
  if (
    loadSnapshot.loadPhase === 'loaded' &&
    onchainRailDescriptorScopesEqual(loadSnapshot.railScope, desired.scope) &&
    onchainWasmStillHoldsOperationScope(desired.scope)
  ) {
    return
  }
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
  await startRailLoad({
    desired,
    expectedRail: 'lightning',
    wrongRailMessage: 'Lightning driver received a different rail scope',
    load: () =>
      orchestrateLightningLoad({
        walletId: desired.scope.walletId,
        networkMode: desired.scope.networkMode,
        allowRetryFromError: true,
      }),
    reportError: reportLightningLoadError,
  })
}

async function awaitLightningRailQuiescence(): Promise<void> {
  await awaitLightningLoadQuiescence()
  await awaitLightningSyncQuiescence()
  await awaitLightningSaveQuiescence()
  await awaitLightningPaymentQuiescence()
}

function resetLightningLifecyclesAfterStop(): void {
  forceResetLightningLoadLifecycleForTeardown()
  forceResetLightningSyncLifecycleForTeardown()
  forceResetLightningSaveLifecycleForTeardown()
}

async function stopLightningRail(): Promise<void> {
  await awaitLightningRailQuiescence()
  const walletId = lightningWalletIdForStop()
  try {
    useLightningStore.getState().purgeLightningConnectionsFromMemory()
    if (walletId != null) {
      await forgetLightningWalletInWorker(walletId)
    }
  } catch {
    // Forget failed, so the worker may still hold the previous wallet's NWC material.
    terminateLightningWorker()
  } finally {
    resetLightningLifecyclesAfterStop()
    removeLightningConnectionsHydrationQueries()
  }
}

async function stopArkadeRail(): Promise<void> {
  if (getArkadeLoadLifecycleSnapshot().loadPhase !== 'loaded') {
    await closeArkadeSessionForWalletSwitch()
    return
  }
  try {
    await closeArkadeSession()
  } catch {
    tearDownArkadeWorkerAndClientState()
  }
}

async function stopBarkRail(): Promise<void> {
  try {
    if (getBarkLoadLifecycleSnapshot().loadPhase !== 'loaded') {
      await closeBarkSessionForWalletChange()
      return
    }
    await closeBarkSession()
  } catch {
    abortBarkSessionForNetworkSwitch()
  }
}

async function startArkadeRail(desired: DesiredRailScope): Promise<void> {
  if (desired.rail !== 'arkade') {
    throw new Error('Arkade driver received a different rail scope')
  }
  await startRailLoad({
    desired,
    expectedRail: 'arkade',
    wrongRailMessage: 'Arkade driver received a different rail scope',
    load: () =>
      orchestrateArkadeLoad({
        walletId: desired.scope.walletId,
        networkMode: desired.scope.networkMode,
        allowRetryFromError: true,
      }),
    reportError: reportArkadeSessionOpenError,
  })
}

async function startBarkRail(desired: DesiredRailScope): Promise<void> {
  if (desired.rail !== 'bark') {
    throw new Error('Bark driver received a different rail scope')
  }
  await startRailLoad({
    desired,
    expectedRail: 'bark',
    wrongRailMessage: 'Bark driver received a different rail scope',
    load: () =>
      orchestrateBarkLoad({
        walletId: desired.scope.walletId,
        networkMode: desired.scope.networkMode,
        allowRetryFromError: true,
      }),
    reportError: reportBarkSessionOpenError,
  })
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
    stop: stopArkadeRail,
  },
  bark: {
    start: startBarkRail,
    stop: stopBarkRail,
  },
}
