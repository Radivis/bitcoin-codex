import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/stores/walletStore'
import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'
import {
  inFlightWalletSwitchTarget,
  resetNetworkSwitchQueueForTests,
} from '@/lib/settings/network-switch-abort'
import { useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useReceiveStore } from '@/stores/receiveStore'
import type { LightningInvoice } from '@/stores/lightningStore'
import { OnchainSaveBlockingLockError } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import { ArkadeSaveBlockingLockError } from '@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator'
import { LightningSaveBlockingLockError } from '@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator'
import { WalletUnlockRequiredError } from '@/lib/wallet/require-unlocked-wallet'
import {
  loadingTargetWalletMessage,
  savingPreviousWalletMessage,
  syncingTargetWalletMessage,
} from '@/lib/wallet/wallet-switch-status-messages'

const mockAwaitInFlightWalletSecretsWrites = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

const mockLockWallet = vi.hoisted(() => vi.fn())

const mockSetActiveWallet = vi.hoisted(() => vi.fn())

const mockCloseArkadeSessionForWalletSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

const mockCloseBarkSessionForWalletChange = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

const mockCommitActiveDashboardScope = vi.hoisted(() => vi.fn())

const mockAwaitRailReconcilerIdle = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

const mockDropLeftoverLayer2Sessions = vi.hoisted(() => vi.fn())

const mockWrapUpOnchainBeforeDescriptorSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

const mockShouldSkipOutgoingDescriptorSaveOnSyncError = vi.hoisted(() => vi.fn(() => false))

const mockOutgoingChangesetPersistScope = vi.hoisted(() =>
  vi.fn((scope: unknown) => scope),
)

const mockExportChangesetForNetworkSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue('{"wallet":1}'),
)

const mockUpdateDescriptorWalletChangeset = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

const mockIsOnchainSaveBlockingLock = vi.hoisted(() => vi.fn(() => false))
const mockIsArkadeSaveBlockingLock = vi.hoisted(() => vi.fn(() => false))
const mockIsLightningSaveBlockingLock = vi.hoisted(() => vi.fn(() => false))

const mockOrchestrateOnchainLoad = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockOrchestrateOnchainPostUnlockSync = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

const mockWithWalletWriterLock = vi.hoisted(() =>
  vi.fn(async (work: () => Promise<unknown>) => work()),
)

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: mockAwaitInFlightWalletSecretsWrites,
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  isWalletSecretsSessionActive: async () => true,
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

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: (...args: unknown[]) => mockAwaitRailReconcilerIdle(...args),
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: (...args: unknown[]) => mockDropLeftoverLayer2Sessions(...args),
}))

vi.mock('@/lib/wallet/lifecycle/wrap-up-rails-for-network-switch', () => ({
  wrapUpOnchainBeforeDescriptorSwitch: (...args: unknown[]) =>
    mockWrapUpOnchainBeforeDescriptorSwitch(...args),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  shouldSkipOutgoingDescriptorSaveOnSyncError: () =>
    mockShouldSkipOutgoingDescriptorSaveOnSyncError(),
  exportChangesetForNetworkSwitch: (...args: unknown[]) =>
    mockExportChangesetForNetworkSwitch(...args),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  outgoingChangesetPersistScope: (scope: unknown) => mockOutgoingChangesetPersistScope(scope),
  orchestrateOnchainLoad: (...args: unknown[]) => mockOrchestrateOnchainLoad(...args),
  onchainWasmStillHoldsOperationScope: () => true,
  publishOnchainLoadStarting: vi.fn(),
}))

vi.mock('@/lib/wallet/descriptor-wallet-manager', () => ({
  updateDescriptorWalletChangeset: (...args: unknown[]) =>
    mockUpdateDescriptorWalletChangeset(...args),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    isOnchainSaveBlockingLock: () => mockIsOnchainSaveBlockingLock(),
  }
})

vi.mock('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/arkade-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    isArkadeSaveBlockingLock: () => mockIsArkadeSaveBlockingLock(),
  }
})

vi.mock('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/lightning-save-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    isLightningSaveBlockingLock: () => mockIsLightningSaveBlockingLock(),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  orchestrateOnchainPostUnlockSync: (...args: unknown[]) =>
    mockOrchestrateOnchainPostUnlockSync(...args),
}))

vi.mock('@/lib/shared/opfs-writer-lock', () => ({
  withWalletWriterLock: (work: () => Promise<unknown>) => mockWithWalletWriterLock(work),
}))

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: vi.fn(),
    },
    getCommittedNetworkMode: () => 'signet',
    getCommittedAddressType: () => actual.AddressType.Taproot,
    getCommittedAccountId: () => 0,
  }
})

const walletStoreState = {
  activeWalletId: 1 as number | null,
  walletStatus: 'unlocked' as 'unlocked' | 'locked',
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
  loadedDescriptorWallet: {
    networkMode: 'signet' as const,
    addressType: AddressType.Taproot,
    accountId: 0,
  },
  lockWallet: mockLockWallet,
  setActiveWallet: mockSetActiveWallet,
}

async function waitUntilWalletSwitchTargets(walletId: number): Promise<void> {
  await vi.waitFor(() => {
    expect(inFlightWalletSwitchTarget()).toBe(walletId)
  })
}

describe('prepareActiveWalletSwitch', () => {
  beforeEach(() => {
    resetNetworkSwitchQueueForTests()
    vi.clearAllMocks()
    mockAwaitInFlightWalletSecretsWrites.mockResolvedValue(undefined)
    useDashboardStore.setState({ dashboardSwitchLoading: null })
    useReceiveStore.setState({ activeInvoice: null, sessionInvoices: [] })
    mockWrapUpOnchainBeforeDescriptorSwitch.mockResolvedValue(undefined)
    mockShouldSkipOutgoingDescriptorSaveOnSyncError.mockReturnValue(false)
    mockOutgoingChangesetPersistScope.mockImplementation((scope: unknown) => scope)
    mockExportChangesetForNetworkSwitch.mockResolvedValue('{"wallet":1}')
    mockUpdateDescriptorWalletChangeset.mockResolvedValue(undefined)
    mockIsOnchainSaveBlockingLock.mockReturnValue(false)
    mockIsArkadeSaveBlockingLock.mockReturnValue(false)
    mockIsLightningSaveBlockingLock.mockReturnValue(false)
    mockOrchestrateOnchainLoad.mockResolvedValue(undefined)
    mockOrchestrateOnchainPostUnlockSync.mockResolvedValue(undefined)
    mockAwaitRailReconcilerIdle.mockResolvedValue(undefined)
    mockWithWalletWriterLock.mockImplementation(async (work: () => Promise<unknown>) => work())
    walletStoreState.activeWalletId = 1
    walletStoreState.walletStatus = 'unlocked'
    mockSetActiveWallet.mockImplementation((walletId: number) => {
      walletStoreState.activeWalletId = walletId
    })
    vi.mocked(useWalletStore.getState).mockReturnValue(
      walletStoreState as unknown as ReturnType<typeof useWalletStore.getState>,
    )
  })

  it('prepareActiveWalletSwitch wraps up and persists before changing wallet id', async () => {
    const callOrder: string[] = []
    mockWrapUpOnchainBeforeDescriptorSwitch.mockImplementation(async () => {
      callOrder.push('wrapUp')
    })
    mockUpdateDescriptorWalletChangeset.mockImplementation(async () => {
      callOrder.push('persist')
    })
    mockSetActiveWallet.mockImplementation((walletId: number) => {
      walletStoreState.activeWalletId = walletId
      callOrder.push('setActiveWallet')
    })
    mockOrchestrateOnchainLoad.mockImplementation(async () => {
      callOrder.push('loadWasm')
    })

    await prepareActiveWalletSwitch(42)

    expect(callOrder.indexOf('wrapUp')).toBeGreaterThanOrEqual(0)
    expect(callOrder.indexOf('persist')).toBeGreaterThan(callOrder.indexOf('wrapUp'))
    expect(callOrder.indexOf('setActiveWallet')).toBeGreaterThan(callOrder.indexOf('persist'))
    expect(mockUpdateDescriptorWalletChangeset).toHaveBeenCalledWith({
      walletId: 1,
      network: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      changesetJson: '{"wallet":1}',
    })
  })

  it('prepareActiveWalletSwitch persist failure does not change wallet id', async () => {
    mockUpdateDescriptorWalletChangeset.mockRejectedValue(new Error('disk full'))

    await expect(prepareActiveWalletSwitch(42)).rejects.toThrow('disk full')

    expect(mockSetActiveWallet).not.toHaveBeenCalled()
    expect(walletStoreState.activeWalletId).toBe(1)
    expect(mockOrchestrateOnchainLoad).not.toHaveBeenCalled()
  })

  it('prepareActiveWalletSwitch skips persist on sync-error', async () => {
    mockShouldSkipOutgoingDescriptorSaveOnSyncError.mockReturnValue(true)

    await prepareActiveWalletSwitch(42)

    expect(mockExportChangesetForNetworkSwitch).not.toHaveBeenCalled()
    expect(mockUpdateDescriptorWalletChangeset).not.toHaveBeenCalled()
    expect(mockSetActiveWallet).toHaveBeenCalledWith(42)
  })

  it('wallet switch skips saving copy when persist is skipped on sync-error', async () => {
    mockShouldSkipOutgoingDescriptorSaveOnSyncError.mockReturnValue(true)
    const onPhase = vi.fn()

    await prepareActiveWalletSwitch(42, {
      destinationWalletName: 'Beta',
      outgoingWalletName: 'Alpha',
      onPhase,
    })

    expect(onPhase.mock.calls.map((call) => String(call[0]))).toEqual([
      loadingTargetWalletMessage('Beta'),
      syncingTargetWalletMessage('Beta'),
    ])
  })

  it('prepareActiveWalletSwitch while locked does not change wallet id or load WASM', async () => {
    walletStoreState.walletStatus = 'locked'

    await expect(prepareActiveWalletSwitch(42)).rejects.toBeInstanceOf(
      WalletUnlockRequiredError,
    )

    expect(mockSetActiveWallet).not.toHaveBeenCalled()
    expect(walletStoreState.activeWalletId).toBe(1)
    expect(mockOrchestrateOnchainLoad).not.toHaveBeenCalled()
    expect(mockWrapUpOnchainBeforeDescriptorSwitch).not.toHaveBeenCalled()
  })

  it('prepareActiveWalletSwitch save-error blocks switch', async () => {
    mockIsOnchainSaveBlockingLock.mockReturnValue(true)

    await expect(prepareActiveWalletSwitch(42)).rejects.toBeInstanceOf(
      OnchainSaveBlockingLockError,
    )

    expect(mockSetActiveWallet).not.toHaveBeenCalled()
    expect(mockWrapUpOnchainBeforeDescriptorSwitch).not.toHaveBeenCalled()
  })

  it('prepareActiveWalletSwitch Arkade save-error blocks switch', async () => {
    mockIsArkadeSaveBlockingLock.mockReturnValue(true)

    await expect(prepareActiveWalletSwitch(42)).rejects.toBeInstanceOf(
      ArkadeSaveBlockingLockError,
    )

    expect(mockSetActiveWallet).not.toHaveBeenCalled()
    expect(walletStoreState.activeWalletId).toBe(1)
    expect(mockWrapUpOnchainBeforeDescriptorSwitch).not.toHaveBeenCalled()
  })

  it('prepareActiveWalletSwitch Lightning save-error blocks switch', async () => {
    mockIsLightningSaveBlockingLock.mockReturnValue(true)

    await expect(prepareActiveWalletSwitch(42)).rejects.toBeInstanceOf(
      LightningSaveBlockingLockError,
    )

    expect(mockSetActiveWallet).not.toHaveBeenCalled()
    expect(walletStoreState.activeWalletId).toBe(1)
    expect(mockWrapUpOnchainBeforeDescriptorSwitch).not.toHaveBeenCalled()
  })

  it('committed wallet switch clears Lightning receive invoices', async () => {
    const invoice: LightningInvoice = {
      bolt11: 'lnbc1previouswalletinvoice',
      paymentHash: 'hash-previous',
      amountSats: 1000,
      description: 'previous wallet',
      expirySeconds: 3600,
      createdAt: '2026-01-01T00:00:00.000Z',
      status: 'pending',
    }
    useReceiveStore.setState({ activeInvoice: invoice, sessionInvoices: [invoice] })

    await prepareActiveWalletSwitch(42)

    expect(useReceiveStore.getState().activeInvoice).toBeNull()
    expect(useReceiveStore.getState().sessionInvoices).toEqual([])
  })

  it('aborted wallet switch keeps Lightning receive invoices', async () => {
    const invoice: LightningInvoice = {
      bolt11: 'lnbc1previouswalletinvoice',
      paymentHash: 'hash-previous',
      amountSats: 1000,
      description: 'previous wallet',
      expirySeconds: 3600,
      createdAt: '2026-01-01T00:00:00.000Z',
      status: 'pending',
    }
    useReceiveStore.setState({ activeInvoice: invoice, sessionInvoices: [invoice] })
    mockOrchestrateOnchainLoad.mockRejectedValueOnce(new Error('target load failed'))

    await expect(prepareActiveWalletSwitch(42)).rejects.toThrow('target load failed')

    expect(useReceiveStore.getState().activeInvoice?.bolt11).toBe(invoice.bolt11)
    expect(useReceiveStore.getState().sessionInvoices).toHaveLength(1)
  })

  it('prepareActiveWalletSwitch loads the target wallet after changing id', async () => {
    const callOrder: string[] = []
    mockSetActiveWallet.mockImplementation((walletId: number) => {
      walletStoreState.activeWalletId = walletId
      callOrder.push('setActiveWallet')
    })
    mockOrchestrateOnchainLoad.mockImplementation(async () => {
      callOrder.push('loadWasm')
    })
    mockOrchestrateOnchainPostUnlockSync.mockImplementation(async () => {
      callOrder.push('postUnlock')
    })

    await prepareActiveWalletSwitch(42)

    expect(mockOrchestrateOnchainLoad).toHaveBeenCalledWith({
      walletId: 42,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      clearLastSyncTime: true,
      signal: expect.any(AbortSignal),
    })
    expect(callOrder.indexOf('loadWasm')).toBeGreaterThan(callOrder.indexOf('setActiveWallet'))
    expect(mockOrchestrateOnchainPostUnlockSync).toHaveBeenCalledWith({
      walletId: 42,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('prepareActiveWalletSwitch load failure restores the outgoing wallet', async () => {
    mockOrchestrateOnchainLoad
      .mockRejectedValueOnce(new Error('target load failed'))
      .mockResolvedValueOnce(undefined)

    await expect(prepareActiveWalletSwitch(42)).rejects.toThrow('target load failed')

    expect(mockSetActiveWallet).toHaveBeenNthCalledWith(1, 42)
    expect(mockSetActiveWallet).toHaveBeenNthCalledWith(2, 1)
    expect(mockOrchestrateOnchainLoad).toHaveBeenLastCalledWith({
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      clearLastSyncTime: true,
    })
  })

  it('load-failure restore still starts Esplora for the outgoing wallet', async () => {
    mockOrchestrateOnchainLoad
      .mockRejectedValueOnce(new Error('target load failed'))
      .mockResolvedValueOnce(undefined)

    await expect(prepareActiveWalletSwitch(42)).rejects.toThrow('target load failed')

    expect(mockOrchestrateOnchainPostUnlockSync).toHaveBeenCalledWith({
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('abort restore does not start Esplora for the outgoing wallet', async () => {
    let releaseLoad: (() => void) | undefined
    mockOrchestrateOnchainLoad.mockImplementation(async (params: { walletId: number }) => {
      if (params.walletId === 42 && releaseLoad == null) {
        await new Promise<void>((resolve) => {
          releaseLoad = resolve
        })
      }
    })

    const firstSwitch = prepareActiveWalletSwitch(42)
    await vi.waitFor(() => {
      expect(releaseLoad).toBeTypeOf('function')
    })
    const secondSwitch = prepareActiveWalletSwitch(43)
    await waitUntilWalletSwitchTargets(43)
    releaseLoad?.()
    await Promise.allSettled([firstSwitch, secondSwitch])

    expect(mockOrchestrateOnchainPostUnlockSync).not.toHaveBeenCalledWith(
      expect.objectContaining({ walletId: 1 }),
    )
    expect(mockOrchestrateOnchainPostUnlockSync).toHaveBeenCalledWith({
      walletId: 43,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('abort during reconciler idle restores the outgoing wallet and skips leftover drop', async () => {
    let releaseIdle: (() => void) | undefined
    mockAwaitRailReconcilerIdle.mockImplementation(async () => {
      if (releaseIdle == null && walletStoreState.activeWalletId === 42) {
        await new Promise<void>((resolve) => {
          releaseIdle = resolve
        })
      }
    })

    const firstSwitch = prepareActiveWalletSwitch(42)
    await vi.waitFor(() => {
      expect(releaseIdle).toBeTypeOf('function')
    })
    const secondSwitch = prepareActiveWalletSwitch(43)
    await waitUntilWalletSwitchTargets(43)
    releaseIdle?.()
    await Promise.allSettled([firstSwitch, secondSwitch])

    expect(mockSetActiveWallet.mock.calls.map((call) => call[0])).toEqual([42, 1, 43])
    expect(mockDropLeftoverLayer2Sessions).toHaveBeenCalledTimes(1)
    expect(walletStoreState.activeWalletId).toBe(43)
  })

  it('prepareActiveWalletSwitch stays unlocked and does not store-lock', async () => {
    const callOrder: string[] = []

    mockAwaitInFlightWalletSecretsWrites.mockImplementation(async () => {
      callOrder.push('awaitSecrets')
    })
    mockWrapUpOnchainBeforeDescriptorSwitch.mockImplementation(async () => {
      callOrder.push('wrapUp')
    })
    mockUpdateDescriptorWalletChangeset.mockImplementation(async () => {
      callOrder.push('persist')
    })
    mockLockWallet.mockImplementation(() => {
      callOrder.push('lockWallet')
    })
    mockSetActiveWallet.mockImplementation((walletId: number) => {
      walletStoreState.activeWalletId = walletId
      callOrder.push('setActiveWallet')
    })
    mockOrchestrateOnchainLoad.mockImplementation(async () => {
      callOrder.push('loadWasm')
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
    expect(mockLockWallet).not.toHaveBeenCalled()
    expect(walletStoreState.walletStatus).toBe('unlocked')
    expect(mockSetActiveWallet).toHaveBeenCalledWith(42)
    expect(mockCommitActiveDashboardScope).toHaveBeenCalledOnce()
    expect(callOrder).toEqual([
      'awaitSecrets',
      'wrapUp',
      'persist',
      'setActiveWallet',
      'loadWasm',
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

  it('wallet switch begins the destination placeholder and ends it for its own signal', async () => {
    let loadingDuringSwitch: ReturnType<typeof useDashboardStore.getState>['dashboardSwitchLoading'] =
      null
    mockOrchestrateOnchainLoad.mockImplementation(async () => {
      loadingDuringSwitch = useDashboardStore.getState().dashboardSwitchLoading
    })

    await prepareActiveWalletSwitch(42, {
      destinationWalletName: 'Beta',
      outgoingWalletName: 'Alpha',
    })

    expect(loadingDuringSwitch).toEqual(
      expect.objectContaining({
        networkMode: 'signet',
        includeLayer2Rails: true,
        walletName: 'Beta',
      }),
    )
    expect(useDashboardStore.getState().dashboardSwitchLoading).toBeNull()
  })

  it('wallet switch reports save, load, and background sync phases', async () => {
    const onPhase = vi.fn()

    await prepareActiveWalletSwitch(42, {
      destinationWalletName: 'Beta',
      outgoingWalletName: 'Alpha',
      onPhase,
    })

    expect(onPhase.mock.calls.map((call) => String(call[0]))).toEqual([
      savingPreviousWalletMessage('Alpha'),
      loadingTargetWalletMessage('Beta'),
      syncingTargetWalletMessage('Beta'),
    ])
  })

  it('an aborted wallet switch does not clear the successor placeholder', async () => {
    let releaseFirstLoad: (() => void) | undefined
    let releaseSecondLoad: (() => void) | undefined
    mockOrchestrateOnchainLoad.mockImplementation(async () => {
      if (walletStoreState.activeWalletId === 42 && releaseFirstLoad == null) {
        await new Promise<void>((resolve) => {
          releaseFirstLoad = resolve
        })
      }
      if (walletStoreState.activeWalletId === 43 && releaseSecondLoad == null) {
        await new Promise<void>((resolve) => {
          releaseSecondLoad = resolve
        })
      }
    })

    const firstSwitch = prepareActiveWalletSwitch(42, { destinationWalletName: 'Beta' })
    await vi.waitFor(() => {
      expect(releaseFirstLoad).toBeTypeOf('function')
    })
    const secondSwitch = prepareActiveWalletSwitch(43, { destinationWalletName: 'Gamma' })
    await waitUntilWalletSwitchTargets(43)
    releaseFirstLoad?.()
    await vi.waitFor(() => {
      expect(releaseSecondLoad).toBeTypeOf('function')
    })

    expect(useDashboardStore.getState().dashboardSwitchLoading).toEqual(
      expect.objectContaining({
        walletName: 'Gamma',
        includeLayer2Rails: true,
      }),
    )

    releaseSecondLoad?.()
    await Promise.allSettled([firstSwitch, secondSwitch])

    expect(useDashboardStore.getState().dashboardSwitchLoading).toBeNull()
    expect(walletStoreState.activeWalletId).toBe(43)
  })
})
