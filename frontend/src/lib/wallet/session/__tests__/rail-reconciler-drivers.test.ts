import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/stores/walletStore'
import { productionRailDrivers } from '@/lib/wallet/session/rail-reconciler-drivers'

const orchestrateOnchainLoad = vi.fn()
const orchestrateOnchainPostUnlockSync = vi.fn()
const getOnchainLoadLifecycleSnapshot = vi.fn()
const onchainWasmStillHoldsOperationScope = vi.fn()
const orchestrateLightningLoad = vi.fn()
const orchestrateArkadeLoad = vi.fn()
const orchestrateBarkLoad = vi.fn()
const closeArkadeSession = vi.fn()
const closeArkadeSessionForWalletSwitch = vi.fn()
const closeBarkSession = vi.fn()
const closeBarkSessionForWalletChange = vi.fn()
const abortBarkSessionForNetworkSwitch = vi.fn()
const getArkadeLoadLifecycleSnapshot = vi.fn()
const getBarkLoadLifecycleSnapshot = vi.fn()
const removeLightningStateForWallet = vi.fn()
const purgeLightningConnectionsFromMemory = vi.fn()
const lockPhaseRef = { current: 'unlocked' as 'unlocked' | 'locked' }
const forceResetLightningLoadLifecycleForTeardown = vi.fn()
const forceResetLightningSyncLifecycleForTeardown = vi.fn()
const forceResetLightningSaveLifecycleForTeardown = vi.fn()
const awaitLightningLoadQuiescence = vi.fn()
const awaitLightningSyncQuiescence = vi.fn()
const awaitLightningSaveQuiescence = vi.fn()
const awaitLightningPaymentQuiescence = vi.fn()
const getLightningLoadLifecycleSnapshot = vi.fn()
const getLastLightningLoadParams = vi.fn()
const forgetLightningWallet = vi.fn()
const getLightningWorkerIfExists = vi.fn()
const terminateLightningWorker = vi.fn()
const tearDownArkadeWorkerAndClientState = vi.fn()
const activeWalletIdRef = { current: 7 as number | null }
const syncLightningLoadLifecycleWithLockPhase = vi.fn()
const syncLightningSyncLifecycleWithLockPhase = vi.fn()
const syncLightningSaveLifecycleWithLockPhase = vi.fn()
const removeLightningConnectionsHydrationQueries = vi.fn()
const reportLightningLoadError = vi.fn()
const reportArkadeSessionOpenError = vi.fn()
const reportBarkSessionOpenError = vi.fn()

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', () => ({
  getLockLifecycleSnapshot: () => ({ phase: lockPhaseRef.current, operation: 'none' }),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  orchestrateOnchainLoad: (...args: unknown[]) => orchestrateOnchainLoad(...args),
  getOnchainLoadLifecycleSnapshot: (...args: unknown[]) =>
    getOnchainLoadLifecycleSnapshot(...args),
  onchainWasmStillHoldsOperationScope: (...args: unknown[]) =>
    onchainWasmStillHoldsOperationScope(...args),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  orchestrateOnchainPostUnlockSync: (...args: unknown[]) =>
    orchestrateOnchainPostUnlockSync(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  orchestrateLightningLoad: (...args: unknown[]) => orchestrateLightningLoad(...args),
  syncLightningLoadLifecycleWithLockPhase: (...args: unknown[]) =>
    syncLightningLoadLifecycleWithLockPhase(...args),
  forceResetLightningLoadLifecycleForTeardown: (...args: unknown[]) =>
    forceResetLightningLoadLifecycleForTeardown(...args),
  awaitLightningLoadQuiescence: (...args: unknown[]) =>
    awaitLightningLoadQuiescence(...args),
  getLightningLoadLifecycleSnapshot: (...args: unknown[]) =>
    getLightningLoadLifecycleSnapshot(...args),
  getLastLightningLoadParams: (...args: unknown[]) =>
    getLastLightningLoadParams(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator', () => ({
  syncLightningSyncLifecycleWithLockPhase: (...args: unknown[]) =>
    syncLightningSyncLifecycleWithLockPhase(...args),
  forceResetLightningSyncLifecycleForTeardown: (...args: unknown[]) =>
    forceResetLightningSyncLifecycleForTeardown(...args),
  awaitLightningSyncQuiescence: (...args: unknown[]) =>
    awaitLightningSyncQuiescence(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', () => ({
  syncLightningSaveLifecycleWithLockPhase: (...args: unknown[]) =>
    syncLightningSaveLifecycleWithLockPhase(...args),
  forceResetLightningSaveLifecycleForTeardown: (...args: unknown[]) =>
    forceResetLightningSaveLifecycleForTeardown(...args),
  awaitLightningSaveQuiescence: (...args: unknown[]) =>
    awaitLightningSaveQuiescence(...args),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  orchestrateArkadeLoad: (...args: unknown[]) => orchestrateArkadeLoad(...args),
  getArkadeLoadLifecycleSnapshot: (...args: unknown[]) =>
    getArkadeLoadLifecycleSnapshot(...args),
}))

vi.mock('@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator', () => ({
  orchestrateBarkLoad: (...args: unknown[]) => orchestrateBarkLoad(...args),
  getBarkLoadLifecycleSnapshot: (...args: unknown[]) =>
    getBarkLoadLifecycleSnapshot(...args),
}))

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  closeArkadeSession: (...args: unknown[]) => closeArkadeSession(...args),
  closeArkadeSessionForWalletSwitch: (...args: unknown[]) =>
    closeArkadeSessionForWalletSwitch(...args),
}))

vi.mock('@/lib/arkade/arkade-session-teardown', () => ({
  tearDownArkadeWorkerAndClientState: (...args: unknown[]) =>
    tearDownArkadeWorkerAndClientState(...args),
}))

vi.mock('@/lib/lightning/lightning-rpc-inflight', () => ({
  awaitLightningPaymentQuiescence: (...args: unknown[]) =>
    awaitLightningPaymentQuiescence(...args),
  LightningWorkerTerminatedError: class LightningWorkerTerminatedError extends Error {},
  rejectOnLightningWorkerTermination: (work: Promise<unknown>) => work,
}))

vi.mock('@/workers/lightning/factory', () => ({
  getLightningWorkerIfExists: (...args: unknown[]) =>
    getLightningWorkerIfExists(...args),
  terminateLightningWorker: (...args: unknown[]) =>
    terminateLightningWorker(...args),
}))

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => ({
        activeWalletId: activeWalletIdRef.current,
      }),
    },
  }
})

vi.mock('@/lib/bark/bark-session-service', () => ({
  closeBarkSession: (...args: unknown[]) => closeBarkSession(...args),
  closeBarkSessionForWalletChange: (...args: unknown[]) =>
    closeBarkSessionForWalletChange(...args),
  abortBarkSessionForNetworkSwitch: (...args: unknown[]) =>
    abortBarkSessionForNetworkSwitch(...args),
}))

vi.mock('@/stores/lightningStore', () => ({
  useLightningStore: {
    getState: () => ({
      removeLightningStateForWallet,
      purgeLightningConnectionsFromMemory,
    }),
  },
}))

vi.mock('@/lib/lightning/lightning-connections-hydration', () => ({
  removeLightningConnectionsHydrationQueries: () =>
    removeLightningConnectionsHydrationQueries(),
}))

vi.mock('@/lib/wallet/rail-sync-error-toast', () => ({
  reportLightningLoadError: (...args: unknown[]) => reportLightningLoadError(...args),
}))

vi.mock('@/lib/arkade/arkade-session-open-error-toast', () => ({
  reportArkadeSessionOpenError: (...args: unknown[]) =>
    reportArkadeSessionOpenError(...args),
}))

vi.mock('@/lib/bark/bark-session-open-error-toast', () => ({
  reportBarkSessionOpenError: (...args: unknown[]) => reportBarkSessionOpenError(...args),
}))

describe('productionRailDrivers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    orchestrateOnchainLoad.mockResolvedValue(undefined)
    orchestrateOnchainPostUnlockSync.mockResolvedValue(undefined)
    getOnchainLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'not-configured',
      networkMode: null,
      railScope: null,
      errorMessage: null,
    })
    onchainWasmStillHoldsOperationScope.mockReturnValue(false)
    orchestrateLightningLoad.mockResolvedValue(undefined)
    orchestrateArkadeLoad.mockResolvedValue(undefined)
    orchestrateBarkLoad.mockResolvedValue(undefined)
    closeArkadeSession.mockResolvedValue(undefined)
    closeArkadeSessionForWalletSwitch.mockResolvedValue(undefined)
    closeBarkSession.mockResolvedValue(undefined)
    closeBarkSessionForWalletChange.mockResolvedValue(undefined)
    abortBarkSessionForNetworkSwitch.mockReset()
    getArkadeLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 7, networkMode: 'signet', arkadeAccountId: 'acct-1' },
      errorMessage: null,
    })
    getBarkLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 7, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: null,
    })
    awaitLightningLoadQuiescence.mockResolvedValue(undefined)
    awaitLightningSyncQuiescence.mockResolvedValue(undefined)
    awaitLightningSaveQuiescence.mockResolvedValue(undefined)
    awaitLightningPaymentQuiescence.mockResolvedValue(undefined)
    getLightningLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 7, networkMode: 'signet' },
      errorMessage: null,
    })
    getLastLightningLoadParams.mockReturnValue({
      walletId: 7,
      networkMode: 'signet',
    })
    forgetLightningWallet.mockResolvedValue(undefined)
    getLightningWorkerIfExists.mockReturnValue({ forgetLightningWallet })
    terminateLightningWorker.mockReset()
    activeWalletIdRef.current = 7
    lockPhaseRef.current = 'unlocked'
  })

  it('on-chain driver loads then starts post-unlock sync except on lab', async () => {
    await productionRailDrivers.onchain.start({
      rail: 'onchain',
      scope: {
        walletId: 7,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })

    expect(orchestrateOnchainLoad).toHaveBeenCalledWith({
      walletId: 7,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      clearLastSyncTime: true,
      allowRetryFromError: true,
    })
    expect(orchestrateOnchainPostUnlockSync).toHaveBeenCalledWith({
      walletId: 7,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })

    orchestrateOnchainLoad.mockClear()
    orchestrateOnchainPostUnlockSync.mockClear()

    await productionRailDrivers.onchain.start({
      rail: 'onchain',
      scope: {
        walletId: 7,
        networkMode: 'lab',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })

    expect(orchestrateOnchainLoad).toHaveBeenCalledWith({
      walletId: 7,
      networkMode: 'lab',
      addressType: AddressType.Taproot,
      accountId: 0,
      clearLastSyncTime: false,
      allowRetryFromError: true,
    })
    expect(orchestrateOnchainPostUnlockSync).not.toHaveBeenCalled()

    await productionRailDrivers.onchain.stop()
    expect(orchestrateOnchainLoad).toHaveBeenCalledTimes(1)
  })

  it('on-chain driver skips load when WASM and snapshot already hold the desired descriptor', async () => {
    const desiredScope = {
      walletId: 7,
      networkMode: 'signet' as const,
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    getOnchainLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: desiredScope,
      errorMessage: null,
    })
    onchainWasmStillHoldsOperationScope.mockReturnValue(true)

    await productionRailDrivers.onchain.start({
      rail: 'onchain',
      scope: desiredScope,
    })

    expect(orchestrateOnchainLoad).not.toHaveBeenCalled()
    expect(orchestrateOnchainPostUnlockSync).not.toHaveBeenCalled()
  })

  it('lightning driver starts load and stop waits for memory purge', async () => {
    await productionRailDrivers.lightning.start({
      rail: 'lightning',
      scope: { walletId: 7, networkMode: 'signet' },
    })

    expect(orchestrateLightningLoad).toHaveBeenCalledWith({
      walletId: 7,
      networkMode: 'signet',
      allowRetryFromError: true,
    })

    await productionRailDrivers.lightning.stop()

    expect(awaitLightningLoadQuiescence).toHaveBeenCalled()
    expect(awaitLightningSyncQuiescence).toHaveBeenCalled()
    expect(awaitLightningSaveQuiescence).toHaveBeenCalled()
    expect(awaitLightningPaymentQuiescence).toHaveBeenCalled()
    expect(purgeLightningConnectionsFromMemory).toHaveBeenCalledTimes(1)
    expect(forgetLightningWallet).toHaveBeenCalledWith(7)
    expect(forceResetLightningLoadLifecycleForTeardown).toHaveBeenCalledTimes(1)
    expect(forceResetLightningSyncLifecycleForTeardown).toHaveBeenCalledTimes(1)
    expect(forceResetLightningSaveLifecycleForTeardown).toHaveBeenCalledTimes(1)
    expect(removeLightningConnectionsHydrationQueries).toHaveBeenCalledTimes(1)
  })

  it('arkade driver start loads and stop awaits closeArkadeSession', async () => {
    let releaseClose: (() => void) | undefined
    closeArkadeSession.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseClose = resolve
        }),
    )

    await productionRailDrivers.arkade.start({
      rail: 'arkade',
      scope: { walletId: 7, networkMode: 'signet' },
    })
    expect(orchestrateArkadeLoad).toHaveBeenCalledWith({
      walletId: 7,
      networkMode: 'signet',
      allowRetryFromError: true,
    })

    let stopFinished = false
    const stopPromise = productionRailDrivers.arkade.stop().then(() => {
      stopFinished = true
    })
    await Promise.resolve()
    expect(closeArkadeSession).toHaveBeenCalledTimes(1)
    expect(stopFinished).toBe(false)

    releaseClose?.()
    await stopPromise
    expect(stopFinished).toBe(true)
  })

  it('bark driver start loads and stop awaits closeBarkSession', async () => {
    let releaseClose: (() => void) | undefined
    closeBarkSession.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseClose = resolve
        }),
    )

    await productionRailDrivers.bark.start({
      rail: 'bark',
      scope: { walletId: 7, networkMode: 'signet' },
    })
    expect(orchestrateBarkLoad).toHaveBeenCalledWith({
      walletId: 7,
      networkMode: 'signet',
      allowRetryFromError: true,
    })

    let stopFinished = false
    const stopPromise = productionRailDrivers.bark.stop().then(() => {
      stopFinished = true
    })
    await Promise.resolve()
    expect(closeBarkSession).toHaveBeenCalledTimes(1)
    expect(stopFinished).toBe(false)

    releaseClose?.()
    await stopPromise
    expect(stopFinished).toBe(true)
  })

  it('bark stop tears down when closeBarkSession rejects', async () => {
    closeBarkSession.mockRejectedValueOnce(new Error('bark close failed'))

    await productionRailDrivers.bark.stop()

    expect(abortBarkSessionForNetworkSwitch).toHaveBeenCalledTimes(1)
  })

  it('lightning stop resets lifecycles when forgetLightningWallet rejects', async () => {
    forgetLightningWallet.mockRejectedValueOnce(new Error('forget failed'))

    await expect(productionRailDrivers.lightning.stop()).resolves.toBeUndefined()

    expect(forceResetLightningLoadLifecycleForTeardown).toHaveBeenCalledTimes(1)
    expect(removeLightningConnectionsHydrationQueries).toHaveBeenCalledTimes(1)
  })

  it('lightning stop terminates the worker when forgetLightningWallet rejects', async () => {
    forgetLightningWallet.mockRejectedValueOnce(new Error('forget failed'))

    await productionRailDrivers.lightning.stop()

    expect(terminateLightningWorker).toHaveBeenCalledTimes(1)
  })

  it('lightning stop waits for load, sync, save, and payment quiescence before purge', async () => {
    let releaseLoad: (() => void) | undefined
    awaitLightningLoadQuiescence.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseLoad = resolve
        }),
    )

    let stopFinished = false
    const stopPromise = productionRailDrivers.lightning.stop().then(() => {
      stopFinished = true
    })
    await Promise.resolve()
    expect(purgeLightningConnectionsFromMemory).not.toHaveBeenCalled()
    expect(stopFinished).toBe(false)

    releaseLoad?.()
    await stopPromise
    expect(purgeLightningConnectionsFromMemory).toHaveBeenCalledTimes(1)
    expect(stopFinished).toBe(true)
  })

  it('lightning stop forgets the loaded wallet in the Lightning worker', async () => {
    await productionRailDrivers.lightning.stop()
    expect(forgetLightningWallet).toHaveBeenCalledWith(7)
  })

  it('lightning stop forgets the snapshot wallet when lastLightningWalletId is stale', async () => {
    await productionRailDrivers.lightning.start({
      rail: 'lightning',
      scope: { walletId: 7, networkMode: 'signet' },
    })
    activeWalletIdRef.current = 8
    getLightningLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 8, networkMode: 'signet' },
      errorMessage: null,
    })

    await productionRailDrivers.lightning.stop()

    expect(purgeLightningConnectionsFromMemory).toHaveBeenCalledTimes(1)
    expect(forgetLightningWallet).toHaveBeenCalledWith(8)
    expect(forgetLightningWallet).not.toHaveBeenCalledWith(7)
  })

  it('arkade stop tears down the session when closeArkadeSession rejects', async () => {
    closeArkadeSession.mockRejectedValueOnce(new Error('flush failed'))
    await productionRailDrivers.arkade.stop()
    expect(tearDownArkadeWorkerAndClientState).toHaveBeenCalledTimes(1)
  })

  it('arkade driver stop drops an unfinished open immediately', async () => {
    getArkadeLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loading',
      networkMode: 'signet',
      railScope: null,
      errorMessage: null,
    })

    await productionRailDrivers.arkade.stop()

    expect(closeArkadeSessionForWalletSwitch).toHaveBeenCalledTimes(1)
    expect(closeArkadeSession).not.toHaveBeenCalled()
  })

  it('lightning stop force-resets lifecycles after wrap-up', async () => {
    await productionRailDrivers.lightning.stop()
    expect(forceResetLightningLoadLifecycleForTeardown).toHaveBeenCalledTimes(1)
    expect(forceResetLightningSyncLifecycleForTeardown).toHaveBeenCalledTimes(1)
    expect(forceResetLightningSaveLifecycleForTeardown).toHaveBeenCalledTimes(1)
    expect(syncLightningLoadLifecycleWithLockPhase).not.toHaveBeenCalled()
  })

  it('lightning stop purges all Lightning connection memory', async () => {
    await productionRailDrivers.lightning.stop()
    expect(purgeLightningConnectionsFromMemory).toHaveBeenCalledTimes(1)
  })

  it('lightning stop without a snapshot uses the active wallet', async () => {
    getLightningLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'not-configured',
      networkMode: null,
      railScope: null,
      errorMessage: null,
    })
    getLastLightningLoadParams.mockReturnValue(null)
    activeWalletIdRef.current = 8

    await productionRailDrivers.lightning.stop()

    expect(forgetLightningWallet).toHaveBeenCalledWith(8)
    expect(purgeLightningConnectionsFromMemory).toHaveBeenCalledTimes(1)
  })

  it('lightning stop forgets last load wallet when snapshot has no railScope', async () => {
    getLightningLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'not-configured',
      networkMode: null,
      railScope: null,
      errorMessage: null,
    })
    getLastLightningLoadParams.mockReturnValue({
      walletId: 7,
      networkMode: 'signet',
    })
    activeWalletIdRef.current = 8

    await productionRailDrivers.lightning.stop()

    expect(forgetLightningWallet).toHaveBeenCalledWith(7)
    expect(forgetLightningWallet).not.toHaveBeenCalledWith(8)
  })

  it('driver start refuses when the wallet is locked', async () => {
    lockPhaseRef.current = 'locked'
    await expect(
      productionRailDrivers.lightning.start({
        rail: 'lightning',
        scope: { walletId: 7, networkMode: 'signet' },
      }),
    ).rejects.toThrow('Rail driver start requires an unlocked wallet')
    expect(orchestrateLightningLoad).not.toHaveBeenCalled()
  })

  it('wrong-rail start throws', async () => {
    await expect(
      productionRailDrivers.lightning.start({
        rail: 'arkade',
        scope: { walletId: 7, networkMode: 'signet' },
      }),
    ).rejects.toThrow('Lightning driver received a different rail scope')
  })

  it('lightning start failure reports the toast and rejects', async () => {
    const loadError = new Error('decrypt failed')
    orchestrateLightningLoad.mockRejectedValueOnce(loadError)
    await expect(
      productionRailDrivers.lightning.start({
        rail: 'lightning',
        scope: { walletId: 7, networkMode: 'signet' },
      }),
    ).rejects.toThrow('decrypt failed')
    expect(reportLightningLoadError).toHaveBeenCalledWith(loadError)
  })
})
