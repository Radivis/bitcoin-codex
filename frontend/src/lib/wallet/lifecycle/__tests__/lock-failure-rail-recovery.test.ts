import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useFeatureStore } from '@/stores/featureStore'
import type { OnchainLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-types'
import type { LightningLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/lightning-load-lifecycle-types'
import {
  startRailReconciler,
  type RailDriver,
} from '@/lib/wallet/session/rail-reconciler'
import type { DesiredRailScope, RailId } from '@/lib/wallet/session/desired-rail-scopes'
import {
  getLockLifecycleSnapshot,
  orchestrateLock,
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

const ACTIVE_WALLET_ID = 1

const lockAndPurgeSensitiveRuntimeState = vi.hoisted(() => vi.fn())
const dropLeftoverLayer2Sessions = vi.hoisted(() => vi.fn())

const onchainLoadSnapshot: OnchainLoadLifecycleSnapshot = {
  loadPhase: 'not-configured',
  networkMode: null,
  railScope: null,
  errorMessage: null,
}

const lightningLoadSnapshot: LightningLoadLifecycleSnapshot = {
  loadPhase: 'not-configured',
  networkMode: null,
  railScope: null,
  errorMessage: null,
}

const lastLightningLoadParams: {
  current: { walletId: number; networkMode: 'testnet' } | null
} = { current: null }

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      lockAndPurgeSensitiveRuntimeState,
    }),
  },
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: (...args: unknown[]) => dropLeftoverLayer2Sessions(...args),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  orchestrateOnchainLoad: vi.fn(),
  awaitOnchainLoadQuiescence: async () => undefined,
  getOnchainLoadLifecycleSnapshot: () => onchainLoadSnapshot,
  onchainWasmStillHoldsOperationScope: () => true,
  syncOnchainLoadLifecycleWithLockPhase: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  orchestrateOnchainPostUnlockSync: vi.fn(),
  abandonInFlightOnchainSync: async () => undefined,
  awaitOnchainSyncQuiescence: async () => undefined,
  syncOnchainSyncLifecycleWithLockPhase: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', () => ({
  awaitOnchainSaveQuiescence: async () => undefined,
  isOnchainSaveBlockingLock: () => false,
  syncOnchainSaveLifecycleWithLockPhase: vi.fn(),
  OnchainSaveBlockingLockError: class OnchainSaveBlockingLockError extends Error {},
}))

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  orchestrateLightningLoad: vi.fn(),
  awaitLightningLoadQuiescence: async () => undefined,
  getLightningLoadLifecycleSnapshot: () => lightningLoadSnapshot,
  getLastLightningLoadParams: () => lastLightningLoadParams.current,
  syncLightningLoadLifecycleWithLockPhase: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator', () => ({
  awaitLightningSyncQuiescence: async () => undefined,
  syncLightningSyncLifecycleWithLockPhase: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', () => ({
  awaitLightningSaveQuiescence: async () => undefined,
  isLightningSaveBlockingLock: () => false,
  syncLightningSaveLifecycleWithLockPhase: vi.fn(),
  LightningSaveBlockingLockError: class LightningSaveBlockingLockError extends Error {},
}))

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  orchestrateArkadeLoad: vi.fn(),
  awaitArkadeLoadQuiescence: async () => undefined,
  getArkadeLoadLifecycleSnapshot: () => ({
    loadPhase: 'not-configured',
    networkMode: null,
    railScope: null,
    errorMessage: null,
  }),
  getLastArkadeLoadParams: () => null,
  syncArkadeLoadLifecycleWithLockPhase: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator', () => ({
  awaitArkadeSyncQuiescence: async () => undefined,
  syncArkadeSyncLifecycleWithLockPhase: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator', () => ({
  awaitArkadeSaveQuiescence: async () => undefined,
  isArkadeSaveBlockingLock: () => false,
  syncArkadeSaveLifecycleWithLockPhase: vi.fn(),
  ArkadeSaveBlockingLockError: class ArkadeSaveBlockingLockError extends Error {},
}))

vi.mock('@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator', () => ({
  orchestrateBarkLoad: vi.fn(),
  awaitBarkLoadQuiescence: async () => undefined,
  getBarkLoadLifecycleSnapshot: () => ({
    loadPhase: 'not-configured',
    networkMode: null,
    railScope: null,
    errorMessage: null,
    receiveKeyIndex: null,
  }),
  syncBarkLoadLifecycleWithLockPhase: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator', () => ({
  syncBarkSyncLifecycleWithLockPhase: vi.fn(),
}))

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: async () => undefined,
}))

vi.mock('@/lib/shared/app-query-client', () => ({
  appQueryClient: {
    cancelQueries: vi.fn().mockResolvedValue(undefined),
    removeQueries: vi.fn(),
  },
}))

type FakeDriver = RailDriver & {
  start: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
}

function createFakeDrivers(): Record<RailId, FakeDriver> {
  const drivers = {
    onchain: {
      start: vi.fn(async (desired: DesiredRailScope) => {
        if (desired.rail !== 'onchain') return
        onchainLoadSnapshot.loadPhase = 'loaded'
        onchainLoadSnapshot.networkMode = desired.scope.networkMode
        onchainLoadSnapshot.railScope = desired.scope
        onchainLoadSnapshot.errorMessage = null
      }),
      stop: vi.fn(async () => {
        onchainLoadSnapshot.loadPhase = 'not-configured'
        onchainLoadSnapshot.networkMode = null
        onchainLoadSnapshot.railScope = null
        onchainLoadSnapshot.errorMessage = null
      }),
    },
    lightning: {
      start: vi.fn(async (desired: DesiredRailScope) => {
        if (desired.rail !== 'lightning') return
        lightningLoadSnapshot.loadPhase = 'loaded'
        lightningLoadSnapshot.networkMode = desired.scope.networkMode
        lightningLoadSnapshot.railScope = desired.scope
        lightningLoadSnapshot.errorMessage = null
        lastLightningLoadParams.current = {
          walletId: desired.scope.walletId,
          networkMode: 'testnet',
        }
      }),
      stop: vi.fn(async () => {
        lightningLoadSnapshot.loadPhase = 'not-configured'
        lightningLoadSnapshot.networkMode = null
        lightningLoadSnapshot.railScope = null
        lightningLoadSnapshot.errorMessage = null
        lastLightningLoadParams.current = null
      }),
    },
    arkade: {
      start: vi.fn(async () => undefined),
      stop: vi.fn(async () => undefined),
    },
    bark: {
      start: vi.fn(async () => undefined),
      stop: vi.fn(async () => undefined),
    },
  }
  return drivers
}

describe('lock failure rail recovery', () => {
  let stopReconciler: (() => void) | undefined
  let drivers: Record<RailId, FakeDriver>

  beforeEach(() => {
    resetLockLifecycleStateForTests()
    lockAndPurgeSensitiveRuntimeState.mockReset()
    dropLeftoverLayer2Sessions.mockReset()
    lockAndPurgeSensitiveRuntimeState.mockResolvedValue(undefined)
    dropLeftoverLayer2Sessions.mockReturnValue(undefined)
    onchainLoadSnapshot.loadPhase = 'not-configured'
    onchainLoadSnapshot.networkMode = null
    onchainLoadSnapshot.railScope = null
    lightningLoadSnapshot.loadPhase = 'not-configured'
    lightningLoadSnapshot.networkMode = null
    lightningLoadSnapshot.railScope = null
    lastLightningLoadParams.current = null
    useFeatureStore.setState({
      isLightningEnabled: true,
      isArkadeEnabled: false,
      isBarkEnabled: false,
      isMainnetAccessEnabled: false,
    })
    useWalletStore.getState().resetWallet()
    useWalletStore.setState({
      activeWalletId: ACTIVE_WALLET_ID,
      walletStatus: 'unlocked',
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    syncLockLifecycleWithActiveWallet(ACTIVE_WALLET_ID)
    syncLockLifecycleFromWalletStore()
    drivers = createFakeDrivers()
    stopReconciler = startRailReconciler(drivers)
  })

  afterEach(() => {
    stopReconciler?.()
    stopReconciler = undefined
    resetLockLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
  })

  it('lock failure after phase locking starts desired rails again', async () => {
    await vi.waitFor(() => {
      expect(drivers.onchain.start).toHaveBeenCalled()
      expect(drivers.lightning.start).toHaveBeenCalled()
    })
    drivers.onchain.start.mockClear()
    drivers.lightning.start.mockClear()

    dropLeftoverLayer2Sessions.mockImplementation(() => {
      throw new Error('leftover session drop failed')
    })

    await expect(orchestrateLock()).rejects.toThrow('leftover session drop failed')

    expect(getLockLifecycleSnapshot()).toEqual({
      phase: 'unlocked',
      operation: 'none',
    })
    expect(drivers.lightning.stop).toHaveBeenCalled()
    await vi.waitFor(() => {
      expect(drivers.onchain.start).toHaveBeenCalled()
      expect(drivers.lightning.start).toHaveBeenCalled()
    })
    expect(lockAndPurgeSensitiveRuntimeState).not.toHaveBeenCalled()
  })
})
