import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dropLeftoverLayer2Sessions } from '@/lib/wallet/session/drop-leftover-layer2-sessions'

const getArkadeWorkerIfExists = vi.hoisted(() => vi.fn())
const getBarkWorkerIfExists = vi.hoisted(() => vi.fn())
const tearDownArkadeWorkerAndClientState = vi.hoisted(() => vi.fn())
const abortBarkSessionForNetworkSwitch = vi.hoisted(() => vi.fn())
const getArkadeLoadLifecycleSnapshot = vi.hoisted(() => vi.fn())
const getBarkLoadLifecycleSnapshot = vi.hoisted(() => vi.fn())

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
})
