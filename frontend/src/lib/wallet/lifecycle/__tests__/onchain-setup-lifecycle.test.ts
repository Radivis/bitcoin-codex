import { beforeEach, describe, expect, it, vi } from 'vitest'

const orchestrateOnchainLoad = vi.fn()
const orchestrateOnchainSyncThenSave = vi.fn()
const loadCustomEsploraUrl = vi.fn()
const getBalance = vi.fn()
const getTransactionList = vi.fn()
const writeOnchainDashboard = vi.fn()
const walletState = {
  activeWalletId: 1 as number | null,
}
const wasmDescriptorScope = {
  current: {
    walletId: 1,
    networkMode: 'signet' as 'signet' | 'lab',
    addressType: 'taproot' as const,
    accountId: 0,
  },
}

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  orchestrateOnchainLoad: (...args: unknown[]) => orchestrateOnchainLoad(...args),
  getOnchainWasmDescriptorScope: () => wasmDescriptorScope.current,
  onchainWasmStillHoldsOperationScope: (
    operationScope: typeof wasmDescriptorScope.current,
  ) => {
    const wasmScope = wasmDescriptorScope.current
    return (
      wasmScope.walletId === operationScope.walletId &&
      wasmScope.networkMode === operationScope.networkMode &&
      wasmScope.addressType === operationScope.addressType &&
      wasmScope.accountId === operationScope.accountId
    )
  },
}))

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  orchestrateOnchainSyncThenSave: (...args: unknown[]) =>
    orchestrateOnchainSyncThenSave(...args),
}))

vi.mock('@/lib/wallet/wallet-utils', () => ({
  loadCustomEsploraUrl: (...args: unknown[]) => loadCustomEsploraUrl(...args),
}))

vi.mock('@/lib/wallet/bitcoin-utils', () => ({
  getEsploraUrl: (network: string, custom: string | null) =>
    custom ?? (network === 'lab' ? null : `https://esplora.${network}`),
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      getBalance,
      getTransactionList,
    }),
  },
}))

vi.mock('@/stores/walletStore', () => ({
  useWalletStore: {
    getState: () => ({
      activeWalletId: walletState.activeWalletId,
      writeOnchainDashboard,
    }),
  },
}))

import { orchestrateOnchainSetupAfterPersist } from '@/lib/wallet/lifecycle/onchain-setup-lifecycle'

const setupParams = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: 'taproot' as const,
  accountId: 0,
}

describe('LIFE-ONC-SETUP-01 orchestrateOnchainSetupAfterPersist', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    orchestrateOnchainLoad.mockResolvedValue(undefined)
    orchestrateOnchainSyncThenSave.mockResolvedValue(undefined)
    loadCustomEsploraUrl.mockResolvedValue(null)
    getBalance.mockResolvedValue({ totalSats: 0 })
    getTransactionList.mockResolvedValue([])
    walletState.activeWalletId = 1
    wasmDescriptorScope.current = {
      walletId: 1,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }
  })

  it('runs load then starts one setupInitial full scan without waiting for it', async () => {
    let resolveSync: (() => void) | undefined
    orchestrateOnchainSyncThenSave.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveSync = resolve
      }),
    )

    await orchestrateOnchainSetupAfterPersist(setupParams)

    expect(orchestrateOnchainLoad).toHaveBeenCalledWith({
      walletId: 1,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
      clearLastSyncTime: true,
    })
    expect(orchestrateOnchainSyncThenSave).toHaveBeenCalledTimes(1)
    expect(orchestrateOnchainSyncThenSave).toHaveBeenCalledWith({
      walletId: 1,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
      syncKind: 'setupInitial',
      useFullScan: true,
      markFullScanDone: true,
      awaitCompletion: false,
      throwOnError: false,
      onSyncError: undefined,
    })
    resolveSync?.()
  })

  it('refreshes WASM balance/tx only when no Esplora URL (lab)', async () => {
    wasmDescriptorScope.current = {
      walletId: 1,
      networkMode: 'lab',
      addressType: 'taproot',
      accountId: 0,
    }
    await orchestrateOnchainSetupAfterPersist({
      ...setupParams,
      networkMode: 'lab',
    })

    expect(orchestrateOnchainLoad).toHaveBeenCalled()
    expect(orchestrateOnchainSyncThenSave).not.toHaveBeenCalled()
    expect(getBalance).toHaveBeenCalled()
    expect(getTransactionList).toHaveBeenCalled()
    expect(writeOnchainDashboard).toHaveBeenCalled()
  })

  it('writes lab balance under the setup operation scope', async () => {
    walletState.activeWalletId = 2
    wasmDescriptorScope.current = {
      walletId: 1,
      networkMode: 'lab',
      addressType: 'taproot',
      accountId: 0,
    }

    await orchestrateOnchainSetupAfterPersist({
      ...setupParams,
      networkMode: 'lab',
    })

    expect(writeOnchainDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ walletId: 1, networkMode: 'lab' }),
      expect.anything(),
    )
  })
})
