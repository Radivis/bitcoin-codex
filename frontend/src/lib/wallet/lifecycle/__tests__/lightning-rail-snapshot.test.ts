import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator', () => ({
  getLightningLoadLifecycleSnapshot: vi.fn(() => ({
    loadPhase: 'loaded',
    networkMode: 'signet',
    railScope: { walletId: 1, networkMode: 'signet' },
    errorMessage: null,
  })),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator', () => ({
  getLightningSyncLifecycleSnapshot: vi.fn(() => ({ syncPhase: 'not-syncing', railScope: null })),
}))

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', () => ({
  getLightningSaveLifecycleSnapshot: vi.fn(() => ({
    savePhase: 'not-saving',
    errorMessage: null,
    railScope: null,
  })),
}))

import { getLightningLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/lightning-load-lifecycle-orchestrator'
import { getLightningSyncLifecycleSnapshot } from '@/lib/wallet/lifecycle/lightning-sync-lifecycle-orchestrator'
import { getLightningSaveLifecycleSnapshot } from '@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator'
import { getLightningRailSnapshot } from '@/lib/wallet/lifecycle/lightning-rail-snapshot'
import { useDashboardStore } from '@/stores/dashboardStore'

describe('lightning-rail-snapshot', () => {
  beforeEach(() => {
    vi.mocked(getLightningLoadLifecycleSnapshot).mockReturnValue({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 1, networkMode: 'signet' },
      errorMessage: null,
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: { walletId: 1, networkMode: 'signet' },
      arkade: null,
      bark: null,
    })
    vi.mocked(getLightningSyncLifecycleSnapshot).mockReturnValue({
      syncPhase: 'syncing',
      railScope: { walletId: 1, networkMode: 'signet' },
    })
    vi.mocked(getLightningSaveLifecycleSnapshot).mockReturnValue({
      savePhase: 'not-saving',
      errorMessage: null,
      railScope: { walletId: 1, networkMode: 'signet' },
    })
  })

  it('getLightningRailSnapshot reflects three phases', () => {
    expect(getLightningRailSnapshot()).toEqual({
      loadPhase: 'loaded',
      syncPhase: 'syncing',
      savePhase: 'not-saving',
    })
  })

  it('returns not-configured sync/save when load not-configured', () => {
    vi.mocked(getLightningLoadLifecycleSnapshot).mockReturnValue({
      loadPhase: 'not-configured',
      networkMode: null,
      railScope: null,
      errorMessage: null,
    })

    expect(getLightningRailSnapshot()).toEqual({
      loadPhase: 'not-configured',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    })
  })

  it('getLightningRailSnapshot is not-configured when snapshot scope differs from active scope', () => {
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: { walletId: 2, networkMode: 'signet' },
      arkade: null,
      bark: null,
    })

    expect(getLightningRailSnapshot()).toEqual({
      loadPhase: 'not-configured',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    })
  })

  it('getLightningRailSnapshot hides sync/save from another Lightning scope', () => {
    vi.mocked(getLightningSyncLifecycleSnapshot).mockReturnValue({
      syncPhase: 'sync-error',
      railScope: { walletId: 2, networkMode: 'signet' },
    })
    vi.mocked(getLightningSaveLifecycleSnapshot).mockReturnValue({
      savePhase: 'saving',
      errorMessage: null,
      railScope: { walletId: 2, networkMode: 'signet' },
    })

    expect(getLightningRailSnapshot()).toEqual({
      loadPhase: 'loaded',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    })
  })
})
