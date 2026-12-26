import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useBarkEmergencyExitPersistedState } from '@/hooks/useBarkEmergencyExitPersistedState'
import { createTestQueryClient } from '@/test-utils/test-providers'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useWalletStore } from '@/stores/walletStore'
import {
  replaceBarkLoadLifecycleSnapshotForTests,
  resetBarkLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'

const workerMocks = vi.hoisted(() => ({
  readPendingEmergencyClaim: vi.fn(),
  readProceedAutomatically: vi.fn(),
  readEmergencyExitFeePrefs: vi.fn(),
  writeProceedAutomatically: vi.fn(),
  writeEmergencyExitMaxFeeRate: vi.fn(),
}))

vi.mock('@/workers/bark-factory', () => ({
  getBarkWorker: () => workerMocks,
}))

vi.mock('@/hooks/useOnchainFeeRateSelection', () => ({
  useOnchainFeeRateSelection: () => ({
    feePresetSelection: 'High',
    feeRateSatPerVb: 5,
    customFeeRate: '',
    useCustomFee: false,
    feeEstimatesRefreshing: false,
    presetSatPerVbByLabel: { Low: 1, Medium: 2, High: 5 },
    handleSelectFeePreset: vi.fn(),
    setCustomFeeRate: vi.fn(),
    handleSelectCustomMode: vi.fn(),
  }),
}))

function createWrapper() {
  const queryClient = createTestQueryClient()
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('useBarkEmergencyExitPersistedState', () => {
  beforeEach(() => {
    resetBarkLoadLifecycleStateForTests()
    resetLockLifecycleStateForTests()
    useFeatureStore.setState({ isBarkEnabled: true })
    useWalletStore.setState({
      activeWalletId: 1,
      walletStatus: 'unlocked',
      networkMode: 'signet',
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: useWalletStore.getState().addressType,
        accountId: 0,
      },
    })
    syncLockLifecycleFromWalletStore()
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: null,
      bark: { walletId: 1, networkMode: 'signet' },
    })
    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 1, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 0,
    })
    workerMocks.readPendingEmergencyClaim.mockResolvedValue(null)
    workerMocks.readProceedAutomatically.mockResolvedValue(false)
    workerMocks.readEmergencyExitFeePrefs.mockResolvedValue({
      feePresetLabel: 'High',
      maxFeeRateSatPerVb: null,
    })
    workerMocks.writeProceedAutomatically.mockReset()
    workerMocks.writeEmergencyExitMaxFeeRate.mockReset()
  })

  it('bark emergency-exit pref write after scope switch does not hit the new session', async () => {
    let resolveWrite: (() => void) | undefined
    workerMocks.writeProceedAutomatically.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve
        }),
    )

    const { result } = renderHook(() => useBarkEmergencyExitPersistedState(), {
      wrapper: createWrapper(),
    })
    result.current.onProceedAutomaticallyChange(true)
    await waitFor(() => expect(workerMocks.writeProceedAutomatically).toHaveBeenCalled())

    replaceBarkLoadLifecycleSnapshotForTests({
      loadPhase: 'loaded',
      networkMode: 'signet',
      railScope: { walletId: 2, networkMode: 'signet' },
      errorMessage: null,
      receiveKeyIndex: 0,
    })
    resolveWrite?.()
    await Promise.resolve()
    await Promise.resolve()

    expect(workerMocks.writeEmergencyExitMaxFeeRate).not.toHaveBeenCalled()
  })
})
