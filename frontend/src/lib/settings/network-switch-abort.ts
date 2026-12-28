import type { NetworkMode } from '@/stores/walletStore'

type TrackedNetworkSwitch = {
  targetNetwork: NetworkMode
  settled: Promise<void>
}

type TrackedWalletSwitch = {
  targetWalletId: number
  settled: Promise<void>
}

let activeNetworkSwitchController: AbortController | null = null
let networkSwitchChain: Promise<unknown> = Promise.resolve()
let activeNetworkSwitch: TrackedNetworkSwitch | null = null
let activeWalletSwitch: TrackedWalletSwitch | null = null

/** Abort any network or wallet switch still in progress and return the signal for the new one. */
export function startNetworkSwitch(): AbortSignal {
  activeNetworkSwitchController?.abort()
  const controller = new AbortController()
  activeNetworkSwitchController = controller
  return controller.signal
}

/** Abort an in-flight network or wallet switch without starting a replacement. */
export function abortInFlightNetworkOrWalletSwitch(): void {
  activeNetworkSwitchController?.abort()
}

/**
 * Run one network, address-type, or wallet switch at a time. The writer lock is
 * reentrant for every caller while it is held, so a newer switch would
 * otherwise load its wallet before the switch it replaced has persisted
 * that wallet.
 * Callers already inside a queued switch must not enqueue again.
 */
export function enqueueNetworkSwitch<T>(work: () => Promise<T>): Promise<T> {
  const switchTurn = networkSwitchChain.then(work, work)
  networkSwitchChain = switchTurn.then(
    () => undefined,
    () => undefined,
  )
  return switchTurn
}

/** True while a network switch enqueued by {@link trackNetworkSwitch} has not settled. */
export function isNetworkSwitchInFlight(): boolean {
  return activeNetworkSwitch != null
}

/** Network the tracked switch is loading, or null when no switch is running. */
export function inFlightNetworkSwitchTarget(): NetworkMode | null {
  return activeNetworkSwitch?.targetNetwork ?? null
}

/** Resolves once the tracked switch settles, whether it succeeded or not. */
export function awaitInFlightNetworkSwitch(): Promise<void> {
  return activeNetworkSwitch?.settled ?? Promise.resolve()
}

/**
 * Remember the switch the selector started, so choosing the committed network
 * can return to it and choosing its target again can be ignored.
 */
export function trackNetworkSwitch(
  switchPromise: Promise<unknown>,
  targetNetwork: NetworkMode,
): void {
  const settled = switchPromise.then(
    () => undefined,
    () => undefined,
  )
  const trackedSwitch = { targetNetwork, settled }
  activeNetworkSwitch = trackedSwitch
  void settled.then(() => {
    if (activeNetworkSwitch === trackedSwitch) activeNetworkSwitch = null
  })
}

/** True while a wallet switch tracked by {@link trackWalletSwitch} has not settled. */
export function isWalletSwitchInFlight(): boolean {
  return activeWalletSwitch != null
}

/** True while a network switch or a wallet switch has not settled. */
export function isNetworkOrWalletSwitchInFlight(): boolean {
  return isNetworkSwitchInFlight() || isWalletSwitchInFlight()
}

/** Wallet the tracked switch is loading, or null when no wallet switch is running. */
export function inFlightWalletSwitchTarget(): number | null {
  return activeWalletSwitch?.targetWalletId ?? null
}

/** True when this wallet is the one the in-flight switch is already loading. */
export function walletSwitchIsLoadingTarget(walletId: number): boolean {
  return inFlightWalletSwitchTarget() === walletId
}

/** Resolves once the tracked wallet switch settles, whether it succeeded or not. */
export function awaitInFlightWalletSwitch(): Promise<void> {
  return activeWalletSwitch?.settled ?? Promise.resolve()
}

/** Resolves once any tracked network or wallet switch has settled. */
export async function awaitInFlightNetworkOrWalletSwitch(): Promise<void> {
  await awaitInFlightWalletSwitch()
  await awaitInFlightNetworkSwitch()
}

/**
 * Remember the wallet switch that started, so choosing that same wallet again
 * can be ignored while it is still loading.
 */
export function trackWalletSwitch(
  switchPromise: Promise<unknown>,
  targetWalletId: number,
): void {
  const settled = switchPromise.then(
    () => undefined,
    () => undefined,
  )
  const trackedSwitch = { targetWalletId, settled }
  activeWalletSwitch = trackedSwitch
  void settled.then(() => {
    if (activeWalletSwitch === trackedSwitch) activeWalletSwitch = null
  })
}

export function resetNetworkSwitchQueueForTests(): void {
  networkSwitchChain = Promise.resolve()
  activeNetworkSwitch = null
  activeWalletSwitch = null
  activeNetworkSwitchController = null
}

export function networkSwitchWasAborted(signal?: AbortSignal): boolean {
  return signal?.aborted === true
}
