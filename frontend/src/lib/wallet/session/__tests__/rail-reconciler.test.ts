import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useFeatureStore } from '@/stores/featureStore'
import type { LockLifecycleSnapshot } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import type { OnchainLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-types'
import type { LightningLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/lightning-load-lifecycle-types'
import type { ArkadeLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-types'
import type { BarkLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/bark-load-lifecycle-types'
import {
  desiredRailScopeKey,
  type DesiredRailScope,
  type RailId,
} from '@/lib/wallet/session/desired-rail-scopes'
import {
  startRailReconciler,
  type RailDriver,
} from '@/lib/wallet/session/rail-reconciler'

const ACTIVE_WALLET_ID = 7

const lockSnapshot: LockLifecycleSnapshot = {
  phase: 'unlocked',
  operation: 'none',
}

const lockListeners = new Set<(next: LockLifecycleSnapshot) => void>()

const onchainLoadSnapshot: OnchainLoadLifecycleSnapshot = {
  loadPhase: 'loaded',
  networkMode: 'signet',
  railScope: {
    walletId: ACTIVE_WALLET_ID,
    networkMode: 'signet',
    addressType: AddressType.Taproot,
    accountId: 0,
  },
  errorMessage: null,
}

const lightningLoadSnapshot: LightningLoadLifecycleSnapshot = {
  loadPhase: 'not-configured',
  networkMode: null,
  railScope: null,
  errorMessage: null,
}

const arkadeLoadSnapshot: ArkadeLoadLifecycleSnapshot = {
  loadPhase: 'not-configured',
  networkMode: null,
  railScope: null,
  errorMessage: null,
}

const barkLoadSnapshot: BarkLoadLifecycleSnapshot = {
  loadPhase: 'not-configured',
  networkMode: null,
  railScope: null,
  errorMessage: null,
  receiveKeyIndex: null,
}

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', () => ({
  getLockLifecycleSnapshot: () => lockSnapshot,
  subscribeLockLifecycle: (listener: (next: LockLifecycleSnapshot) => void) => {
    lockListeners.add(listener)
    return () => {
      lockListeners.delete(listener)
    }
  },
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  getOnchainLoadLifecycleSnapshot: () => onchainLoadSnapshot,
}))

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  getLightningLoadLifecycleSnapshot: () => lightningLoadSnapshot,
}))

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  getArkadeLoadLifecycleSnapshot: () => arkadeLoadSnapshot,
}))

vi.mock('@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator', () => ({
  getBarkLoadLifecycleSnapshot: () => barkLoadSnapshot,
}))

type FakeDriver = RailDriver & {
  start: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
}

function createFakeDriver(): FakeDriver {
  return {
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
  }
}

function createFakeDrivers(): Record<RailId, FakeDriver> {
  const drivers = {
    onchain: createFakeDriver(),
    lightning: createFakeDriver(),
    arkade: createFakeDriver(),
    bark: createFakeDriver(),
  }
  drivers.lightning.stop.mockImplementation(async () => {
    lightningLoadSnapshot.loadPhase = 'not-configured'
    lightningLoadSnapshot.networkMode = null
    lightningLoadSnapshot.railScope = null
    lightningLoadSnapshot.errorMessage = null
  })
  drivers.arkade.stop.mockImplementation(async () => {
    arkadeLoadSnapshot.loadPhase = 'not-configured'
    arkadeLoadSnapshot.networkMode = null
    arkadeLoadSnapshot.railScope = null
    arkadeLoadSnapshot.errorMessage = null
  })
  drivers.bark.stop.mockImplementation(async () => {
    barkLoadSnapshot.loadPhase = 'not-configured'
    barkLoadSnapshot.networkMode = null
    barkLoadSnapshot.railScope = null
    barkLoadSnapshot.errorMessage = null
    barkLoadSnapshot.receiveKeyIndex = null
  })
  return drivers
}

function setLockPhase(phase: LockLifecycleSnapshot['phase']): void {
  lockSnapshot.phase = phase
  const next = { ...lockSnapshot }
  for (const listener of lockListeners) {
    listener(next)
  }
}

function resetLoadSnapshots(): void {
  onchainLoadSnapshot.loadPhase = 'loaded'
  onchainLoadSnapshot.networkMode = 'signet'
  onchainLoadSnapshot.railScope = {
    walletId: ACTIVE_WALLET_ID,
    networkMode: 'signet',
    addressType: AddressType.Taproot,
    accountId: 0,
  }
  onchainLoadSnapshot.errorMessage = null

  lightningLoadSnapshot.loadPhase = 'not-configured'
  lightningLoadSnapshot.networkMode = null
  lightningLoadSnapshot.railScope = null
  lightningLoadSnapshot.errorMessage = null

  arkadeLoadSnapshot.loadPhase = 'not-configured'
  arkadeLoadSnapshot.networkMode = null
  arkadeLoadSnapshot.railScope = null
  arkadeLoadSnapshot.errorMessage = null

  barkLoadSnapshot.loadPhase = 'not-configured'
  barkLoadSnapshot.networkMode = null
  barkLoadSnapshot.railScope = null
  barkLoadSnapshot.errorMessage = null
  barkLoadSnapshot.receiveKeyIndex = null
}

function markLightningLoaded(): void {
  lightningLoadSnapshot.loadPhase = 'loaded'
  lightningLoadSnapshot.networkMode = 'signet'
  lightningLoadSnapshot.railScope = {
    walletId: ACTIVE_WALLET_ID,
    networkMode: 'signet',
  }
}

function lightningDesiredScope(): DesiredRailScope {
  return {
    rail: 'lightning',
    scope: { walletId: ACTIVE_WALLET_ID, networkMode: 'signet' },
  }
}

async function flushReconcile(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('startRailReconciler', () => {
  let stopReconciler: (() => void) | undefined
  let drivers: Record<RailId, FakeDriver>

  beforeEach(() => {
    lockSnapshot.phase = 'unlocked'
    lockSnapshot.operation = 'none'
    lockListeners.clear()
    resetLoadSnapshots()
    useWalletStore.setState({
      activeWalletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      walletStatus: 'unlocked',
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    useFeatureStore.setState({
      isLightningEnabled: false,
      isArkadeEnabled: false,
      isBarkEnabled: false,
      isMainnetAccessEnabled: false,
    })
    drivers = createFakeDrivers()
  })

  afterEach(() => {
    stopReconciler?.()
    stopReconciler = undefined
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  function start(): void {
    stopReconciler = startRailReconciler(drivers)
  }

  it('starts a desired rail that is not running while unlocked', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    start()
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledWith(lightningDesiredScope())
    expect(drivers.onchain.start).not.toHaveBeenCalled()
  })

  it('does not start on mount when the rail is already loaded for the same scope', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    expect(drivers.lightning.start).not.toHaveBeenCalled()
  })

  it('starts Lightning when it becomes activated while unlocked', async () => {
    start()
    await flushReconcile()
    expect(drivers.lightning.start).not.toHaveBeenCalled()

    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledWith(lightningDesiredScope())
  })

  it('does not start when the wallet is locked', async () => {
    lockSnapshot.phase = 'locked'
    useWalletStore.setState({ walletStatus: 'locked' })
    start()
    await flushReconcile()

    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()

    expect(drivers.lightning.start).not.toHaveBeenCalled()
  })

  it('does not start Lightning when the network does not support Lightning', async () => {
    useWalletStore.setState({
      networkMode: 'lab',
      loadedDescriptorWallet: {
        networkMode: 'lab',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    onchainLoadSnapshot.networkMode = 'lab'
    onchainLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'lab',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    start()
    await flushReconcile()

    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()

    expect(drivers.lightning.start).not.toHaveBeenCalled()
  })

  it('does not start again without a new activation', async () => {
    start()
    await flushReconcile()

    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()
    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
  })

  it('starts again after the rail is deactivated and activated once more', async () => {
    start()
    await flushReconcile()

    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()
    useFeatureStore.setState({ isLightningEnabled: false })
    await flushReconcile()
    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()

    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledTimes(2)
  })

  it('stops a running rail when the feature is turned off while unlocked', async () => {
    useFeatureStore.setState({ isArkadeEnabled: true })
    arkadeLoadSnapshot.loadPhase = 'loaded'
    arkadeLoadSnapshot.networkMode = 'signet'
    arkadeLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
      arkadeAccountId: 'acct-1',
    }
    start()
    await flushReconcile()
    expect(drivers.arkade.start).not.toHaveBeenCalled()

    useFeatureStore.setState({ isArkadeEnabled: false })
    await flushReconcile()

    expect(drivers.arkade.stop).toHaveBeenCalledTimes(1)
  })

  it('lock does not call driver stop', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    setLockPhase('locking')
    await flushReconcile()
    setLockPhase('locked')
    useWalletStore.setState({ walletStatus: 'locked' })
    await flushReconcile()

    expect(drivers.lightning.stop).not.toHaveBeenCalled()
    expect(drivers.onchain.stop).not.toHaveBeenCalled()
  })

  it('network identity change does not restart rails', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    useWalletStore.setState({
      networkMode: 'testnet',
      loadedDescriptorWallet: {
        networkMode: 'testnet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    await flushReconcile()

    expect(drivers.lightning.stop).not.toHaveBeenCalled()
    expect(drivers.lightning.start).not.toHaveBeenCalled()
    expect(drivers.onchain.stop).not.toHaveBeenCalled()
    expect(drivers.onchain.start).not.toHaveBeenCalled()
  })

  it('wallet identity change does not restart rails', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    useWalletStore.setState({ activeWalletId: 8 })
    await flushReconcile()

    expect(drivers.lightning.stop).not.toHaveBeenCalled()
    expect(drivers.lightning.start).not.toHaveBeenCalled()
  })

  it('late feature hydration starts optional rails that unlock skipped', async () => {
    start()
    await flushReconcile()
    expect(drivers.lightning.start).not.toHaveBeenCalled()
    expect(drivers.arkade.start).not.toHaveBeenCalled()
    expect(drivers.bark.start).not.toHaveBeenCalled()

    useFeatureStore.setState({
      isLightningEnabled: true,
      isArkadeEnabled: true,
      isBarkEnabled: true,
    })
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.arkade.start).toHaveBeenCalledTimes(1)
    expect(drivers.bark.start).toHaveBeenCalledTimes(1)
  })

  it('already loading for the same scope does not double-start', async () => {
    lightningLoadSnapshot.loadPhase = 'loading'
    lightningLoadSnapshot.networkMode = 'signet'
    lightningLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
    }
    useFeatureStore.setState({ isLightningEnabled: true })
    start()
    await flushReconcile()

    expect(drivers.lightning.start).not.toHaveBeenCalled()
  })

  it('start error is recorded as running and is not retried', async () => {
    drivers.lightning.start.mockRejectedValueOnce(new Error('lightning load failed'))
    start()
    await flushReconcile()

    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)

    useFeatureStore.setState({ isPeriodicSyncEnabled: true })
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(desiredRailScopeKey(lightningDesiredScope())).toBe(
      `lightning:${ACTIVE_WALLET_ID}:signet`,
    )
  })

  it('serializes start and stop per rail', async () => {
    let releaseStart: (() => void) | undefined
    drivers.lightning.start.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseStart = resolve
        }),
    )
    start()
    await flushReconcile()

    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()
    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)

    useFeatureStore.setState({ isLightningEnabled: false })
    await flushReconcile()
    expect(drivers.lightning.stop).not.toHaveBeenCalled()

    releaseStart?.()
    await flushReconcile()
    await flushReconcile()

    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)
  })

  it('latest desired state wins while a rail operation is in flight', async () => {
    let releaseStart: (() => void) | undefined
    drivers.lightning.start.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseStart = resolve
        }),
    )
    start()
    await flushReconcile()

    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()
    useFeatureStore.setState({ isLightningEnabled: false })
    await flushReconcile()
    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()

    expect(drivers.lightning.stop).not.toHaveBeenCalled()
    releaseStart?.()
    await flushReconcile()
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.stop).not.toHaveBeenCalled()
  })

  it('stop wrap-up completes before a later start of the same rail', async () => {
    let releaseStop: (() => void) | undefined
    drivers.lightning.stop.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseStop = resolve
        }),
    )
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    useFeatureStore.setState({ isLightningEnabled: false })
    await flushReconcile()
    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)

    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()
    expect(drivers.lightning.start).not.toHaveBeenCalled()

    lightningLoadSnapshot.loadPhase = 'not-configured'
    lightningLoadSnapshot.networkMode = null
    lightningLoadSnapshot.railScope = null
    releaseStop?.()
    await flushReconcile()
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
  })

  it('feature off then on while stop is in flight starts once after wrap-up', async () => {
    let releaseStop: (() => void) | undefined
    drivers.lightning.stop.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseStop = resolve
        }),
    )
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    useFeatureStore.setState({ isLightningEnabled: false })
    await flushReconcile()
    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()
    useFeatureStore.setState({ isLightningEnabled: false })
    await flushReconcile()
    useFeatureStore.setState({ isLightningEnabled: true })
    await flushReconcile()

    expect(drivers.lightning.start).not.toHaveBeenCalled()
    lightningLoadSnapshot.loadPhase = 'not-configured'
    lightningLoadSnapshot.networkMode = null
    lightningLoadSnapshot.railScope = null
    releaseStop?.()
    await flushReconcile()
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)
  })
})
