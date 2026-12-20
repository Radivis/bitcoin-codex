import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  getArkadeLoadLifecycleSnapshot: vi.fn(() => ({
    loadPhase: 'loaded',
    networkMode: 'mutinynet',
    railScope: { walletId: 1, networkMode: 'mutinynet', arkadeAccountId: 'c1' },
    errorMessage: null,
  })),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator', () => ({
  getArkadeSyncLifecycleSnapshot: vi.fn(() => ({
    syncPhase: 'not-syncing',
    railScope: null,
    errorMessage: null,
    warningMessages: [],
  })),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator', () => ({
  getArkadeSaveLifecycleSnapshot: vi.fn(() => ({ savePhase: 'not-saving', errorMessage: null, railScope: null })),
}))

import { getArkadeLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { getArkadeSyncLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-sync-lifecycle-orchestrator'
import { getArkadeSaveLifecycleSnapshot } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import { getArkadeRailSnapshot } from '@/lib/wallet/lifecycle/arkade-rail-snapshot'
import { useDashboardStore } from '@/stores/dashboardStore'

describe('arkade-rail-snapshot', () => {
  beforeEach(() => {
    vi.mocked(getArkadeLoadLifecycleSnapshot).mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'mutinynet',
      railScope: { walletId: 1, networkMode: 'mutinynet', arkadeAccountId: 'c1' },
      errorMessage: null,
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: { walletId: 1, networkMode: 'mutinynet', arkadeAccountId: 'c1' },
      bark: null,
    })
    vi.mocked(getArkadeSyncLifecycleSnapshot).mockReturnValue({
      syncPhase: 'syncing',
      railScope: { walletId: 1, networkMode: 'mutinynet', arkadeAccountId: 'c1' },
      errorMessage: null,
      warningMessages: [],
    })
    vi.mocked(getArkadeSaveLifecycleSnapshot).mockReturnValue({
      savePhase: 'not-saving',
      errorMessage: null,
      railScope: { walletId: 1, networkMode: 'mutinynet', arkadeAccountId: 'c1' },
    })
  })

  it('getArkadeRailSnapshot reflects three phases', () => {
    expect(getArkadeRailSnapshot()).toEqual({
      loadPhase: 'loaded',
      syncPhase: 'syncing',
      savePhase: 'not-saving',
    })
  })

  it('returns not-configured sync/save when load not-configured', () => {
    vi.mocked(getArkadeLoadLifecycleSnapshot).mockReturnValue({
      loadPhase: 'not-configured',
      networkMode: null,
      railScope: null,
      errorMessage: null,
    })

    expect(getArkadeRailSnapshot()).toEqual({
      loadPhase: 'not-configured',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    })
  })

  it('getArkadeRailSnapshot is not-configured when snapshot scope differs from active scope', () => {
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: { walletId: 2, networkMode: 'mutinynet', arkadeAccountId: 'c2' },
      bark: null,
    })

    expect(getArkadeRailSnapshot()).toEqual({
      loadPhase: 'not-configured',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    })
  })

  it('getArkadeRailSnapshot hides sync/save from another Arkade scope', () => {
    vi.mocked(getArkadeSyncLifecycleSnapshot).mockReturnValue({
      syncPhase: 'sync-error',
      railScope: { walletId: 2, networkMode: 'mutinynet', arkadeAccountId: 'c2' },
      errorMessage: 'previous wallet failed',
      warningMessages: [],
    })
    vi.mocked(getArkadeSaveLifecycleSnapshot).mockReturnValue({
      savePhase: 'saving',
      errorMessage: null,
      railScope: { walletId: 2, networkMode: 'mutinynet', arkadeAccountId: 'c2' },
    })

    expect(getArkadeRailSnapshot()).toEqual({
      loadPhase: 'loaded',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    })
  })
})
