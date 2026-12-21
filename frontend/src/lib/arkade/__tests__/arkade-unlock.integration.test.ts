import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/lib/wallet/wallet-domain-types'

const featureState = vi.hoisted(() => ({
  isArkadeEnabled: true,
  isMainnetAccessEnabled: false,
}))

const orchestrateArkadeLoadMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

const reportArkadeSessionOpenErrorMock = vi.hoisted(() => vi.fn())

const unlockCallOrder = vi.hoisted(() => [] as string[])

const unlockHoisted = vi.hoisted(() => ({
  loadWalletMock: vi.fn().mockResolvedValue(false),
  getCurrentAddressMock: vi.fn().mockResolvedValue('tb1qunlock'),
}))

const walletStoreState = vi.hoisted(() => ({
  walletStatus: 'none' as 'none' | 'locked' | 'unlocked' | 'syncing',
  setWalletStatus: vi.fn((status: 'none' | 'locked' | 'unlocked' | 'syncing') => {
    walletStoreState.walletStatus = status
    unlockCallOrder.push(`setWalletStatus:${status}`)
  }),
  writeOnchainDashboard: vi.fn(),
  commitLoadedDescriptorWallet: vi.fn(),
  networkMode: 'mutinynet' as const,
  addressType: 2,
  accountId: 0,
  activeWalletId: 3,
  loadedDescriptorWallet: null as {
    networkMode: 'mutinynet'
    addressType: number
    accountId: number
  } | null,
}))

vi.mock('@/stores/featureStore', () => ({
  useFeatureStore: {
    getState: () => featureState,
  },
}))

vi.mock('@/lib/arkade/arkade-session-open-error-toast', () => ({
  reportArkadeSessionOpenError: (...args: unknown[]) =>
    reportArkadeSessionOpenErrorMock(...args),
}))

vi.mock('@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator', () => ({
  orchestrateArkadeLoad: (...args: unknown[]) => {
    unlockCallOrder.push('orchestrateArkadeLoad')
    return orchestrateArkadeLoadMock(...args)
  },
}))

vi.mock('@/lib/bark/bark-session-service', () => ({
  startBarkLoadAfterUnlock: vi.fn(),
}))

vi.mock('@/lib/arkade/arkade-utils', () => ({
  isArkadeActiveForNetworkMode: () => true,
}))

const waitForCryptoWorkerHealthyMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      loadWallet: unlockHoisted.loadWalletMock,
      getCurrentAddress: unlockHoisted.getCurrentAddressMock,
      syncWallet: vi.fn().mockResolvedValue(undefined),
      getBalance: vi.fn().mockResolvedValue({
        confirmedSats: 0,
        trustedPendingSats: 0,
        untrustedPendingSats: 0,
        immatureSats: 0,
        totalSats: 0,
      }),
      getTransactionList: vi.fn().mockResolvedValue([]),
      exportChangeset: vi.fn().mockResolvedValue('{}'),
    }),
  },
}))

vi.mock('@/workers/crypto-factory', () => ({
  waitForCryptoWorkerHealthy: (...args: unknown[]) =>
    waitForCryptoWorkerHealthyMock(...args),
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => walletStoreState,
  },
}))

vi.mock('@/stores/sessionStore', () => ({
  startAutoLockTimer: vi.fn(),
}))

vi.mock('@/lib/wallet/descriptor-wallet-manager', () => ({
  resolveDescriptorWallet: vi.fn().mockImplementation(async () => {
    unlockCallOrder.push('resolveDescriptorWallet')
    return {
      network: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
      externalDescriptor: 'tr(xpub.../0/*)',
      internalDescriptor: 'tr(xpub.../1/*)',
      changeSet: '{}',
      fullScanDone: false,
    }
  }),
  updateDescriptorWalletChangeset: vi.fn(),
}))

vi.mock('@/db/wallet-persistence', async (importOriginal) =>
  (await import('@/test-utils/signing-load-mocks')).walletPersistenceModuleWithTestMnemonic(
    importOriginal,
  ),
)

vi.mock('@/lib/wallet/onchain-bdk-store-sync', () => ({
  refreshWalletStoreFromLoadedBdk: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/onchain-dashboard-sync', () => ({
  invalidateOnchainDashboardQueries: vi.fn(),
}))

vi.mock('@/lib/wallet/persisted-chain-mismatch', () => ({
  withPersistedChainMismatchRetry: vi.fn((loadWallet, params) => loadWallet(params)),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    orchestrateOnchainSyncThenSave: vi.fn().mockResolvedValue(undefined),
  }
})

import {
  loadDescriptorWalletAndSync,
  loadDescriptorWalletWithoutSync,
} from '@/lib/wallet/wallet-utils'

describe('orchestrateArkadeLoad after unlock (integration)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    unlockCallOrder.length = 0
    walletStoreState.walletStatus = 'none'
    orchestrateArkadeLoadMock.mockResolvedValue(undefined)
  })

  it('loadDescriptorWalletWithoutSync does not start Arkade or Bark', async () => {
    await loadDescriptorWalletWithoutSync({
      walletId: 3,
      networkMode: 'mutinynet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })

    expect(waitForCryptoWorkerHealthyMock).toHaveBeenCalled()
    expect(orchestrateArkadeLoadMock).not.toHaveBeenCalled()
  })

  it('loadDescriptorWalletAndSync does not start Arkade or Bark', async () => {
    await loadDescriptorWalletAndSync({
      walletId: 3,
      networkMode: 'mutinynet',
      addressType: AddressType.Taproot,
      accountId: 0,
      awaitSync: false,
    })

    expect(waitForCryptoWorkerHealthyMock).toHaveBeenCalled()
    expect(orchestrateArkadeLoadMock).not.toHaveBeenCalled()
  })
})
