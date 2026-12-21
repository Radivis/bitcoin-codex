import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import {
  enqueueNetworkSwitch,
  inFlightWalletSwitchTarget,
  networkSwitchWasAborted,
  startNetworkSwitch,
  trackWalletSwitch,
} from '@/lib/settings/network-switch-abort'
import { publishOnchainLoadStarting } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  loadOnchainWalletForCommittedDescriptor,
  readOutgoingWalletDescriptor,
  restoreOutgoingWalletAfterFailedLoad,
  wrapUpAndPersistOutgoingWalletForChange,
  type OutgoingWalletDescriptor,
} from '@/lib/wallet/outgoing-wallet-change'
import { dropLeftoverLayer2Sessions } from '@/lib/wallet/session/drop-leftover-layer2-sessions'
import { awaitRailReconcilerIdle } from '@/lib/wallet/session/rail-reconciler'
import { commitActiveDashboardScope } from '@/lib/wallet/session/sync-active-dashboard-scopes'
import {
  getCommittedAccountId,
  getCommittedAddressType,
  getCommittedNetworkMode,
  useWalletStore,
} from '@/stores/walletStore'

/**
 * Wrap up and persist the outgoing wallet, then set the active wallet id
 * while the session stays unlocked. Lock is global and does not trigger on a
 * wallet change. The switch loads the target descriptor. The reconciler
 * restarts Arkade, Bark, and Lightning because the session remains unlocked.
 * Keyed dashboard maps from the previous scope stay in the store.
 *
 * Call before navigating to wallet UI after the user picks a different wallet.
 * This does not end the app-password session or send the user to the library.
 * Those steps belong to a user-facing lock (`lockAndPurgeSensitiveRuntimeState`).
 */
export async function prepareActiveWalletSwitch(walletId: number): Promise<void> {
  if (walletId === inFlightWalletSwitchTarget()) {
    return
  }

  const signal = startNetworkSwitch()
  const switchPromise = enqueueNetworkSwitch(() => runQueuedWalletSwitch(walletId, signal))
  trackWalletSwitch(switchPromise, walletId)
  return switchPromise
}

async function runQueuedWalletSwitch(
  walletId: number,
  signal: AbortSignal,
): Promise<void> {
  if (networkSwitchWasAborted(signal)) return

  await awaitInFlightWalletSecretsWrites()
  if (networkSwitchWasAborted(signal)) return

  const outgoing = readOutgoingWalletDescriptor()
  await wrapUpAndPersistOutgoingWalletForChange()
  if (networkSwitchWasAborted(signal)) return

  publishDestinationWalletLoading(walletId)
  useWalletStore.getState().setActiveWallet(walletId)
  try {
    await loadOnchainWalletForCommittedDescriptor(walletId, signal)
  } catch (loadError) {
    await restoreOutgoingWalletIfPresent(outgoing)
    throw loadError
  }
  if (networkSwitchWasAborted(signal)) {
    await restoreOutgoingWalletIfPresent(outgoing)
    return
  }
  commitActiveDashboardScope()
  await awaitRailReconcilerIdle()
  dropLeftoverLayer2Sessions()
}

function publishDestinationWalletLoading(walletId: number): void {
  publishOnchainLoadStarting({
    walletId,
    networkMode: getCommittedNetworkMode(),
    addressType: getCommittedAddressType(),
    accountId: getCommittedAccountId(),
  })
}

async function restoreOutgoingWalletIfPresent(
  outgoing: OutgoingWalletDescriptor | null,
): Promise<void> {
  if (outgoing == null) return
  await restoreOutgoingWalletAfterFailedLoad(outgoing)
}
