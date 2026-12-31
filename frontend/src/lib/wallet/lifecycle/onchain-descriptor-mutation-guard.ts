import { useCryptoStore } from '@/stores/cryptoStore'
import { useWalletStore } from '@/stores/walletStore'
import { isBadLocalChainRepairMessage } from '@/lib/shared/bad-local-chain-state-error'
import { isWalletAlreadyBorrowedError } from '@/lib/shared/wasm-crypto-error'
import type { OnchainSyncLifecycleSnapshot } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-types'
import {
  awaitOnchainLoadQuiescence,
  getOnchainLoadLifecycleSnapshot,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  awaitOnchainSaveQuiescence,
  getOnchainSaveLifecycleSnapshot,
} from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import {
  abortLoadedWalletScanForPersist,
  awaitOnchainSyncQuiescence,
  getOnchainSyncLifecycleSnapshot,
  isOnchainSyncInFlight,
} from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'

/** Thrown when a descriptor mutation cannot run safely (in-flight lifecycle or sync-error persist block). */
export class OnchainDescriptorMutationBlockedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OnchainDescriptorMutationBlockedError'
  }
}

/**
 * A snapshot with no scope is treated as applying to the loaded wallet.
 * A scope for another descriptor (for example a testnet scan left running
 * after Lab was loaded) must not block the wallet that is loaded now.
 */
function syncSnapshotAppliesToLoadedDescriptor(
  syncSnapshot: OnchainSyncLifecycleSnapshot,
): boolean {
  const scope = syncSnapshot.descriptorScope
  if (scope == null) return true
  const state = useWalletStore.getState()
  return (
    state.activeWalletId === scope.walletId &&
    state.networkMode === scope.networkMode &&
    state.addressType === scope.addressType &&
    state.accountId === scope.accountId
  )
}

function inFlightSyncBlocksDescriptorMutation(): boolean {
  const syncSnapshot = getOnchainSyncLifecycleSnapshot()
  return (
    syncSnapshot.syncPhase === 'syncing' &&
    syncSnapshotAppliesToLoadedDescriptor(syncSnapshot)
  )
}

function assertLoadAndSaveIdle(): void {
  const loadSnapshot = getOnchainLoadLifecycleSnapshot()
  if (loadSnapshot.loadPhase === 'loading') {
    throw new OnchainDescriptorMutationBlockedError(
      'On-chain wallet is still loading — try again in a moment.',
    )
  }

  const saveSnapshot = getOnchainSaveLifecycleSnapshot()
  if (saveSnapshot.savePhase === 'saving') {
    throw new OnchainDescriptorMutationBlockedError(
      'On-chain save is in progress — wait for it to finish.',
    )
  }
}

function assertNoInFlightOnchainLifecycle(): void {
  assertLoadAndSaveIdle()

  if (inFlightSyncBlocksDescriptorMutation()) {
    throw new OnchainDescriptorMutationBlockedError(
      'On-chain sync is in progress — wait for it to finish.',
    )
  }
}

function throwChangesetPersistenceBlocked(detail?: string): never {
  throw new OnchainDescriptorMutationBlockedError(
    detail
      ? `Cannot save wallet chain data while sync failed: ${detail}`
      : 'Cannot save wallet chain data while on-chain sync has failed — repair sync first.',
  )
}

function loadedDescriptorSyncErrorMessage(): string | null {
  const syncSnapshot = getOnchainSyncLifecycleSnapshot()
  if (
    syncSnapshot.syncPhase !== 'sync-error' ||
    !syncSnapshotAppliesToLoadedDescriptor(syncSnapshot)
  ) {
    return null
  }
  return syncSnapshot.errorMessage?.trim() || ''
}

function assertChangesetPersistenceAllowed(): void {
  const detail = loadedDescriptorSyncErrorMessage()
  if (detail == null) return
  throwChangesetPersistenceBlocked(detail || undefined)
}

/** True when outgoing descriptor save must be skipped (preserve last good persisted changeset). */
export function shouldSkipOutgoingDescriptorSaveOnSyncError(): boolean {
  const syncSnapshot = getOnchainSyncLifecycleSnapshot()
  return (
    syncSnapshot.syncPhase === 'sync-error' &&
    syncSnapshotAppliesToLoadedDescriptor(syncSnapshot)
  )
}

/**
 * Waits for in-flight on-chain load/sync/save work, then rejects if lifecycle is still busy.
 * A scan whose descriptor is no longer loaded does not block. Does not block on `sync-error`.
 * Does not terminate the crypto worker: an in-flight Esplora scan of the loaded wallet
 * is allowed to finish so changeset export still talks to the committed session.
 */
export async function awaitOnchainQuiescenceBeforeDescriptorMutation(): Promise<void> {
  await awaitOnchainLoadQuiescence()
  const syncSnapshot = getOnchainSyncLifecycleSnapshot()
  const foreignInFlightScan =
    syncSnapshot.syncPhase === 'syncing' &&
    !syncSnapshotAppliesToLoadedDescriptor(syncSnapshot)
  if (!foreignInFlightScan) {
    await awaitOnchainSyncQuiescence()
  }
  await awaitOnchainSaveQuiescence()
  assertNoInFlightOnchainLifecycle()
}

async function abortLoadedWalletScanIfPersistingDuringSync(): Promise<void> {
  if (!inFlightSyncBlocksDescriptorMutation()) return
  await abortLoadedWalletScanForPersist()
}

async function exportChangesetWithBorrowedRetry(
  assertAllowed: () => void,
): Promise<string> {
  try {
    return await useCryptoStore.getState().exportChangeset()
  } catch (exportError) {
    if (!isWalletAlreadyBorrowedError(exportError)) {
      throw exportError
    }
    await awaitOnchainSyncQuiescence()
    assertAllowed()
    return await useCryptoStore.getState().exportChangeset()
  }
}

async function exportChangesetAfterAbortingLoadedWalletScan(
  assertAllowed: () => void,
): Promise<string> {
  await awaitOnchainLoadQuiescence()
  await awaitOnchainSaveQuiescence()
  assertLoadAndSaveIdle()
  assertAllowed()
  await abortLoadedWalletScanIfPersistingDuringSync()
  return exportChangesetWithBorrowedRetry(assertAllowed)
}

/**
 * Export WASM changeset for persistence (switch outgoing save, send, new receive address).
 * Aborts an in-flight loaded-wallet scan instead of waiting for it. Still blocked
 * while load or save is in flight, and while `syncPhase === 'sync-error'`.
 */
export async function exportChangesetForPersistence(): Promise<string> {
  return exportChangesetAfterAbortingLoadedWalletScan(assertChangesetPersistenceAllowed)
}

/** Post-successful-sync save path only — bypasses sync-error guard. */
export async function exportChangesetForPersistenceBypass(): Promise<string> {
  return useCryptoStore.getState().exportChangeset()
}

function assertPostBroadcastPersistAllowedAfterSyncFailure(): void {
  const detail = loadedDescriptorSyncErrorMessage()
  if (detail == null) return
  if (!isBadLocalChainRepairMessage(detail)) return
  throwChangesetPersistenceBlocked(detail || undefined)
}

/**
 * Export after aborting an in-flight loaded-wallet scan, including after a failed
 * Esplora scan. Used when WASM already holds a mutation (broadcast spend) that
 * must be persisted. A BadLocalChainStateError sync failure still blocks the
 * write so a broken graph is not frozen into SQLite.
 */
export async function exportChangesetForPersistenceAfterSyncFailure(): Promise<string> {
  return exportChangesetAfterAbortingLoadedWalletScan(
    assertPostBroadcastPersistAllowedAfterSyncFailure,
  )
}

/**
 * Persist a newly revealed receive address. Aborts an in-flight Esplora scan of
 * the loaded wallet and does not wait for that scan. Sync-error still blocks
 * this write (LIFE-ONC-GUARD-02).
 */
export async function exportChangesetForReceiveAddressPersist(): Promise<string> {
  return exportChangesetAfterAbortingLoadedWalletScan(assertChangesetPersistenceAllowed)
}

/**
 * Changeset export for a network switch.
 * A scan still running in the crypto worker is left running. Export talks to
 * that same worker instead of terminating it.
 */
export async function exportChangesetForNetworkSwitch(): Promise<string> {
  const syncSnapshot = getOnchainSyncLifecycleSnapshot()
  const scanStillRunning =
    syncSnapshot.syncPhase === 'syncing' || isOnchainSyncInFlight()
  if (scanStillRunning) {
    return exportChangesetForPersistenceBypass()
  }
  return exportChangesetForPersistence()
}
