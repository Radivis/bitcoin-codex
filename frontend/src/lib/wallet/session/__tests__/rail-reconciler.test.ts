import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useFeatureStore } from '@/stores/featureStore'
import type { LockLifecycleSnapshot } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import type { OnchainLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-types'
import type { LightningLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/lightning-load-lifecycle-types'
import type { ArkadeLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-types'
import type { BarkLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/bark-load-lifecycle-types'
import {
  type DesiredRailScope,
  type RailId,
} from '@/lib/wallet/session/desired-rail-scopes'
import {
  awaitRailReconcilerIdle,
  refreshRail,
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

const lastLightningLoadParams: {
  current: { walletId: number; networkMode: 'signet' | 'testnet' | 'lab' } | null
} = { current: null }

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  getLightningLoadLifecycleSnapshot: () => lightningLoadSnapshot,
  getLastLightningLoadParams: () => lastLightningLoadParams.current,
}))

const lastArkadeLoadParams: {
  current: { walletId: number; networkMode: 'signet' | 'mainnet' } | null
} = { current: null }

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  getArkadeLoadLifecycleSnapshot: () => arkadeLoadSnapshot,
  getLastArkadeLoadParams: () => lastArkadeLoadParams.current,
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
    lastLightningLoadParams.current = null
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
  lastLightningLoadParams.current = null

  arkadeLoadSnapshot.loadPhase = 'not-configured'
  arkadeLoadSnapshot.networkMode = null
  arkadeLoadSnapshot.railScope = null
  arkadeLoadSnapshot.errorMessage = null
  lastArkadeLoadParams.current = null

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
  lastLightningLoadParams.current = {
    walletId: ACTIVE_WALLET_ID,
    networkMode: 'signet',
  }
}

function markLightningEmptyLoadFinished(): void {
  lightningLoadSnapshot.loadPhase = 'not-configured'
  lightningLoadSnapshot.networkMode = null
  lightningLoadSnapshot.railScope = null
  lightningLoadSnapshot.errorMessage = null
  lastLightningLoadParams.current = {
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
  for (let step = 0; step < 8; step += 1) {
    await Promise.resolve()
  }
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

  it('lock stops running rails', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    setLockPhase('locking')
    await flushReconcile()
    setLockPhase('locked')
    useWalletStore.setState({ walletStatus: 'locked' })
    await flushReconcile()

    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).not.toHaveBeenCalled()
  })

  it('network identity change restarts rails whose scope key changed', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    onchainLoadSnapshot.networkMode = 'testnet'
    onchainLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    useWalletStore.setState({
      networkMode: 'testnet',
      loadedDescriptorWallet: {
        networkMode: 'testnet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    await flushReconcile()

    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledWith({
      rail: 'lightning',
      scope: { walletId: ACTIVE_WALLET_ID, networkMode: 'testnet' },
    })
    expect(drivers.onchain.start).not.toHaveBeenCalled()
  })

  it('unlocked wallet identity change adopts on-chain when the snapshot already holds the new wallet', async () => {
    start()
    await flushReconcile()

    onchainLoadSnapshot.loadPhase = 'loaded'
    onchainLoadSnapshot.railScope = {
      walletId: 8,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    useWalletStore.setState({ activeWalletId: 8 })
    await flushReconcile()

    expect(drivers.onchain.start).not.toHaveBeenCalled()
    expect(drivers.onchain.stop).not.toHaveBeenCalled()
  })

  it('unlocked wallet identity change restarts on-chain while the snapshot still names the previous wallet', async () => {
    start()
    await flushReconcile()

    useWalletStore.setState({ activeWalletId: 8 })
    await flushReconcile()

    expect(onchainLoadSnapshot.railScope?.walletId).toBe(ACTIVE_WALLET_ID)
    expect(drivers.onchain.stop).toHaveBeenCalledTimes(1)
    expect(drivers.onchain.start).toHaveBeenCalledTimes(1)
    expect(drivers.onchain.start).toHaveBeenCalledWith({
      rail: 'onchain',
      scope: {
        walletId: 8,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
  })

  it('wallet identity change restarts rails', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    useWalletStore.setState({ activeWalletId: 8 })
    onchainLoadSnapshot.railScope = {
      walletId: 8,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    await flushReconcile()

    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledWith({
      rail: 'lightning',
      scope: { walletId: 8, networkMode: 'signet' },
    })
  })

  it('lab to signet starts Lightning when it becomes desired and is not running', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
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
    expect(drivers.lightning.start).not.toHaveBeenCalled()

    useWalletStore.setState({
      networkMode: 'signet',
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    onchainLoadSnapshot.networkMode = 'signet'
    onchainLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledWith(lightningDesiredScope())
  })

  it('reconciler stop rejection is caught and a later reconcile can stop again from the snapshot', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    drivers.lightning.stop.mockRejectedValueOnce(new Error('stop failed'))
    useFeatureStore.setState({ isLightningEnabled: false })
    await flushReconcile()
    const stopsAfterFailedStop = drivers.lightning.stop.mock.calls.length
    expect(stopsAfterFailedStop).toBeGreaterThanOrEqual(1)

    useFeatureStore.setState({ isPeriodicSyncEnabled: true })
    await flushReconcile()
    expect(drivers.lightning.stop.mock.calls.length).toBeGreaterThan(stopsAfterFailedStop)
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
    lastLightningLoadParams.current = null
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
    lastLightningLoadParams.current = null
    releaseStop?.()
    await flushReconcile()
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)
  })

  it('empty Lightning load is adopted and not started again', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningEmptyLoadFinished()
    start()
    await flushReconcile()

    expect(drivers.lightning.start).not.toHaveBeenCalled()
  })

  it('unlock adopts empty Lightning without starting again', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    setLockPhase('locked')
    useWalletStore.setState({ walletStatus: 'locked' })
    await flushReconcile()

    markLightningEmptyLoadFinished()
    setLockPhase('unlocked')
    useWalletStore.setState({ walletStatus: 'unlocked' })
    await flushReconcile()

    expect(drivers.lightning.start).not.toHaveBeenCalled()
  })

  it('load-error snapshot is adopted without start', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    lightningLoadSnapshot.loadPhase = 'load-error'
    lightningLoadSnapshot.networkMode = 'signet'
    lightningLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
    }
    lightningLoadSnapshot.errorMessage = 'decrypt failed'
    lastLightningLoadParams.current = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
    }
    start()
    await flushReconcile()

    expect(drivers.lightning.start).not.toHaveBeenCalled()

    useFeatureStore.setState({ isPeriodicSyncEnabled: true })
    await flushReconcile()
    expect(drivers.lightning.start).not.toHaveBeenCalled()
  })

  it('Arkade loading with null railScope adopts the matching wallet', async () => {
    useFeatureStore.setState({ isArkadeEnabled: true })
    arkadeLoadSnapshot.loadPhase = 'loading'
    arkadeLoadSnapshot.networkMode = 'signet'
    arkadeLoadSnapshot.railScope = null
    lastArkadeLoadParams.current = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
    }
    start()
    await flushReconcile()

    expect(drivers.arkade.start).not.toHaveBeenCalled()
  })

  it('Arkade loading with null railScope for another wallet does not adopt', async () => {
    useFeatureStore.setState({ isArkadeEnabled: true })
    arkadeLoadSnapshot.loadPhase = 'loading'
    arkadeLoadSnapshot.networkMode = 'signet'
    arkadeLoadSnapshot.railScope = null
    lastArkadeLoadParams.current = {
      walletId: 8,
      networkMode: 'signet',
    }
    start()
    await flushReconcile()

    expect(drivers.arkade.start).toHaveBeenCalledTimes(1)
  })

  it('Arkade on mainnet without mainnet access does not start', async () => {
    useWalletStore.setState({
      networkMode: 'mainnet',
      loadedDescriptorWallet: {
        networkMode: 'mainnet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    onchainLoadSnapshot.networkMode = 'mainnet'
    onchainLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'mainnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    start()
    await flushReconcile()

    useFeatureStore.setState({
      isArkadeEnabled: true,
      isMainnetAccessEnabled: false,
    })
    await flushReconcile()

    expect(drivers.arkade.start).not.toHaveBeenCalled()
  })

  it('starts Arkade when it becomes activated while unlocked', async () => {
    start()
    await flushReconcile()

    useFeatureStore.setState({ isArkadeEnabled: true })
    await flushReconcile()

    expect(drivers.arkade.start).toHaveBeenCalledTimes(1)
    expect(drivers.arkade.start).toHaveBeenCalledWith({
      rail: 'arkade',
      scope: { walletId: ACTIVE_WALLET_ID, networkMode: 'signet' },
    })
  })

  it('starts Bark when it becomes activated while unlocked', async () => {
    start()
    await flushReconcile()

    useFeatureStore.setState({ isBarkEnabled: true })
    await flushReconcile()

    expect(drivers.bark.start).toHaveBeenCalledTimes(1)
    expect(drivers.bark.start).toHaveBeenCalledWith({
      rail: 'bark',
      scope: { walletId: ACTIVE_WALLET_ID, networkMode: 'signet' },
    })
  })

  it('stops Bark when the feature is turned off while unlocked', async () => {
    useFeatureStore.setState({ isBarkEnabled: true })
    barkLoadSnapshot.loadPhase = 'loaded'
    barkLoadSnapshot.networkMode = 'signet'
    barkLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
    }
    start()
    await flushReconcile()
    expect(drivers.bark.start).not.toHaveBeenCalled()

    useFeatureStore.setState({ isBarkEnabled: false })
    await flushReconcile()

    expect(drivers.bark.stop).toHaveBeenCalledTimes(1)
  })

  it('no-wallet does not start rails', async () => {
    useWalletStore.setState({ activeWalletId: null, walletStatus: 'none' })
    useFeatureStore.setState({ isLightningEnabled: true })
    start()
    await flushReconcile()

    expect(drivers.lightning.start).not.toHaveBeenCalled()
    expect(drivers.onchain.start).not.toHaveBeenCalled()
  })

  it('descriptor identity change restarts on-chain when the snapshot still has the old address type', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    useWalletStore.setState({
      addressType: AddressType.SegWit,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.SegWit,
        accountId: 0,
      },
    })
    await flushReconcile()

    expect(drivers.lightning.stop).not.toHaveBeenCalled()
    expect(drivers.lightning.start).not.toHaveBeenCalled()
    expect(drivers.onchain.stop).toHaveBeenCalledTimes(1)
    expect(drivers.onchain.start).toHaveBeenCalledTimes(1)
    expect(drivers.onchain.start).toHaveBeenCalledWith({
      rail: 'onchain',
      scope: {
        walletId: ACTIVE_WALLET_ID,
        networkMode: 'signet',
        addressType: AddressType.SegWit,
        accountId: 0,
      },
    })
  })

  it('unlocked wallet identity change restarts Arkade', async () => {
    useFeatureStore.setState({ isArkadeEnabled: true })
    arkadeLoadSnapshot.loadPhase = 'loaded'
    arkadeLoadSnapshot.networkMode = 'signet'
    arkadeLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
      arkadeAccountId: 'acct-1',
    }
    lastArkadeLoadParams.current = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
    }
    start()
    await flushReconcile()

    useWalletStore.setState({ activeWalletId: 8 })
    await flushReconcile()

    expect(drivers.arkade.stop).toHaveBeenCalledTimes(1)
    expect(drivers.arkade.start).toHaveBeenCalledTimes(1)
    expect(drivers.arkade.start).toHaveBeenCalledWith({
      rail: 'arkade',
      scope: { walletId: 8, networkMode: 'signet' },
    })
  })

  it('unlocked wallet identity change restarts Bark', async () => {
    useFeatureStore.setState({ isBarkEnabled: true })
    barkLoadSnapshot.loadPhase = 'loaded'
    barkLoadSnapshot.networkMode = 'signet'
    barkLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
    }
    start()
    await flushReconcile()

    useWalletStore.setState({ activeWalletId: 8 })
    await flushReconcile()

    expect(drivers.bark.stop).toHaveBeenCalledTimes(1)
    expect(drivers.bark.start).toHaveBeenCalledTimes(1)
    expect(drivers.bark.start).toHaveBeenCalledWith({
      rail: 'bark',
      scope: { walletId: 8, networkMode: 'signet' },
    })
  })

  it('refreshRail throws when the reconciler is not started', async () => {
    await expect(refreshRail('lightning')).rejects.toThrow('Rail reconciler is not started')
  })

  it('awaitRailReconcilerIdle throws when the reconciler is not started', async () => {
    await expect(awaitRailReconcilerIdle()).rejects.toThrow('Rail reconciler is not started')
  })

  it('failed rail stop clears runningKey so the rail can start again', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    drivers.lightning.stop.mockRejectedValueOnce(new Error('stop failed'))
    setLockPhase('locked')
    useWalletStore.setState({ walletStatus: 'locked' })
    await flushReconcile()
    expect(drivers.lightning.stop.mock.calls.length).toBeGreaterThanOrEqual(1)

    lightningLoadSnapshot.loadPhase = 'not-configured'
    lightningLoadSnapshot.networkMode = null
    lightningLoadSnapshot.railScope = null
    lastLightningLoadParams.current = null
    setLockPhase('unlocked')
    useWalletStore.setState({ walletStatus: 'unlocked' })
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
  })

  it('refreshRail resolves when the refreshed rail is idle even if another rail is still starting', async () => {
    let releaseArkadeStart: (() => void) | undefined
    drivers.arkade.start.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseArkadeStart = resolve
        }),
    )
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    useFeatureStore.setState({ isArkadeEnabled: true })
    await flushReconcile()
    expect(drivers.arkade.start).toHaveBeenCalledTimes(1)

    let refreshFinished = false
    const refreshPromise = refreshRail('lightning').then(() => {
      refreshFinished = true
    })
    await flushReconcile()

    expect(refreshFinished).toBe(true)
    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)

    releaseArkadeStart?.()
    await refreshPromise
  })

  it('refresh restarts Lightning for the same desired key', async () => {
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()
    expect(drivers.lightning.start).not.toHaveBeenCalled()

    await refreshRail('lightning')
    await flushReconcile()

    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledWith(lightningDesiredScope())
  })

  it('awaitRailReconcilerIdle waits for an in-flight stop', async () => {
    let releaseStop: (() => void) | undefined
    drivers.lightning.stop.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseStop = () => {
            lightningLoadSnapshot.loadPhase = 'not-configured'
            lightningLoadSnapshot.networkMode = null
            lightningLoadSnapshot.railScope = null
            lastLightningLoadParams.current = null
            resolve()
          }
        }),
    )
    useFeatureStore.setState({ isLightningEnabled: true })
    markLightningLoaded()
    start()
    await flushReconcile()

    setLockPhase('locked')
    useWalletStore.setState({ walletStatus: 'locked' })
    await flushReconcile()
    expect(drivers.lightning.stop).toHaveBeenCalledTimes(1)

    let idleFinished = false
    const idlePromise = awaitRailReconcilerIdle().then(() => {
      idleFinished = true
    })
    await flushReconcile()
    expect(idleFinished).toBe(false)

    releaseStop?.()
    await idlePromise
    expect(idleFinished).toBe(true)
  })

  it('unlock becoming unlocked starts desired optional rails', async () => {
    lockSnapshot.phase = 'locked'
    useWalletStore.setState({ walletStatus: 'locked' })
    useFeatureStore.setState({ isLightningEnabled: true })
    start()
    await flushReconcile()
    expect(drivers.lightning.start).not.toHaveBeenCalled()

    setLockPhase('unlocked')
    useWalletStore.setState({ walletStatus: 'unlocked' })
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.start).toHaveBeenCalledWith(lightningDesiredScope())
  })

  it('disposed reconciler ignores in-flight start completion', async () => {
    let releaseStart: (() => void) | undefined
    drivers.lightning.start.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseStart = resolve
        }),
    )
    useFeatureStore.setState({ isLightningEnabled: true })
    start()
    await flushReconcile()
    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)

    stopReconciler?.()
    stopReconciler = undefined
    lightningLoadSnapshot.loadPhase = 'loading'
    lightningLoadSnapshot.networkMode = 'signet'
    lightningLoadSnapshot.railScope = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
    }
    lastLightningLoadParams.current = {
      walletId: ACTIVE_WALLET_ID,
      networkMode: 'signet',
    }
    releaseStart?.()
    await flushReconcile()

    start()
    await flushReconcile()
    expect(drivers.lightning.start).toHaveBeenCalledTimes(1)
    expect(drivers.lightning.stop).not.toHaveBeenCalled()
  })

  it('start completion after lock does not keep the rail recorded as running', async () => {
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

    setLockPhase('locked')
    useWalletStore.setState({ walletStatus: 'locked' })
    await flushReconcile()
    releaseStart?.()
    await flushReconcile()

    setLockPhase('unlocked')
    useWalletStore.setState({ walletStatus: 'unlocked' })
    await flushReconcile()

    expect(drivers.lightning.start).toHaveBeenCalledTimes(2)
  })
})
