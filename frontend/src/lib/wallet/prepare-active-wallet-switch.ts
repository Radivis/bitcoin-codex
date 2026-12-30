import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import {
  enqueueNetworkSwitch,
  networkSwitchWasAborted,
  startNetworkSwitch,
  trackWalletSwitch,
  walletSwitchIsLoadingTarget,
} from '@/lib/settings/network-switch-abort'
import { publishOnchainLoadStarting } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { WalletUnlockRequiredError } from '@/lib/wallet/require-unlocked-wallet'
import { restoreNearZeroSecretsSessionForOperation } from '@/lib/wallet/restore-near-zero-secrets-session'
import { isWalletSecretsSessionActive } from '@/lib/wallet/wallet-secrets-session'
import { walletIsUnlockedOrSyncing } from '@/lib/wallet/wallet-unlocked-status'
import {
  loadOnchainWalletForCommittedDescriptor,
  outgoingWalletChangesetSaveWillRun,
  persistOutgoingOnchainChangesetForWalletChange,
  readOutgoingWalletDescriptor,
  restoreOutgoingWalletAfterFailedLoad,
  wrapUpOutgoingWalletForChange,
  type OutgoingWalletDescriptor,
} from '@/lib/wallet/outgoing-wallet-change'
import { dropLeftoverLayer2Sessions } from '@/lib/wallet/session/drop-leftover-layer2-sessions'
import { awaitRailReconcilerIdle } from '@/lib/wallet/session/rail-reconciler'
import { commitActiveDashboardScope } from '@/lib/wallet/session/sync-active-dashboard-scopes'
import {
  loadingTargetWalletMessage,
  savingPreviousWalletMessage,
  walletSwitchDisplayName,
  type WalletSwitchPhaseReporter,
} from '@/lib/wallet/wallet-switch-status-messages'
import { clearStaleUiAfterCommittedScopeSwitch } from '@/lib/navigation/scope-switch-redirect'
import { useDashboardStore } from '@/stores/dashboardStore'
import {
  getCommittedAccountId,
  getCommittedAddressType,
  getCommittedNetworkMode,
  useWalletStore,
} from '@/stores/walletStore'

export class NearZeroWalletSwitchRestoreError extends Error {
  constructor(message = 'Could not restore the wallet session. Try again.') {
    super(message)
    this.name = 'NearZeroWalletSwitchRestoreError'
  }
}

export async function ensureWalletSwitchCanStart(): Promise<void> {
  assertWalletSwitchOffered()
  await ensureSecretsSessionForWalletSwitch()
}

export type PrepareActiveWalletSwitchOptions = {
  signal?: AbortSignal
  onPhase?: WalletSwitchPhaseReporter
  destinationWalletName?: string
  outgoingWalletName?: string
}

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
export async function prepareActiveWalletSwitch(
  walletId: number,
  options: PrepareActiveWalletSwitchOptions = {},
): Promise<void> {
  if (walletSwitchIsLoadingTarget(walletId)) {
    return
  }

  await ensureWalletSwitchCanStart()

  const signal = options.signal ?? startNetworkSwitch()
  const destinationWalletName = walletSwitchDisplayName(options.destinationWalletName)
  useDashboardStore
    .getState()
    .beginWalletSwitchLoading(signal, destinationWalletName, getCommittedNetworkMode())
  const switchPromise = enqueueNetworkSwitch(() =>
    runQueuedWalletSwitch(walletId, signal, options),
  )
  trackWalletSwitch(switchPromise, walletId)
  try {
    await switchPromise
  } finally {
    useDashboardStore.getState().endDashboardSwitchLoading(signal)
  }
}

async function runQueuedWalletSwitch(
  walletId: number,
  signal: AbortSignal,
  options: PrepareActiveWalletSwitchOptions,
): Promise<void> {
  if (networkSwitchWasAborted(signal)) return

  await awaitInFlightWalletSecretsWrites()
  if (networkSwitchWasAborted(signal)) return

  const outgoing = readOutgoingWalletDescriptor()
  await wrapUpOutgoingWalletForChange()
  if (networkSwitchWasAborted(signal)) return

  if (outgoingWalletChangesetSaveWillRun()) {
    reportWalletSwitchPhase(
      signal,
      options.onPhase,
      savingPreviousWalletMessage(options.outgoingWalletName ?? ''),
    )
  }
  if (walletSwitchStoppedBecauseLocked()) return
  await persistOutgoingOnchainChangesetForWalletChange()
  if (networkSwitchWasAborted(signal)) return
  if (walletSwitchStoppedBecauseLocked()) return

  reportWalletSwitchPhase(
    signal,
    options.onPhase,
    loadingTargetWalletMessage(options.destinationWalletName ?? ''),
  )
  publishDestinationWalletLoading(walletId)
  useWalletStore.getState().setActiveWallet(walletId)
  try {
    await loadOnchainWalletForCommittedDescriptor(walletId, signal, {
      onPhase: (message) => reportWalletSwitchPhase(signal, options.onPhase, message),
      destinationWalletName: options.destinationWalletName,
    })
  } catch (loadError) {
    await restoreOutgoingWalletIfPresent(outgoing)
    throw loadError
  }
  if (await restoreOutgoingWalletIfAborted(signal, outgoing)) return
  commitActiveDashboardScope()
  await awaitRailReconcilerIdle()
  if (await restoreOutgoingWalletIfAborted(signal, outgoing)) return
  dropLeftoverLayer2Sessions()
  clearStaleUiAfterCommittedScopeSwitch()
}

async function ensureSecretsSessionForWalletSwitch(): Promise<void> {
  if (await isWalletSecretsSessionActive()) return

  const restored = await restoreNearZeroSecretsSessionForOperation()
  if (!restored || !(await isWalletSecretsSessionActive())) {
    throw new NearZeroWalletSwitchRestoreError()
  }
}

function assertWalletSwitchOffered(): void {
  if (walletIsUnlockedOrSyncing(useWalletStore.getState().walletStatus)) return
  throw new WalletUnlockRequiredError()
}

function walletSwitchStoppedBecauseLocked(): boolean {
  return !walletIsUnlockedOrSyncing(useWalletStore.getState().walletStatus)
}

function reportWalletSwitchPhase(
  signal: AbortSignal,
  onPhase: WalletSwitchPhaseReporter | undefined,
  message: string,
): void {
  if (networkSwitchWasAborted(signal)) return
  onPhase?.(message)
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
  startPostUnlockSync = true,
): Promise<void> {
  if (outgoing == null) return
  await restoreOutgoingWalletAfterFailedLoad(outgoing, { startPostUnlockSync })
}

async function restoreOutgoingWalletIfAborted(
  signal: AbortSignal,
  outgoing: OutgoingWalletDescriptor | null,
): Promise<boolean> {
  if (!networkSwitchWasAborted(signal)) return false
  await restoreOutgoingWalletIfPresent(outgoing, false)
  return true
}
