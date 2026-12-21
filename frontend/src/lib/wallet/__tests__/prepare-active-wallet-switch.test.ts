import { beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'
import { useWalletStore } from '@/stores/walletStore'

const mockAwaitInFlightWalletSecretsWrites = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

const mockLockWalletKeepingKeyedDashboardMaps = vi.hoisted(() => vi.fn())

const mockSetActiveWallet = vi.hoisted(() => vi.fn())

const mockCloseArkadeSessionForWalletSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

const mockCloseBarkSessionForWalletChange = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

const mockCommitActiveDashboardScope = vi.hoisted(() => vi.fn())

const mockSyncLockLifecycleFromWalletStore = vi.hoisted(() => vi.fn())

const mockPurgeLightningConnectionsFromMemory = vi.hoisted(() => vi.fn())

const mockAwaitRailReconcilerIdle = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

const mockDropLeftoverLayer2Sessions = vi.hoisted(() => vi.fn())

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: mockAwaitInFlightWalletSecretsWrites,
}))

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  closeArkadeSessionForWalletSwitch: (...args: unknown[]) =>
    mockCloseArkadeSessionForWalletSwitch(...args),
}))

vi.mock('@/lib/bark/bark-session-service', () => ({
  closeBarkSessionForWalletChange: (...args: unknown[]) =>
    mockCloseBarkSessionForWalletChange(...args),
}))

vi.mock('@/lib/wallet/session/sync-active-dashboard-scopes', () => ({
  commitActiveDashboardScope: (...args: unknown[]) => mockCommitActiveDashboardScope(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', () => ({
  syncLockLifecycleFromWalletStore: (...args: unknown[]) =>
    mockSyncLockLifecycleFromWalletStore(...args),
}))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: (...args: unknown[]) => mockAwaitRailReconcilerIdle(...args),
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: (...args: unknown[]) => mockDropLeftoverLayer2Sessions(...args),
}))

vi.mock('@/stores/lightningStore', () => ({
  useLightningStore: {
    getState: vi.fn(() => ({
      purgeLightningConnectionsFromMemory: mockPurgeLightningConnectionsFromMemory,
    })),
  },
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: vi.fn(),
  },
}))

describe('prepareActiveWalletSwitch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCloseArkadeSessionForWalletSwitch.mockResolvedValue(undefined)

    vi.mocked(useWalletStore.getState).mockReturnValue({
      lockWalletKeepingKeyedDashboardMaps: mockLockWalletKeepingKeyedDashboardMaps,
      setActiveWallet: mockSetActiveWallet,
    } as ReturnType<typeof useWalletStore.getState>)
  })

  it('prepareActiveWalletSwitch store-locks without closing rails by hand', async () => {
    const callOrder: string[] = []

    mockAwaitInFlightWalletSecretsWrites.mockImplementation(async () => {
      callOrder.push('awaitSecrets')
    })
    mockLockWalletKeepingKeyedDashboardMaps.mockImplementation(() => {
      callOrder.push('lockWallet')
    })
    mockSetActiveWallet.mockImplementation(() => {
      callOrder.push('setActiveWallet')
    })
    mockSyncLockLifecycleFromWalletStore.mockImplementation(() => {
      callOrder.push('syncLockPhase')
    })
    mockCommitActiveDashboardScope.mockImplementation(() => {
      callOrder.push('commitDashboardScope')
    })
    mockAwaitRailReconcilerIdle.mockImplementation(async () => {
      callOrder.push('reconcilerIdle')
    })
    mockDropLeftoverLayer2Sessions.mockImplementation(() => {
      callOrder.push('dropLeftover')
    })

    await prepareActiveWalletSwitch(42)

    expect(mockCloseArkadeSessionForWalletSwitch).not.toHaveBeenCalled()
    expect(mockCloseBarkSessionForWalletChange).not.toHaveBeenCalled()
    expect(mockPurgeLightningConnectionsFromMemory).not.toHaveBeenCalled()
    expect(mockLockWalletKeepingKeyedDashboardMaps).toHaveBeenCalledOnce()
    expect(mockSetActiveWallet).toHaveBeenCalledWith(42)
    expect(mockCommitActiveDashboardScope).toHaveBeenCalledOnce()
    expect(callOrder).toEqual([
      'awaitSecrets',
      'lockWallet',
      'syncLockPhase',
      'setActiveWallet',
      'commitDashboardScope',
      'reconcilerIdle',
      'dropLeftover',
    ])
  })

  it('prepareActiveWalletSwitch drops leftover L2 sessions after reconciler idle', async () => {
    const callOrder: string[] = []
    mockAwaitRailReconcilerIdle.mockImplementation(async () => {
      callOrder.push('reconcilerIdle')
    })
    mockDropLeftoverLayer2Sessions.mockImplementation(() => {
      callOrder.push('dropLeftover')
    })

    await prepareActiveWalletSwitch(42)

    expect(callOrder).toEqual(['reconcilerIdle', 'dropLeftover'])
    expect(mockCloseArkadeSessionForWalletSwitch).not.toHaveBeenCalled()
    expect(mockCloseBarkSessionForWalletChange).not.toHaveBeenCalled()
  })
})
