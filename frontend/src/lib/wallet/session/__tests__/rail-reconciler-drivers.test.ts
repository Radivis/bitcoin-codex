import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/stores/walletStore'
import { productionRailDrivers } from '@/lib/wallet/session/rail-reconciler-drivers'

const orchestrateOnchainLoad = vi.fn()
const orchestrateOnchainPostUnlockSync = vi.fn()
const orchestrateLightningLoad = vi.fn()
const orchestrateArkadeLoad = vi.fn()
const orchestrateBarkLoad = vi.fn()
const closeArkadeSession = vi.fn()
const closeBarkSession = vi.fn()
const removeLightningStateForWallet = vi.fn()
const syncLightningLoadLifecycleWithLockPhase = vi.fn()
const syncLightningSyncLifecycleWithLockPhase = vi.fn()
const syncLightningSaveLifecycleWithLockPhase = vi.fn()
const removeLightningConnectionsHydrationQueries = vi.fn()
const reportLightningLoadError = vi.fn()
const reportArkadeSessionOpenError = vi.fn()
const reportBarkSessionOpenError = vi.fn()

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  orchestrateOnchainLoad: (...args: unknown[]) => orchestrateOnchainLoad(...args),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  orchestrateOnchainPostUnlockSync: (...args: unknown[]) =>
    orchestrateOnchainPostUnlockSync(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  orchestrateLightningLoad: (...args: unknown[]) => orchestrateLightningLoad(...args),
  syncLightningLoadLifecycleWithLockPhase: (...args: unknown[]) =>
    syncLightningLoadLifecycleWithLockPhase(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator', () => ({
  syncLightningSyncLifecycleWithLockPhase: (...args: unknown[]) =>
    syncLightningSyncLifecycleWithLockPhase(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', () => ({
  syncLightningSaveLifecycleWithLockPhase: (...args: unknown[]) =>
    syncLightningSaveLifecycleWithLockPhase(...args),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  orchestrateArkadeLoad: (...args: unknown[]) => orchestrateArkadeLoad(...args),
}))

vi.mock('@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator', () => ({
  orchestrateBarkLoad: (...args: unknown[]) => orchestrateBarkLoad(...args),
}))

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  closeArkadeSession: (...args: unknown[]) => closeArkadeSession(...args),
}))

vi.mock('@/lib/bark/bark-session-service', () => ({
  closeBarkSession: (...args: unknown[]) => closeBarkSession(...args),
}))

vi.mock('@/stores/lightningStore', () => ({
  useLightningStore: {
    getState: () => ({
      removeLightningStateForWallet,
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
    orchestrateLightningLoad.mockResolvedValue(undefined)
    orchestrateArkadeLoad.mockResolvedValue(undefined)
    orchestrateBarkLoad.mockResolvedValue(undefined)
    closeArkadeSession.mockResolvedValue(undefined)
    closeBarkSession.mockResolvedValue(undefined)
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

    expect(removeLightningStateForWallet).toHaveBeenCalledWith(7)
    expect(syncLightningLoadLifecycleWithLockPhase).toHaveBeenCalledWith('locked')
    expect(syncLightningSyncLifecycleWithLockPhase).toHaveBeenCalledWith('locked')
    expect(syncLightningSaveLifecycleWithLockPhase).toHaveBeenCalledWith('locked')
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
})
