import { settleBarkEmergencyExitAfterSync } from '@/lib/bark/bark-emergency-exit-after-sync'
import { barkSyncErrorMessageWithServerNotice } from '@/lib/bark/bark-server-notice'
import { useBarkExitChainNoticeStore } from '@/lib/bark/bark-exit-seizure-notice'
import { getBarkWorker } from '@/workers/bark-factory'
import { isBarkActiveForNetworkMode } from '@/lib/bark/bark-utils'
import type { BarkNextRefreshObservation } from '@/lib/bark/bark-next-refresh-hint'
import type { BarkRefreshStatus } from '@/lib/bark/bark-refresh-status'
import type { BarkSyncResult } from '@/workers/bark-api'
import type { NetworkMode } from '@/stores/walletStore'
import {
  barkRailScopesEqual,
  type BarkRailScope,
} from '@/lib/wallet/lifecycle/bark-rail-types'
import { getBarkLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import { getActiveBarkDashboardScope } from '@/lib/wallet/session/active-dashboard-scopes'
import type { LockLifecyclePhase } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import type { SyncLifecyclePhase } from '@/lib/wallet/lifecycle/rail-lifecycle-types'
import { shouldSkipRailLifecycleResetForLockPhase } from '@/lib/wallet/lifecycle/rail-lifecycle-lock-phase'
import { createInFlightLifecycleTracker } from '@/lib/wallet/lifecycle/lifecycle-in-flight-tracker'
import { createSyncTeardownAwait } from '@/lib/shared/sync-teardown-await'

class BarkSyncTornDownError extends Error {
  constructor() {
    super('Bark sync stopped because the session was torn down')
    this.name = 'BarkSyncTornDownError'
  }
}

function isBarkSyncTornDownError(error: unknown): error is BarkSyncTornDownError {
  return error instanceof BarkSyncTornDownError
}

const barkSyncTeardown = createSyncTeardownAwait(
  () => new BarkSyncTornDownError(),
  isBarkSyncTornDownError,
)

const abandonBarkSyncAwaitOnTeardown = barkSyncTeardown.abortAwaits
const awaitUnlessBarkSyncIsTornDown = barkSyncTeardown.awaitUnlessTornDown

export type BarkSyncLifecycleSnapshot = {
  syncPhase: SyncLifecyclePhase
  networkMode: NetworkMode | null
  railScope: import('@/lib/wallet/lifecycle/bark-rail-types').BarkRailScope | null
  errorMessage: string | null
  /** Spendable sats from the last successful sync in this unlocked session. */
  spendableSats: number | null
  /** Locked sats from that same balance read. Failed syncs keep the last figure. */
  lockedSats: number | null
  /** Exiting sats from that same balance read. Failed syncs keep the last figure. */
  exitingSats: number | null
  lastSuccessfulSyncAt: string | null
  refreshStatus: BarkRefreshStatus
  /** Next refresh period from the last successful sync of this session. Failed syncs keep it. */
  nextRefresh: BarkNextRefreshObservation | null
}

export type BarkSyncParams = {
  walletId: number
  networkMode: NetworkMode
  /** When false, sync errors stay on the snapshot and do not reject. */
  throwOnError?: boolean
  /**
   * When false, skip exit progress and pending-claim reconciliation.
   * A claim uses this so a just-broadcast transaction is not treated as gone
   * before the app Esplora has indexed it.
   */
  settleExits?: boolean
}

function idleBarkSyncSnapshot(): BarkSyncLifecycleSnapshot {
  return {
    syncPhase: 'not-configured',
    networkMode: null,
    railScope: null,
    errorMessage: null,
    spendableSats: null,
    lockedSats: null,
    exitingSats: null,
    lastSuccessfulSyncAt: null,
    refreshStatus: 'idle',
    nextRefresh: null,
  }
}

function observeNextRefresh(synced: BarkSyncResult): BarkNextRefreshObservation | null {
  if (synced.nextRefresh == null) return null
  return { ...synced.nextRefresh, observedAt: synced.lastSuccessfulSyncAt }
}

let snapshot: BarkSyncLifecycleSnapshot = idleBarkSyncSnapshot()
const barkSyncSnapshotsByScope: Record<string, BarkSyncLifecycleSnapshot> = {}
let sessionGeneration = 0
const listeners = new Set<(next: BarkSyncLifecycleSnapshot) => void>()
const inFlightSyncTracker = createInFlightLifecycleTracker()

function notifyListeners(): void {
  const current = getBarkSyncLifecycleSnapshot()
  for (const listener of listeners) {
    listener(current)
  }
}

function setSnapshot(next: BarkSyncLifecycleSnapshot): void {
  snapshot = next
  if (next.railScope != null) {
    barkSyncSnapshotsByScope[`${next.railScope.walletId}:${next.railScope.networkMode}`] = next
  }
  notifyListeners()
}

function bumpSessionGeneration(): void {
  sessionGeneration += 1
}

export function getBarkSyncLifecycleSnapshot(
  scope?: { walletId: number; networkMode: NetworkMode },
): BarkSyncLifecycleSnapshot {
  if (scope != null) {
    return {
      ...(barkSyncSnapshotsByScope[`${scope.walletId}:${scope.networkMode}`] ??
        idleBarkSyncSnapshot()),
    }
  }
  const activeBarkScope = getActiveBarkDashboardScope()
  if (activeBarkScope != null) {
    return {
      ...(barkSyncSnapshotsByScope[
        `${activeBarkScope.walletId}:${activeBarkScope.networkMode}`
      ] ?? idleBarkSyncSnapshot()),
    }
  }
  return { ...snapshot }
}

export function subscribeBarkSyncLifecycle(
  listener: (next: BarkSyncLifecycleSnapshot) => void,
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function awaitBarkSyncQuiescence(): Promise<void> {
  await inFlightSyncTracker.awaitQuiescence()
}

/**
 * Clears Bark sync state after the worker is gone or the rail is inactive.
 * Aborts in-flight RPC waits. Hiding a balance does not: that sync still finishes.
 */
export function forceResetBarkSyncLifecycleForTeardown(): void {
  abandonBarkSyncAwaitOnTeardown()
  bumpSessionGeneration()
  inFlightSyncTracker.clearCurrent()
  useBarkExitChainNoticeStore.getState().hideNotice()
  for (const scopeKey of Object.keys(barkSyncSnapshotsByScope)) {
    delete barkSyncSnapshotsByScope[scopeKey]
  }
  setSnapshot(idleBarkSyncSnapshot())
}

/** Drops a previous wallet's Bark balance when the app locks or switches wallets. */
export function syncBarkSyncLifecycleWithLockPhase(lockPhase: LockLifecyclePhase): void {
  if (
    shouldSkipRailLifecycleResetForLockPhase(
      lockPhase,
      inFlightSyncTracker.getCurrent() != null,
    )
  ) {
    return
  }
  forceResetBarkSyncLifecycleForTeardown()
}

/** Drops any spendable figure from a previous session before the new open finishes. */
export function prepareBarkSyncForSessionOpen(networkMode: NetworkMode): void {
  bumpSessionGeneration()
  inFlightSyncTracker.clearCurrent()
  useBarkExitChainNoticeStore.getState().hideNotice()
  setSnapshot({
    syncPhase: 'not-syncing',
    networkMode,
    railScope: snapshot.railScope,
    errorMessage: null,
    spendableSats: null,
    lockedSats: null,
    exitingSats: null,
    lastSuccessfulSyncAt: null,
    refreshStatus: 'idle',
    nextRefresh: null,
  })
}

/** Shows the encrypted timestamp before this session's sync completes. Does not invent a balance. */
export function rememberBarkPersistedSyncTime(lastSuccessfulSyncAt: string | null): void {
  const current = getBarkSyncLifecycleSnapshot()
  setSnapshot({ ...current, lastSuccessfulSyncAt })
}

function syncKey(params: BarkSyncParams): string {
  return `${params.walletId}:${params.networkMode}`
}

export async function orchestrateBarkSync(params: BarkSyncParams): Promise<void> {
  const throwOnError = params.throwOnError ?? true

  if (!isBarkActiveForNetworkMode(params.networkMode)) {
    forceResetBarkSyncLifecycleForTeardown()
    if (throwOnError) {
      throw new Error('Bark is not active')
    }
    return
  }

  const loadSnapshot = getBarkLoadLifecycleSnapshot()
  if (
    loadSnapshot.loadPhase !== 'loaded' ||
    !barkRailScopesEqual(loadSnapshot.railScope, {
      walletId: params.walletId,
      networkMode: params.networkMode,
    })
  ) {
    if (throwOnError) {
      throw new Error('Bark session is not open')
    }
    return
  }

  const key = syncKey(params)
  const currentWork = inFlightSyncTracker.getCurrent()
  if (currentWork?.key === key) {
    if (throwOnError) {
      await currentWork.promise
    } else {
      void currentWork.promise.catch(() => {
        // The in-flight sync already recorded its snapshot.
      })
    }
    return
  }

  const generation = sessionGeneration
  const teardownSignal = barkSyncTeardown.signal()
  await inFlightSyncTracker.begin(key, async () => {
    if (generation !== sessionGeneration || teardownSignal.aborted) {
      return
    }
    const previous = getBarkSyncLifecycleSnapshot({
      walletId: params.walletId,
      networkMode: params.networkMode,
    })
    const operationScope = {
      walletId: params.walletId,
      networkMode: params.networkMode as import('@/lib/wallet/wallet-domain-types').BarkRailNetwork,
    }
    setSnapshot({
      syncPhase: 'syncing',
      networkMode: params.networkMode,
      railScope: operationScope,
      errorMessage: null,
      spendableSats: previous.spendableSats,
      lockedSats: previous.lockedSats,
      exitingSats: previous.exitingSats,
      lastSuccessfulSyncAt: previous.lastSuccessfulSyncAt,
      refreshStatus: previous.refreshStatus,
      nextRefresh: previous.nextRefresh,
    })
    try {
      const worker = getBarkWorker()
      const synced = await awaitUnlessBarkSyncIsTornDown(worker.sync(), teardownSignal)
      if (generation !== sessionGeneration || teardownSignal.aborted) {
        return
      }
      useBarkExitChainNoticeStore
        .getState()
        .showNotice(params.walletId, params.networkMode, synced.exitNodeSweepVtxoItems ?? [])
      const balance = await awaitUnlessBarkSyncIsTornDown(
        worker.readSpendableBalance(),
        teardownSignal,
      )
      if (generation !== sessionGeneration || teardownSignal.aborted) {
        return
      }
      setSnapshot({
        syncPhase: 'not-syncing',
        networkMode: params.networkMode,
        railScope: operationScope,
        errorMessage: null,
        spendableSats: balance.spendableSats,
        lockedSats: balance.lockedSats,
        exitingSats: balance.exitingSats,
        lastSuccessfulSyncAt: synced.lastSuccessfulSyncAt,
        refreshStatus: synced.refreshStatus ?? 'idle',
        nextRefresh: observeNextRefresh(synced),
      })
      if (generation !== sessionGeneration || teardownSignal.aborted || params.settleExits === false) {
        return
      }
      try {
        await awaitUnlessBarkSyncIsTornDown(
          settleBarkEmergencyExitAfterSync(params.networkMode),
          teardownSignal,
        )
      } catch (settleError) {
        if (isBarkSyncTornDownError(settleError)) {
          return
        }
        // The stamp stays. The next sync tries exit progress again.
      }
    } catch (error) {
      if (isBarkSyncTornDownError(error) || generation !== sessionGeneration) {
        return
      }
      const kept = getBarkSyncLifecycleSnapshot({
        walletId: params.walletId,
        networkMode: params.networkMode,
      })
      const errorMessage = await barkSyncErrorMessageWithServerNotice(params.networkMode, error)
      setSnapshot({
        syncPhase: 'sync-error',
        networkMode: params.networkMode,
        railScope: operationScope,
        errorMessage,
        spendableSats: kept.spendableSats,
        lockedSats: kept.lockedSats,
        exitingSats: kept.exitingSats,
        lastSuccessfulSyncAt: kept.lastSuccessfulSyncAt,
        refreshStatus: kept.refreshStatus,
        nextRefresh: kept.nextRefresh,
      })
      if (throwOnError) {
        throw error
      }
    }
  })
}

/** Fire-and-forget sync after a successful open. Does not block unlock. */
export function orchestrateBarkPostLoadSync(params: {
  walletId: number
  networkMode: NetworkMode
}): void {
  void orchestrateBarkSync({
    walletId: params.walletId,
    networkMode: params.networkMode,
    throwOnError: false,
  }).catch(() => {
    // orchestrateBarkSync records the error on the snapshot when throwOnError is false.
  })
}

/** Replaces the shown spendable amount after a send that already synced. */
export function recordBarkSpendableAfterSend(
  result: {
    spendableSats: number
    lastSuccessfulSyncAt: string
  },
  operationScope: BarkRailScope,
): void {
  const current = getBarkSyncLifecycleSnapshot(operationScope)
  setSnapshot({
    syncPhase: 'not-syncing',
    networkMode: operationScope.networkMode,
    railScope: operationScope,
    errorMessage: null,
    spendableSats: result.spendableSats,
    lockedSats: current.lockedSats,
    exitingSats: current.exitingSats,
    lastSuccessfulSyncAt: result.lastSuccessfulSyncAt,
    refreshStatus: current.refreshStatus,
    nextRefresh: current.nextRefresh,
  })
}

/**
 * Records the post-send balance only after `send` resolves.
 * A rejection leaves the shown spendable amount unchanged.
 */
export async function commitBarkArkoorSend<T extends {
  spendableSats: number
  lastSuccessfulSyncAt: string
}>(send: () => Promise<T>): Promise<T> {
  const operationScope = getBarkSyncLifecycleSnapshot().railScope
  const result = await send()
  if (operationScope != null) {
    recordBarkSpendableAfterSend(result, operationScope)
  }
  return result
}

/** @internal Test-only reset */
export function resetBarkSyncLifecycleStateForTests(): void {
  abandonBarkSyncAwaitOnTeardown()
  snapshot = idleBarkSyncSnapshot()
  for (const scopeKey of Object.keys(barkSyncSnapshotsByScope)) {
    delete barkSyncSnapshotsByScope[scopeKey]
  }
  sessionGeneration = 0
  inFlightSyncTracker.clearCurrent()
  listeners.clear()
}

/** @internal Test-only snapshot replacement */
export function replaceBarkSyncLifecycleSnapshotForTests(
  next: BarkSyncLifecycleSnapshot,
): void {
  setSnapshot(next)
}
