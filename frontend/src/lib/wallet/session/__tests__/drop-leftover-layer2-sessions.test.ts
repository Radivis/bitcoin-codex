import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { dropLeftoverLayer2Sessions } from '@/lib/wallet/session/drop-leftover-layer2-sessions'

const getArkadeWorkerIfExists = vi.hoisted(() => vi.fn())
const getBarkWorkerIfExists = vi.hoisted(() => vi.fn())
const tearDownArkadeWorkerAndClientState = vi.hoisted(() => vi.fn())
const abortBarkSessionForNetworkSwitch = vi.hoisted(() => vi.fn())
const getArkadeLoadLifecycleSnapshot = vi.hoisted(() => vi.fn())
const getBarkLoadLifecycleSnapshot = vi.hoisted(() => vi.fn())
const getLightningWorkerIfExists = vi.hoisted(() => vi.fn())
const terminateLightningWorker = vi.hoisted(() => vi.fn())
const getLightningLoadLifecycleSnapshot = vi.hoisted(() => vi.fn())
const getLastLightningLoadParams = vi.hoisted(() => vi.fn())
const getLastArkadeLoadParams = vi.hoisted(() => vi.fn())
const getLastBarkLoadParams = vi.hoisted(() => vi.fn())

vi.mock('@/workers/arkade-factory', () => ({
  getArkadeWorkerIfExists: () => getArkadeWorkerIfExists(),
}))

vi.mock('@/workers/bark-factory', () => ({
  getBarkWorkerIfExists: () => getBarkWorkerIfExists(),
}))

vi.mock('@/lib/arkade/arkade-session-teardown', () => ({
  tearDownArkadeWorkerAndClientState: () => tearDownArkadeWorkerAndClientState(),
}))

vi.mock('@/lib/bark/bark-session-service', () => ({
  abortBarkSessionForNetworkSwitch: () => abortBarkSessionForNetworkSwitch(),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  getArkadeLoadLifecycleSnapshot: () => getArkadeLoadLifecycleSnapshot(),
  getLastArkadeLoadParams: () => getLastArkadeLoadParams(),
}))

vi.mock('@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator', () => ({
  getBarkLoadLifecycleSnapshot: () => getBarkLoadLifecycleSnapshot(),
  getLastBarkLoadParams: () => getLastBarkLoadParams(),
}))

vi.mock('@/workers/lightning/factory', () => ({
  getLightningWorkerIfExists: () => getLightningWorkerIfExists(),
  terminateLightningWorker: () => terminateLightningWorker(),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  getLightningLoadLifecycleSnapshot: () => getLightningLoadLifecycleSnapshot(),
  getLastLightningLoadParams: () => getLastLightningLoadParams(),
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

function unlockActiveWallet(walletId: number): void {
  resetLockLifecycleStateForTests()
  useWalletStore.getState().resetWallet()
  useWalletStore.setState({
    activeWalletId: walletId,
    walletStatus: 'unlocked',
    networkMode: 'signet',
    addressType: AddressType.Taproot,
    accountId: 0,
  })
  syncLockLifecycleWithActiveWallet(walletId)
  syncLockLifecycleFromWalletStore()
}

function lockActiveWallet(walletId: number): void {
  resetLockLifecycleStateForTests()
  useWalletStore.getState().resetWallet()
  useWalletStore.setState({
    activeWalletId: walletId,
    walletStatus: 'locked',
    networkMode: 'signet',
    addressType: AddressType.Taproot,
    accountId: 0,
  })
  syncLockLifecycleWithActiveWallet(walletId)
  syncLockLifecycleFromWalletStore()
}

describe('dropLeftoverLayer2Sessions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLockLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    getArkadeWorkerIfExists.mockReturnValue(null)
    getBarkWorkerIfExists.mockReturnValue(null)
    getArkadeLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'not-configured',
      networkMode: null,
      railScope: null,
      errorMessage: null,
    })
    getBarkLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'not-configured',
      networkMode: null,
      railScope: null,
      errorMessage: null,
      receiveKeyIndex: null,
    })
    getLightningWorkerIfExists.mockReturnValue(null)
    getLightningLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'not-configured',
      networkMode: null,
      railScope: null,
      errorMessage: null,
    })
    getLastLightningLoadParams.mockReturnValue(null)
    getLastArkadeLoadParams.mockReturnValue(null)
    getLastBarkLoadParams.mockReturnValue(null)
  })

  it('dropLeftoverLayer2Sessions tears down a leftover Arkade worker', () => {
    getArkadeWorkerIfExists.mockReturnValue({})

    dropLeftoverLayer2Sessions()

    expect(tearDownArkadeWorkerAndClientState).toHaveBeenCalledTimes(1)
    expect(abortBarkSessionForNetworkSwitch).not.toHaveBeenCalled()
  })

  it('dropLeftoverLayer2Sessions aborts a leftover Bark worker', () => {
    getBarkWorkerIfExists.mockReturnValue({})

    dropLeftoverLayer2Sessions()

    expect(abortBarkSessionForNetworkSwitch).toHaveBeenCalledTimes(1)
    expect(tearDownArkadeWorkerAndClientState).not.toHaveBeenCalled()
  })

  it('dropLeftoverLayer2Sessions terminates a leftover Lightning session', () => {
    getLightningWorkerIfExists.mockReturnValue({})
    getLightningLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 7, networkMode: 'signet' },
      errorMessage: null,
    })

    dropLeftoverLayer2Sessions()

    expect(terminateLightningWorker).toHaveBeenCalledTimes(1)
  })

  it('dropLeftoverLayer2Sessions leaves a forgotten Lightning worker running', () => {
    getLightningWorkerIfExists.mockReturnValue({})

    dropLeftoverLayer2Sessions()

    expect(terminateLightningWorker).not.toHaveBeenCalled()
  })

  it('leftover Lightning last-load params terminate the worker', () => {
    getLightningWorkerIfExists.mockReturnValue({})
    getLastLightningLoadParams.mockReturnValue({
      walletId: 7,
      networkMode: 'signet',
    })

    dropLeftoverLayer2Sessions()

    expect(terminateLightningWorker).toHaveBeenCalledTimes(1)
  })

  it('dropLeftoverLayer2Sessions keeps an unlocked Arkade session for the active wallet', () => {
    unlockActiveWallet(8)
    getArkadeWorkerIfExists.mockReturnValue({})
    getArkadeLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 8, networkMode: 'signet', arkadeAccountId: 'acct-8' },
      errorMessage: null,
    })

    dropLeftoverLayer2Sessions()

    expect(tearDownArkadeWorkerAndClientState).not.toHaveBeenCalled()
  })

  it('dropLeftoverLayer2Sessions drops an Arkade session that still belongs to the previous wallet', () => {
    unlockActiveWallet(8)
    getArkadeWorkerIfExists.mockReturnValue({})
    getArkadeLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 7, networkMode: 'signet', arkadeAccountId: 'acct-7' },
      errorMessage: null,
    })

    dropLeftoverLayer2Sessions()

    expect(tearDownArkadeWorkerAndClientState).toHaveBeenCalledTimes(1)
  })

  it('dropLeftoverLayer2Sessions keeps an unlocked Bark session for the active wallet', () => {
    unlockActiveWallet(8)
    getBarkWorkerIfExists.mockReturnValue({})
    getBarkLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 8, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 0,
    })

    dropLeftoverLayer2Sessions()

    expect(abortBarkSessionForNetworkSwitch).not.toHaveBeenCalled()
  })

  it('leftover Bark last-load params keep the active wallet session', () => {
    unlockActiveWallet(8)
    getBarkWorkerIfExists.mockReturnValue({})
    getBarkLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: null,
      errorMessage: null,
      receiveKeyIndex: 0,
    })
    getLastBarkLoadParams.mockReturnValue({
      walletId: 8,
      networkMode: 'signet',
    })

    dropLeftoverLayer2Sessions()

    expect(abortBarkSessionForNetworkSwitch).not.toHaveBeenCalled()
  })

  it('leftover Bark last-load params drop the previous wallet session', () => {
    unlockActiveWallet(8)
    getBarkWorkerIfExists.mockReturnValue({})
    getBarkLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: null,
      errorMessage: null,
      receiveKeyIndex: 0,
    })
    getLastBarkLoadParams.mockReturnValue({
      walletId: 7,
      networkMode: 'signet',
    })

    dropLeftoverLayer2Sessions()

    expect(abortBarkSessionForNetworkSwitch).toHaveBeenCalledTimes(1)
  })

  it('dropLeftoverLayer2Sessions drops a Bark session that still belongs to the previous wallet', () => {
    unlockActiveWallet(8)
    getBarkWorkerIfExists.mockReturnValue({})
    getBarkLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 7, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 0,
    })

    dropLeftoverLayer2Sessions()

    expect(abortBarkSessionForNetworkSwitch).toHaveBeenCalledTimes(1)
  })

  it('dropLeftoverLayer2Sessions keeps an unlocked Lightning session for the active wallet', () => {
    unlockActiveWallet(8)
    getLightningWorkerIfExists.mockReturnValue({})
    getLightningLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 8, networkMode: 'signet' },
      errorMessage: null,
    })

    dropLeftoverLayer2Sessions()

    expect(terminateLightningWorker).not.toHaveBeenCalled()
  })

  it('dropLeftoverLayer2Sessions drops a Lightning session that still belongs to the previous wallet', () => {
    unlockActiveWallet(8)
    getLightningWorkerIfExists.mockReturnValue({})
    getLightningLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 7, networkMode: 'signet' },
      errorMessage: null,
    })

    dropLeftoverLayer2Sessions()

    expect(terminateLightningWorker).toHaveBeenCalledTimes(1)
  })

  it('dropLeftoverLayer2Sessions still drops a live Arkade session while the wallet is locked', () => {
    lockActiveWallet(8)
    getArkadeWorkerIfExists.mockReturnValue({})
    getArkadeLoadLifecycleSnapshot.mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 8, networkMode: 'signet', arkadeAccountId: 'acct-8' },
      errorMessage: null,
    })

    dropLeftoverLayer2Sessions()

    expect(tearDownArkadeWorkerAndClientState).toHaveBeenCalledTimes(1)
  })
})
