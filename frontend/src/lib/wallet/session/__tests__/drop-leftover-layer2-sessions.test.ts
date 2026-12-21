import { beforeEach, describe, expect, it, vi } from 'vitest'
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
}))

vi.mock('@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator', () => ({
  getBarkLoadLifecycleSnapshot: () => getBarkLoadLifecycleSnapshot(),
}))

vi.mock('@/workers/lightning/factory', () => ({
  getLightningWorkerIfExists: () => getLightningWorkerIfExists(),
  terminateLightningWorker: () => terminateLightningWorker(),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  getLightningLoadLifecycleSnapshot: () => getLightningLoadLifecycleSnapshot(),
  getLastLightningLoadParams: () => getLastLightningLoadParams(),
}))

describe('dropLeftoverLayer2Sessions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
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
})
