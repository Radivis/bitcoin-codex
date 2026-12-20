import { describe, expect, it } from 'vitest'
import {
  buildArkadeRailScope,
  resolveUnilateralExitJobOutpoints,
} from '@/lib/wallet/lifecycle/unilateral-exit-job-scope'

describe('unilateral-exit-job-scope', () => {
  it('buildArkadeRailScope rejects unsupported networks', () => {
    expect(buildArkadeRailScope(1, 'mainnet', 'conn-1')).not.toBeNull()
    expect(buildArkadeRailScope(1, 'lab', 'conn-1')).toBeNull()
  })

  it('resolveUnilateralExitJobOutpoints prefers lifecycle, then persisted, then fallback', () => {
    const lifecycle = [{ txid: 'aa'.repeat(32), vout: 0 }]
    const persisted = {
      selectedLeafOutpoints: [{ txid: 'bb'.repeat(32), vout: 1 }],
      currentStepRelayedSinceUnix: null,
      jobStartedAtUnix: 1_700_000_000,
    }
    const fallback = [{ txid: 'cc'.repeat(32), vout: 2 }]

    expect(
      resolveUnilateralExitJobOutpoints({
        lifecycleOutpoints: lifecycle,
        persistedJob: persisted,
        fallbackOutpoints: fallback,
      }),
    ).toEqual(lifecycle)

    expect(
      resolveUnilateralExitJobOutpoints({
        lifecycleOutpoints: [],
        persistedJob: persisted,
        fallbackOutpoints: fallback,
      }),
    ).toEqual(persisted.selectedLeafOutpoints)

    expect(
      resolveUnilateralExitJobOutpoints({
        lifecycleOutpoints: [],
        fallbackOutpoints: fallback,
      }),
    ).toEqual(fallback)
  })
})
