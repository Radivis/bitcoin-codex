import {
  getArkadeLoadLifecycleSnapshot,
  getLastArkadeLoadParams,
} from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { barkRailScopeKey } from '@/lib/wallet/lifecycle/bark-rail-types'
import { getBarkLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  getLastLightningLoadParams,
  getLightningLoadLifecycleSnapshot,
} from '@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator'
import { lightningRailScopeKey } from '@/lib/wallet/lifecycle/lightning-rail-types'
import { subscribeLockLifecycle } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { getOnchainLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import type { LoadLifecyclePhase } from '@/lib/wallet/lifecycle/rail-lifecycle-types'
import {
  desiredRailScopeKey,
  desiredRailScopes,
  type DesiredRailScope,
  type RailId,
} from '@/lib/wallet/session/desired-rail-scopes'
import {
  readWalletSessionContext,
  type WalletSessionContext,
} from '@/lib/wallet/session/wallet-session-context'
import { useFeatureStore } from '@/stores/featureStore'
import {
  useWalletStore,
  type AddressType,
  type NetworkMode,
} from '@/stores/walletStore'

export type RailDriver = {
  start: (desired: DesiredRailScope) => Promise<void>
  stop: () => Promise<void>
}

const RAIL_IDS: readonly RailId[] = ['onchain', 'lightning', 'arkade', 'bark']

type UnlockedIdentity = {
  walletId: number
  networkMode: NetworkMode
  addressType: AddressType
  accountId: number
}

function createIdleRailSlot(): RailSlot {
  return {
    runningKey: null,
    lastAppliedIdentity: null,
    applyInFlight: false,
    applyQueued: false,
  }
}

type RailSlot = {
  runningKey: string | null
  lastAppliedIdentity: UnlockedIdentity | null
  applyInFlight: boolean
  applyQueued: boolean
}

const UNDESIRED_RUNNING_RAIL_KEY_PREFIX = 'running:'

function loadPhaseAlreadyStarted(loadPhase: LoadLifecyclePhase): boolean {
  return loadPhase === 'loading' || loadPhase === 'loaded' || loadPhase === 'load-error'
}

function unlockedIdentityFromContext(
  context: WalletSessionContext,
): UnlockedIdentity | null {
  if (context.kind !== 'unlocked') return null
  return {
    walletId: context.walletId,
    networkMode: context.networkMode,
    addressType: context.addressType,
    accountId: context.accountId,
  }
}

function unlockedIdentitiesEqual(
  left: UnlockedIdentity | null,
  right: UnlockedIdentity | null,
): boolean {
  if (left == null || right == null) return left === right
  return (
    left.walletId === right.walletId &&
    left.networkMode === right.networkMode &&
    left.addressType === right.addressType &&
    left.accountId === right.accountId
  )
}

function desiredScopeForRail(
  desiredScopes: DesiredRailScope[],
  rail: RailId,
): DesiredRailScope | null {
  return desiredScopes.find((desired) => desired.rail === rail) ?? null
}

function lightningBecameDesiredAndIdle(
  rail: RailId,
  desired: DesiredRailScope | null,
  runningKey: string | null,
): desired is DesiredRailScope {
  return rail === 'lightning' && desired != null && runningKey == null
}

function lightningEmptyLoadMatchesDesired(desired: DesiredRailScope): boolean {
  if (desired.rail !== 'lightning') return false
  const snapshot = getLightningLoadLifecycleSnapshot()
  if (snapshot.loadPhase !== 'not-configured') return false
  const lastLoadParams = getLastLightningLoadParams()
  if (lastLoadParams == null) return false
  return (
    lastLoadParams.walletId === desired.scope.walletId &&
    lastLoadParams.networkMode === desired.scope.networkMode
  )
}

function arkadeSnapshotWalletId(): number | null {
  const snapshot = getArkadeLoadLifecycleSnapshot()
  return snapshot.railScope?.walletId ?? getLastArkadeLoadParams()?.walletId ?? null
}

function snapshotKeyIfRunningForDesired(
  rail: RailId,
  desired: DesiredRailScope,
): string | null {
  switch (desired.rail) {
    case 'onchain': {
      if (rail !== 'onchain') return null
      const snapshot = getOnchainLoadLifecycleSnapshot()
      if (!loadPhaseAlreadyStarted(snapshot.loadPhase) || snapshot.railScope == null) {
        return null
      }
      if (
        onchainRailDescriptorScopeKey(snapshot.railScope) !==
        onchainRailDescriptorScopeKey(desired.scope)
      ) {
        return null
      }
      return desiredRailScopeKey(desired)
    }
    case 'lightning': {
      if (rail !== 'lightning') return null
      if (lightningEmptyLoadMatchesDesired(desired)) {
        return desiredRailScopeKey(desired)
      }
      const snapshot = getLightningLoadLifecycleSnapshot()
      if (!loadPhaseAlreadyStarted(snapshot.loadPhase) || snapshot.railScope == null) {
        return null
      }
      if (lightningRailScopeKey(snapshot.railScope) !== lightningRailScopeKey(desired.scope)) {
        return null
      }
      return desiredRailScopeKey(desired)
    }
    case 'arkade': {
      if (rail !== 'arkade') return null
      const snapshot = getArkadeLoadLifecycleSnapshot()
      if (!loadPhaseAlreadyStarted(snapshot.loadPhase)) return null
      const snapshotNetworkMode = snapshot.railScope?.networkMode ?? snapshot.networkMode
      if (snapshotNetworkMode !== desired.scope.networkMode) return null
      if (arkadeSnapshotWalletId() !== desired.scope.walletId) return null
      return desiredRailScopeKey(desired)
    }
    case 'bark': {
      if (rail !== 'bark') return null
      const snapshot = getBarkLoadLifecycleSnapshot()
      if (!loadPhaseAlreadyStarted(snapshot.loadPhase) || snapshot.railScope == null) {
        return null
      }
      if (barkRailScopeKey(snapshot.railScope) !== barkRailScopeKey(desired.scope)) {
        return null
      }
      return desiredRailScopeKey(desired)
    }
  }
}

function snapshotShowsRailRunning(rail: RailId): boolean {
  switch (rail) {
    case 'onchain':
      return loadPhaseAlreadyStarted(getOnchainLoadLifecycleSnapshot().loadPhase)
    case 'lightning': {
      const snapshot = getLightningLoadLifecycleSnapshot()
      return (
        loadPhaseAlreadyStarted(snapshot.loadPhase) ||
        (snapshot.loadPhase === 'not-configured' && getLastLightningLoadParams() != null)
      )
    }
    case 'arkade':
      return loadPhaseAlreadyStarted(getArkadeLoadLifecycleSnapshot().loadPhase)
    case 'bark':
      return loadPhaseAlreadyStarted(getBarkLoadLifecycleSnapshot().loadPhase)
  }
}

export function startRailReconciler(
  drivers: Record<RailId, RailDriver>,
): () => void {
  const slots: Record<RailId, RailSlot> = {
    onchain: createIdleRailSlot(),
    lightning: createIdleRailSlot(),
    arkade: createIdleRailSlot(),
    bark: createIdleRailSlot(),
  }
  let stopped = false

  function adoptRunningKeyFromSnapshot(
    rail: RailId,
    desired: DesiredRailScope | null,
  ): void {
    const slot = slots[rail]
    if (desired != null) {
      const snapshotKey = snapshotKeyIfRunningForDesired(rail, desired)
      if (snapshotKey != null) {
        slot.runningKey = snapshotKey
      }
      return
    }
    if (slot.runningKey == null && snapshotShowsRailRunning(rail)) {
      slot.runningKey = `${UNDESIRED_RUNNING_RAIL_KEY_PREFIX}${rail}`
    }
  }

  async function applyLatestRailState(rail: RailId): Promise<void> {
    const context = readWalletSessionContext()
    const nextIdentity = unlockedIdentityFromContext(context)
    const slot = slots[rail]

    if (nextIdentity == null) {
      slot.runningKey = null
      slot.lastAppliedIdentity = null
      return
    }

    const desiredScopes = desiredRailScopes(context)
    const desired = desiredScopeForRail(desiredScopes, rail)
    const identityUnchanged = unlockedIdentitiesEqual(
      slot.lastAppliedIdentity,
      nextIdentity,
    )
    const identityJustUnlocked = slot.lastAppliedIdentity == null

    if (!identityJustUnlocked && !identityUnchanged) {
      await applyUnlockedIdentityChange(rail, desired, nextIdentity)
      return
    }

    adoptRunningKeyFromSnapshot(rail, desired)
    slot.lastAppliedIdentity = nextIdentity

    if (desired != null) {
      await startDesiredRailIfNeeded(rail, desired)
      return
    }

    await stopRunningRailIfNeeded(rail)
  }

  async function applyUnlockedIdentityChange(
    rail: RailId,
    desired: DesiredRailScope | null,
    nextIdentity: UnlockedIdentity,
  ): Promise<void> {
    const slot = slots[rail]
    adoptRunningKeyFromSnapshot(rail, desired)
    slot.lastAppliedIdentity = nextIdentity
    if (!lightningBecameDesiredAndIdle(rail, desired, slot.runningKey)) {
      return
    }
    await startDesiredRail(rail, desired)
  }

  async function startDesiredRailIfNeeded(
    rail: RailId,
    desired: DesiredRailScope,
  ): Promise<void> {
    const slot = slots[rail]
    const desiredKey = desiredRailScopeKey(desired)
    if (slot.runningKey === desiredKey) return
    if (slot.runningKey != null && slot.runningKey !== desiredKey) {
      // Network, wallet, and descriptor changes stay with the existing handlers.
      return
    }
    await startDesiredRail(rail, desired)
  }

  async function startDesiredRail(
    rail: RailId,
    desired: DesiredRailScope,
  ): Promise<void> {
    try {
      await drivers[rail].start(desired)
    } catch {
      // Load errors stay with the rail lifecycle. Record the rail as running.
    }
    if (stopped) return
    const context = readWalletSessionContext()
    const identity = unlockedIdentityFromContext(context)
    if (
      identity == null ||
      !unlockedIdentitiesEqual(identity, slots[rail].lastAppliedIdentity)
    ) {
      return
    }
    slots[rail].runningKey = desiredRailScopeKey(desired)
  }

  async function stopRunningRailIfNeeded(rail: RailId): Promise<void> {
    const slot = slots[rail]
    if (slot.runningKey == null) return
    try {
      await drivers[rail].stop()
    } catch {
      return
    }
    slot.runningKey = null
  }

  function scheduleRail(rail: RailId): void {
    const slot = slots[rail]
    slot.applyQueued = true
    if (slot.applyInFlight) return
    slot.applyInFlight = true
    void (async () => {
      try {
        while (slot.applyQueued && !stopped) {
          slot.applyQueued = false
          try {
            await applyLatestRailState(rail)
          } catch {
            // Unexpected apply failures stay with the next store or lock event.
          }
        }
      } finally {
        slot.applyInFlight = false
        if (slot.applyQueued && !stopped) {
          scheduleRail(rail)
        }
      }
    })()
  }

  function reconcileAllRails(): void {
    if (stopped) return
    for (const rail of RAIL_IDS) {
      scheduleRail(rail)
    }
  }

  reconcileAllRails()
  const unsubscribeWallet = useWalletStore.subscribe(reconcileAllRails)
  const unsubscribeFeatures = useFeatureStore.subscribe(reconcileAllRails)
  const unsubscribeLock = subscribeLockLifecycle(() => {
    reconcileAllRails()
  })

  return () => {
    stopped = true
    unsubscribeWallet()
    unsubscribeFeatures()
    unsubscribeLock()
  }
}
