import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { renderWithProviders } from '@/test-utils/test-providers'
import { WalletRouteSecretsGate } from '@/components/WalletRouteSecretsGate'
import { useWalletStore, AddressType } from '@/stores/walletStore'
import { useNearZeroSecurityStore } from '@/stores/nearZeroSecurityStore'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleWithActiveWallet,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'
import { resetNetworkSwitchQueueForTests } from '@/lib/settings/network-switch-abort'
import type { QueryClient } from '@tanstack/react-query'

const {
  hydrateNearZeroSessionForWalletRoute,
  orchestrateBootstrapUnlock,
  walletSecretsSessionState,
  restoreNearZeroSecretsSessionForOperation,
  orchestrateOnchainLoad,
} = vi.hoisted(() => ({
  hydrateNearZeroSessionForWalletRoute: vi.fn(),
  orchestrateBootstrapUnlock: vi.fn(),
  walletSecretsSessionState: { active: false },
  restoreNearZeroSecretsSessionForOperation: vi.fn(),
  orchestrateOnchainLoad: vi.fn(),
}))

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    Outlet: () => <div data-testid="unlocked-content">Dashboard content</div>,
    useLocation: () => ({ pathname: '/wallet' }),
  }
})

vi.mock('@/lib/wallet/near-zero-wallet-hydration', () => ({
  hydrateNearZeroSessionForWalletRoute: (...args: unknown[]) =>
    hydrateNearZeroSessionForWalletRoute(...args),
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: async () => walletSecretsSessionState.active,
}))

vi.mock('@/lib/wallet/restore-near-zero-secrets-session', () => ({
  restoreNearZeroSecretsSessionForOperation: (...args: unknown[]) =>
    restoreNearZeroSecretsSessionForOperation(...args),
}))

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/session/sync-active-dashboard-scopes', () => ({
  commitActiveDashboardScope: vi.fn(),
}))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: vi.fn(),
}))

vi.mock('@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch', () => ({
  wrapUpOnchainBeforeDescriptorSwitch: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  shouldSkipOutgoingDescriptorSaveOnSyncError: () => true,
  exportChangesetForNetworkSwitch: vi.fn().mockResolvedValue('{}'),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateOnchainLoad: (...args: unknown[]) => orchestrateOnchainLoad(...args),
    onchainWasmStillHoldsOperationScope: () => true,
    publishOnchainLoadStarting: vi.fn(),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  orchestrateOnchainPostUnlockSync: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    isOnchainSaveBlockingLock: () => false,
  }
})

vi.mock('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    isArkadeSaveBlockingLock: () => false,
  }
})

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    isLightningSaveBlockingLock: () => false,
  }
})

vi.mock('@/lib/shared/opfs-writer-lock', () => ({
  withWalletWriterLock: async (work: () => Promise<unknown>) => work(),
}))

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateBootstrapUnlock: (...args: unknown[]) => orchestrateBootstrapUnlock(...args),
  }
})

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/db/database', () => ({
  getDatabase: () => ({}),
}))

vi.mock('@/db/hooks', () => ({
  useWallets: () => ({ data: [{ walletId: 1, name: 'Test Wallet', createdAt: '' }] }),
}))

describe('WalletUnlockOrNearZeroLoading near-zero hydration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetLockLifecycleStateForTests()
    resetNetworkSwitchQueueForTests()
    syncLockLifecycleWithActiveWallet(1)
    walletSecretsSessionState.active = true
    useNearZeroSecurityStore.setState({ active: true })
    useWalletStore.setState({
      activeWalletId: 1,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
      walletStatus: 'locked',
    })
    hydrateNearZeroSessionForWalletRoute.mockImplementation(async (queryClient: QueryClient) => {
      walletSecretsSessionState.active = true
      await queryClient.invalidateQueries({
        queryKey: ['wallet_db', 'wallet-secrets-session-active-probe'],
      })
      return true
    })
    orchestrateBootstrapUnlock.mockImplementation(async () => {
      useWalletStore.setState({ walletStatus: 'unlocked' })
    })
    restoreNearZeroSecretsSessionForOperation.mockImplementation(async () => {
      walletSecretsSessionState.active = true
      return true
    })
    orchestrateOnchainLoad.mockResolvedValue(undefined)
  })

  it('leaves Unlocking wallet after near-zero hydrate and bootstrap', async () => {
    renderWithProviders(<WalletRouteSecretsGate />)

    expect(screen.getByText('Unlocking wallet…')).toBeInTheDocument()

    await waitFor(() => {
      expect(hydrateNearZeroSessionForWalletRoute).toHaveBeenCalled()
    })

    await waitFor(() => {
      expect(screen.getByTestId('unlocked-content')).toBeInTheDocument()
    })
    expect(screen.queryByText('Unlocking wallet…')).not.toBeInTheDocument()
  })

  it('after wallet-route near-zero hydrate, cold-session switch does not leave Unlocking wallet spinner', async () => {
    renderWithProviders(<WalletRouteSecretsGate />)

    await waitFor(() => {
      expect(screen.getByTestId('unlocked-content')).toBeInTheDocument()
    })

    walletSecretsSessionState.active = false
    await prepareActiveWalletSwitch(2)

    expect(restoreNearZeroSecretsSessionForOperation).toHaveBeenCalledTimes(1)
    expect(orchestrateOnchainLoad).toHaveBeenCalledWith(
      expect.objectContaining({ walletId: 2 }),
    )
    expect(useWalletStore.getState().activeWalletId).toBe(2)
    expect(useWalletStore.getState().walletStatus).toBe('unlocked')
    expect(screen.getByTestId('unlocked-content')).toBeInTheDocument()
    expect(screen.queryByText('Unlocking wallet…')).not.toBeInTheDocument()
  })

  it('shows clear-site-data recovery when near-zero hydrate does not restore a session', async () => {
    hydrateNearZeroSessionForWalletRoute.mockResolvedValue(false)
    walletSecretsSessionState.active = false

    renderWithProviders(<WalletRouteSecretsGate />)

    await waitFor(() => {
      expect(
        screen.getByText(/clear this site's data in your browser settings/i),
      ).toBeInTheDocument()
    })
    expect(screen.queryByRole('dialog', { name: 'Unlock Wallet' })).not.toBeInTheDocument()
    expect(screen.queryByText('Unlocking wallet…')).not.toBeInTheDocument()
  })
})
