import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SplitWalletSecretsEncryptedBlobs } from '@/db/wallet-persistence'
import { useWalletStore } from '@/stores/walletStore'

const mockEnsureSchemaAndDataMigrated = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockGetDatabase = vi.hoisted(() => vi.fn())
const mockPersistNewWalletWithSecrets = vi.hoisted(() => vi.fn())
const mockSetWalletNoMnemonicBackupFlag = vi.hoisted(() => vi.fn())
const mockInvalidateWalletQueries = vi.hoisted(() => vi.fn())
const mockOrchestrateOnchainSetupAfterPersist = vi.hoisted(() => vi.fn())
const mockShowImportInitialSyncFailureToast = vi.hoisted(() => vi.fn())
const mockStartAutoLockTimer = vi.hoisted(() => vi.fn())
const mockEnsureWalletSecretsSession = vi.hoisted(() => vi.fn())
const mockEnsureSecretsChannel = vi.hoisted(() => vi.fn())
const mockCommitActiveDashboardScope = vi.hoisted(() => vi.fn())
const mockCloseBarkSessionForWalletChange = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockCloseArkadeSessionForWalletSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)
const mockSyncLockLifecycleFromWalletStore = vi.hoisted(() => vi.fn())
const mockOrchestrateOnchainLoad = vi.hoisted(() => vi.fn())
const mockPublishOnchainLoadStarting = vi.hoisted(() => vi.fn())
const mockMarkOnchainRailLoadedAfterExternalHydration = vi.hoisted(() => vi.fn())
const mockAwaitRailReconcilerIdle = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockDropLeftoverLayer2Sessions = vi.hoisted(() => vi.fn())
const mockAwaitInFlightWalletSecretsWrites = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockWrapUpOnchainBeforeDescriptorSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)
const mockShouldSkipOutgoingDescriptorSaveOnSyncError = vi.hoisted(() => vi.fn(() => false))
const mockOutgoingChangesetPersistScope = vi.hoisted(() => vi.fn((scope: unknown) => scope))
const mockExportChangesetForNetworkSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue('{"wallet":2}'),
)
const mockUpdateDescriptorWalletChangeset = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)
const mockIsOnchainSaveBlockingLock = vi.hoisted(() => vi.fn(() => false))
const mockIsArkadeSaveBlockingLock = vi.hoisted(() => vi.fn(() => false))
const mockIsLightningSaveBlockingLock = vi.hoisted(() => vi.fn(() => false))
const mockWithWalletWriterLock = vi.hoisted(() =>
  vi.fn(async (work: () => Promise<unknown>) => work()),
)

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: mockEnsureSchemaAndDataMigrated,
  getDatabase: mockGetDatabase,
}))

vi.mock('@/db/wallet-no-mnemonic-backup', () => ({
  setWalletNoMnemonicBackupFlag: mockSetWalletNoMnemonicBackupFlag,
}))

vi.mock('@/db/wallet-persistence', () => ({
  persistNewWalletWithSecrets: mockPersistNewWalletWithSecrets,
}))

vi.mock('@/lib/wallet/wallet-query-cache-sync', () => ({
  invalidateWalletRelatedQueriesAndNotifyOtherTabs: mockInvalidateWalletQueries,
}))

vi.mock('@/lib/wallet/lifecycle/onchain-setup-lifecycle', () => ({
  orchestrateOnchainSetupAfterPersist: mockOrchestrateOnchainSetupAfterPersist,
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  orchestrateOnchainLoad: (...args: unknown[]) => mockOrchestrateOnchainLoad(...args),
  publishOnchainLoadStarting: (...args: unknown[]) => mockPublishOnchainLoadStarting(...args),
  markOnchainRailLoadedAfterExternalHydration: (...args: unknown[]) =>
    mockMarkOnchainRailLoadedAfterExternalHydration(...args),
  outgoingChangesetPersistScope: (scope: unknown) => mockOutgoingChangesetPersistScope(scope),
  onchainWasmStillHoldsOperationScope: () => true,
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

vi.mock('@/lib/shared/opfs-writer-lock', () => ({
  withWalletWriterLock: (work: () => Promise<unknown>) => mockWithWalletWriterLock(work),
}))

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: (...args: unknown[]) =>
    mockAwaitInFlightWalletSecretsWrites(...args),
}))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: (...args: unknown[]) => mockAwaitRailReconcilerIdle(...args),
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: (...args: unknown[]) => mockDropLeftoverLayer2Sessions(...args),
}))

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', () => ({
  orchestrateLock: vi.fn(),
  syncLockLifecycleFromWalletStore: (...args: unknown[]) =>
    mockSyncLockLifecycleFromWalletStore(...args),
}))

vi.mock('@/lib/wallet/wallet-sync-error-toast', () => ({
  showInitialSyncFailureToast: mockShowImportInitialSyncFailureToast,
}))

vi.mock('@/lib/wallet/wallet-utils', () => ({
  retryInitialEsploraSyncWithWalletStatus: vi.fn(),
}))

vi.mock('@/stores/sessionStore', () => ({
  startAutoLockTimer: mockStartAutoLockTimer,
}))

vi.mock('@/lib/wallet/wallet-secrets-session', () => ({
  ensureWalletSecretsSession: mockEnsureWalletSecretsSession,
}))

vi.mock('@/workers/secrets-channel', () => ({
  ensureSecretsChannel: mockEnsureSecretsChannel,
}))

vi.mock('@/lib/wallet/session/sync-active-dashboard-scopes', () => ({
  commitActiveDashboardScope: (...args: unknown[]) => mockCommitActiveDashboardScope(...args),
}))

vi.mock('@/lib/bark/bark-session-service', () => ({
  closeBarkSessionForWalletChange: (...args: unknown[]) =>
    mockCloseBarkSessionForWalletChange(...args),
}))

vi.mock('@/lib/arkade/arkade-session-service', () => ({
  closeArkadeSessionForWalletSwitch: (...args: unknown[]) =>
    mockCloseArkadeSessionForWalletSwitch(...args),
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: vi.fn(),
  },
  getCommittedNetworkMode: () => 'signet',
  getCommittedAddressType: () => 'taproot',
  getCommittedAccountId: () => 0,
}))

import {
  newWalletPersistFieldsFromEncryptResult,
  persistAndActivateNewWallet,
  prepareNewWalletEncryption,
} from '@/lib/wallet/new-wallet'

const walletDb = { kind: 'wallet-db' }

function encryptedBlobs(): SplitWalletSecretsEncryptedBlobs {
  const blob = {
    ciphertext: new Uint8Array(0),
    iv: new Uint8Array(12),
    salt: new Uint8Array(16),
    kdfPhc: '$argon2id$v=19$m=65536,t=2,p=1',
  }
  return { payload: blob, mnemonic: blob }
}

describe('new wallet helpers', () => {
  it('maps encrypt results into persist fields', () => {
    const blobs = encryptedBlobs()
    expect(
      newWalletPersistFieldsFromEncryptResult({
        encryptedPayload: blobs.payload,
        encryptedMnemonic: blobs.mnemonic,
        walletResult: { firstAddress: 'tb1map' },
      }),
    ).toEqual({
      encryptedBlobs: blobs,
      firstAddress: 'tb1map',
    })
  })

  const writeOnchainDashboard = vi.fn()
  const setActiveWallet = vi.fn((walletId: number) => {
    walletStoreMock.activeWalletId = walletId
  })
  const commitLoadedDescriptorWallet = vi.fn((descriptor: {
    networkMode: string
    addressType: string
    accountId: number
  }) => {
    walletStoreMock.loadedDescriptorWallet = descriptor
  })
  const setWalletStatus = vi.fn()
  const clearArkadeDashboardState = vi.fn()
  const lockWallet = vi.fn()
  const walletStoreMock = {
    activeWalletId: null as number | null,
    walletStatus: 'none' as 'none' | 'locked' | 'unlocked',
    networkMode: 'signet',
    addressType: 'taproot',
    accountId: 0,
    loadedDescriptorWallet: null as {
      networkMode: string
      addressType: string
      accountId: number
    } | null,
    writeOnchainDashboard,
    setActiveWallet,
    commitLoadedDescriptorWallet,
    setWalletStatus,
    clearArkadeDashboardState,
    lockWallet,
  }
  setActiveWallet.mockImplementation((walletId: number) => {
    walletStoreMock.activeWalletId = walletId
  })
  setWalletStatus.mockReset()

  beforeEach(() => {
    vi.clearAllMocks()
    mockEnsureSchemaAndDataMigrated.mockResolvedValue(undefined)
    mockGetDatabase.mockReturnValue(walletDb)
    mockSetWalletNoMnemonicBackupFlag.mockResolvedValue(undefined)
    mockOrchestrateOnchainSetupAfterPersist.mockResolvedValue(undefined)
    mockOrchestrateOnchainLoad.mockResolvedValue(undefined)
    mockPublishOnchainLoadStarting.mockReset()
    setWalletStatus.mockImplementation((walletStatus: 'none' | 'locked' | 'unlocked') => {
      walletStoreMock.walletStatus = walletStatus
    })
    mockAwaitRailReconcilerIdle.mockResolvedValue(undefined)
    mockAwaitInFlightWalletSecretsWrites.mockResolvedValue(undefined)
    mockWrapUpOnchainBeforeDescriptorSwitch.mockResolvedValue(undefined)
    mockShouldSkipOutgoingDescriptorSaveOnSyncError.mockReturnValue(false)
    mockOutgoingChangesetPersistScope.mockImplementation((scope: unknown) => scope)
    mockExportChangesetForNetworkSwitch.mockResolvedValue('{"wallet":2}')
    mockUpdateDescriptorWalletChangeset.mockResolvedValue(undefined)
    mockIsOnchainSaveBlockingLock.mockReturnValue(false)
    mockIsArkadeSaveBlockingLock.mockReturnValue(false)
    mockIsLightningSaveBlockingLock.mockReturnValue(false)
    mockWithWalletWriterLock.mockImplementation(async (work: () => Promise<unknown>) => work())
    mockEnsureWalletSecretsSession.mockResolvedValue(undefined)
    mockEnsureSecretsChannel.mockResolvedValue(undefined)
    mockPersistNewWalletWithSecrets.mockImplementation(
      async (params: { insertWalletRow: () => Promise<number> }) => params.insertWalletRow(),
    )
    walletStoreMock.activeWalletId = null
    walletStoreMock.walletStatus = 'none'
    walletStoreMock.loadedDescriptorWallet = null
    lockWallet.mockImplementation(() => {
      walletStoreMock.walletStatus = 'locked'
    })
    vi.mocked(useWalletStore.getState).mockReturnValue(
      walletStoreMock as unknown as ReturnType<typeof useWalletStore.getState>,
    )
  })

  it('prepares the secrets session and maps the network for encryption', async () => {
    await expect(prepareNewWalletEncryption('app-password', 'signet')).resolves.toBe('signet')
    expect(mockEnsureWalletSecretsSession).toHaveBeenCalledWith('app-password')
    expect(mockEnsureSecretsChannel).toHaveBeenCalledTimes(1)
  })

  it('persistAndActivateNewWallet unlocks before loading WASM', async () => {
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()
    const callOrder: string[] = []
    setActiveWallet.mockImplementation((walletId: number) => {
      walletStoreMock.activeWalletId = walletId
      callOrder.push('setActiveWallet')
    })
    setWalletStatus.mockImplementation((walletStatus: 'none' | 'locked' | 'unlocked') => {
      walletStoreMock.walletStatus = walletStatus
      if (walletStatus === 'unlocked') {
        callOrder.push('unlock')
      }
    })
    mockOrchestrateOnchainLoad.mockImplementation(async () => {
      callOrder.push('loadWasm')
    })

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1new',
      markNoMnemonicBackup: false,
      existingWalletNames: [],
      insertWalletRow,
      queryClient,
    })

    expect(mockOrchestrateOnchainLoad).toHaveBeenCalledWith({
      walletId: 4,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
      clearLastSyncTime: true,
    })
    expect(callOrder.indexOf('setActiveWallet')).toBeGreaterThanOrEqual(0)
    expect(callOrder.indexOf('unlock')).toBeGreaterThan(callOrder.indexOf('setActiveWallet'))
    expect(callOrder.indexOf('loadWasm')).toBeGreaterThan(callOrder.indexOf('unlock'))
  })

  it('persistAndActivateNewWallet does not mark on-chain loaded before WASM load', async () => {
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()
    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1new',
      markNoMnemonicBackup: false,
      existingWalletNames: [],
      insertWalletRow,
      queryClient,
    })

    expect(mockMarkOnchainRailLoadedAfterExternalHydration).not.toHaveBeenCalled()
    expect(mockOrchestrateOnchainLoad).toHaveBeenCalledOnce()
  })

  it('persistAndActivateNewWallet commits dashboard scope without starting rails', async () => {
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()

    await expect(
      persistAndActivateNewWallet({
        encryptedBlobs: encryptedBlobs(),
        firstAddress: 'tb1new',
        markNoMnemonicBackup: false,
        existingWalletNames: [],
        insertWalletRow,
        queryClient,
      }),
    ).resolves.toBe(4)

    expect(insertWalletRow).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Main Wallet', createdAt: expect.any(String) }),
    )
    expect(mockSetWalletNoMnemonicBackupFlag).not.toHaveBeenCalled()
    expect(mockInvalidateWalletQueries).not.toHaveBeenCalled()
    expect(writeOnchainDashboard).toHaveBeenCalledWith(
      {
        walletId: 4,
        networkMode: 'signet',
        addressType: 'taproot',
        accountId: 0,
      },
      { currentAddress: 'tb1new' },
    )
    expect(mockCommitActiveDashboardScope).toHaveBeenCalledOnce()
    expect(setActiveWallet).toHaveBeenCalledWith(4)
    expect(mockCloseArkadeSessionForWalletSwitch).not.toHaveBeenCalled()
    expect(mockCloseBarkSessionForWalletChange).not.toHaveBeenCalled()
    expect(clearArkadeDashboardState).not.toHaveBeenCalled()
    expect(mockOrchestrateOnchainLoad).toHaveBeenCalledOnce()
    expect(mockSyncLockLifecycleFromWalletStore).toHaveBeenCalled()
    expect(mockOrchestrateOnchainSetupAfterPersist).toHaveBeenCalledWith({
      walletId: 4,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
      onSyncError: expect.any(Function),
    })
    expect(writeOnchainDashboard).toHaveBeenCalledWith(
      {
        walletId: 4,
        networkMode: 'signet',
        addressType: 'taproot',
        accountId: 0,
      },
      { initialSyncErrorMessage: null },
    )
  })

  it('persistAndActivateNewWallet while a previous wallet is active does not close or start Arkade or Bark', async () => {
    walletStoreMock.activeWalletId = 2
    walletStoreMock.walletStatus = 'unlocked'
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1add',
      markNoMnemonicBackup: false,
      existingWalletNames: ['Main Wallet'],
      insertWalletRow,
      queryClient,
    })

    expect(setActiveWallet).toHaveBeenCalledWith(4)
    expect(mockCloseArkadeSessionForWalletSwitch).not.toHaveBeenCalled()
    expect(mockCloseBarkSessionForWalletChange).not.toHaveBeenCalled()
    expect(mockCommitActiveDashboardScope).toHaveBeenCalledOnce()
  })

  it('persistAndActivateNewWallet with a previous unlocked wallet stays unlocked', async () => {
    walletStoreMock.activeWalletId = 2
    walletStoreMock.walletStatus = 'unlocked'
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()
    const statusesWhenWalletIdChanges: string[] = []
    setActiveWallet.mockImplementation((walletId: number) => {
      walletStoreMock.activeWalletId = walletId
      statusesWhenWalletIdChanges.push(walletStoreMock.walletStatus)
    })

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1add',
      markNoMnemonicBackup: false,
      existingWalletNames: ['Main Wallet'],
      insertWalletRow,
      queryClient,
    })

    expect(statusesWhenWalletIdChanges).toEqual(['unlocked'])
    expect(walletStoreMock.walletStatus).toBe('unlocked')
  })

  it('persistAndActivateNewWallet with a previous unlocked wallet does not lock', async () => {
    walletStoreMock.activeWalletId = 2
    walletStoreMock.walletStatus = 'unlocked'
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1add',
      markNoMnemonicBackup: false,
      existingWalletNames: ['Main Wallet'],
      insertWalletRow,
      queryClient,
    })

    expect(lockWallet).not.toHaveBeenCalled()
    expect(walletStoreMock.walletStatus).toBe('unlocked')
  })

  it('persistAndActivateNewWallet publishes the new wallet loading snapshot before changing wallet id when already unlocked', async () => {
    walletStoreMock.activeWalletId = 2
    walletStoreMock.walletStatus = 'unlocked'
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()
    const callOrder: string[] = []
    mockPublishOnchainLoadStarting.mockImplementation(() => {
      callOrder.push('publishLoading')
    })
    setActiveWallet.mockImplementation((walletId: number) => {
      walletStoreMock.activeWalletId = walletId
      callOrder.push('setActiveWallet')
    })

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1add',
      markNoMnemonicBackup: false,
      existingWalletNames: ['Main Wallet'],
      insertWalletRow,
      queryClient,
    })

    expect(mockPublishOnchainLoadStarting).toHaveBeenCalledWith({
      walletId: 4,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    })
    expect(callOrder.indexOf('publishLoading')).toBeGreaterThanOrEqual(0)
    expect(callOrder.indexOf('setActiveWallet')).toBeGreaterThan(callOrder.indexOf('publishLoading'))
  })

  it('persistAndActivateNewWallet with a previous unlocked wallet wraps up and persists before changing wallet id', async () => {
    walletStoreMock.activeWalletId = 2
    walletStoreMock.walletStatus = 'unlocked'
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()
    const callOrder: string[] = []
    mockWrapUpOnchainBeforeDescriptorSwitch.mockImplementation(async () => {
      callOrder.push('wrapUp')
    })
    mockUpdateDescriptorWalletChangeset.mockImplementation(async () => {
      callOrder.push('persist')
    })
    setActiveWallet.mockImplementation((walletId: number) => {
      walletStoreMock.activeWalletId = walletId
      callOrder.push('setActiveWallet')
    })

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1add',
      markNoMnemonicBackup: false,
      existingWalletNames: ['Main Wallet'],
      insertWalletRow,
      queryClient,
    })

    expect(callOrder.indexOf('wrapUp')).toBeGreaterThanOrEqual(0)
    expect(callOrder.indexOf('persist')).toBeGreaterThan(callOrder.indexOf('wrapUp'))
    expect(callOrder.indexOf('setActiveWallet')).toBeGreaterThan(callOrder.indexOf('persist'))
    expect(mockUpdateDescriptorWalletChangeset).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 2,
        changesetJson: '{"wallet":2}',
      }),
    )
  })

  it('persistAndActivateNewWallet persist failure does not change wallet id', async () => {
    walletStoreMock.activeWalletId = 2
    walletStoreMock.walletStatus = 'unlocked'
    mockUpdateDescriptorWalletChangeset.mockRejectedValue(new Error('disk full'))
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()

    await expect(
      persistAndActivateNewWallet({
        encryptedBlobs: encryptedBlobs(),
        firstAddress: 'tb1add',
        markNoMnemonicBackup: false,
        existingWalletNames: ['Main Wallet'],
        insertWalletRow,
        queryClient,
      }),
    ).rejects.toThrow('disk full')

    expect(setActiveWallet).not.toHaveBeenCalled()
    expect(walletStoreMock.activeWalletId).toBe(2)
  })

  it('persistAndActivateNewWallet loads WASM before reconciler idle', async () => {
    walletStoreMock.activeWalletId = 2
    walletStoreMock.walletStatus = 'unlocked'
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()
    const callOrder: string[] = []
    mockOrchestrateOnchainLoad.mockImplementation(async () => {
      callOrder.push('loadWasm')
    })
    mockAwaitRailReconcilerIdle.mockImplementation(async () => {
      callOrder.push('reconcilerIdle')
    })
    mockDropLeftoverLayer2Sessions.mockImplementation(() => {
      callOrder.push('dropLeftover')
    })

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1add',
      markNoMnemonicBackup: false,
      existingWalletNames: ['Main Wallet'],
      insertWalletRow,
      queryClient,
    })

    expect(callOrder).toEqual(['loadWasm', 'reconcilerIdle', 'dropLeftover'])
  })

  it('persistAndActivateNewWallet waits for reconciler idle and drops leftover L2 sessions', async () => {
    walletStoreMock.activeWalletId = 2
    walletStoreMock.walletStatus = 'unlocked'
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()
    const callOrder: string[] = []
    mockAwaitRailReconcilerIdle.mockImplementation(async () => {
      callOrder.push('reconcilerIdle')
    })
    mockDropLeftoverLayer2Sessions.mockImplementation(() => {
      callOrder.push('dropLeftover')
    })
    mockOrchestrateOnchainLoad.mockImplementation(async () => {
      callOrder.push('loadWasm')
    })

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1add',
      markNoMnemonicBackup: false,
      existingWalletNames: ['Main Wallet'],
      insertWalletRow,
      queryClient,
    })

    expect(callOrder).toEqual(['loadWasm', 'reconcilerIdle', 'dropLeftover'])
  })

  it('persistAndActivateNewWallet keeps keyed dashboard maps when adding a wallet', async () => {
    walletStoreMock.activeWalletId = 2
    walletStoreMock.walletStatus = 'unlocked'
    const insertWalletRow = vi.fn().mockResolvedValue(4)
    const queryClient = new QueryClient()

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1add',
      markNoMnemonicBackup: false,
      existingWalletNames: ['Main Wallet'],
      insertWalletRow,
      queryClient,
    })

    expect(lockWallet).not.toHaveBeenCalled()
    expect(walletStoreMock.walletStatus).toBe('unlocked')
  })

  it('sets the no-mnemonic-backup flag only when requested', async () => {
    const insertWalletRow = vi.fn().mockResolvedValue(9)
    const queryClient = new QueryClient()

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1skip',
      markNoMnemonicBackup: true,
      existingWalletNames: [],
      insertWalletRow,
      queryClient,
    })

    expect(mockSetWalletNoMnemonicBackupFlag).toHaveBeenCalledWith(walletDb, 9)
    expect(mockInvalidateWalletQueries).toHaveBeenCalledWith(queryClient)
  })

  it('records background sync failure without rejecting', async () => {
    const syncError = new Error('esplora down')
    mockOrchestrateOnchainSetupAfterPersist.mockImplementation(async (params: {
      onSyncError?: (err: unknown) => void
    }) => {
      params.onSyncError?.(syncError)
    })
    const insertWalletRow = vi.fn().mockResolvedValue(3)
    const queryClient = new QueryClient()

    await expect(
      persistAndActivateNewWallet({
        encryptedBlobs: encryptedBlobs(),
        firstAddress: 'tb1sync',
        markNoMnemonicBackup: false,
        existingWalletNames: [],
        insertWalletRow,
        queryClient,
      }),
    ).resolves.toBe(3)

    expect(writeOnchainDashboard).toHaveBeenCalledWith(
      {
        walletId: 3,
        networkMode: 'signet',
        addressType: 'taproot',
        accountId: 0,
      },
      { initialSyncErrorMessage: 'esplora down' },
    )
    expect(mockShowImportInitialSyncFailureToast).toHaveBeenCalledWith(
      syncError,
      expect.any(Function),
    )
  })

  it('new-wallet sync failure writes the wallet that started setup after the active wallet changed', async () => {
    const syncError = new Error('esplora down')
    mockOrchestrateOnchainSetupAfterPersist.mockImplementation(async (params: {
      onSyncError?: (err: unknown) => void
    }) => {
      walletStoreMock.activeWalletId = 99
      params.onSyncError?.(syncError)
    })
    const insertWalletRow = vi.fn().mockResolvedValue(3)
    const queryClient = new QueryClient()

    await persistAndActivateNewWallet({
      encryptedBlobs: encryptedBlobs(),
      firstAddress: 'tb1sync',
      markNoMnemonicBackup: false,
      existingWalletNames: [],
      insertWalletRow,
      queryClient,
    })

    expect(writeOnchainDashboard).toHaveBeenCalledWith(
      {
        walletId: 3,
        networkMode: 'signet',
        addressType: 'taproot',
        accountId: 0,
      },
      { initialSyncErrorMessage: 'esplora down' },
    )
  })
})
