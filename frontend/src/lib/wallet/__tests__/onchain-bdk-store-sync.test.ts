import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/lib/wallet/wallet-domain-types'

const getBalance = vi.fn()
const getTransactionList = vi.fn()
const writeOnchainDashboard = vi.fn()
const wasmDescriptorScope = {
  current: {
    walletId: 1,
    networkMode: 'signet' as const,
    addressType: AddressType.Taproot,
    accountId: 0,
  } as {
    walletId: number
    networkMode: 'signet'
    addressType: typeof AddressType.Taproot
    accountId: number
  } | null,
}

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
      writeOnchainDashboard,
    }),
  },
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  getOnchainWasmDescriptorScope: () => wasmDescriptorScope.current,
  onchainWasmStillHoldsOperationScope: (
    operationScope: NonNullable<typeof wasmDescriptorScope.current>,
  ) => {
    const wasmScope = wasmDescriptorScope.current
    return (
      wasmScope != null &&
      wasmScope.walletId === operationScope.walletId &&
      wasmScope.networkMode === operationScope.networkMode &&
      wasmScope.addressType === operationScope.addressType &&
      wasmScope.accountId === operationScope.accountId
    )
  },
}))

import { refreshWalletStoreFromLoadedBdk } from '@/lib/wallet/onchain-bdk-store-sync'

const operationScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('refreshWalletStoreFromLoadedBdk', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    wasmDescriptorScope.current = {
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    getBalance.mockResolvedValue({
      confirmedSats: 100,
      trustedPendingSats: 0,
      untrustedPendingSats: 0,
      immatureSats: 0,
      totalSats: 100,
    })
    getTransactionList.mockResolvedValue([
      {
        txid: 'abc',
        sentSats: 0,
        receivedSats: 100,
        feeSats: null,
        confirmationBlockHeight: 1,
        confirmationTime: 1,
        isConfirmed: true,
        isLabTx: false,
      },
    ])
  })

  it('reads balance and transactions from WASM into walletStore', async () => {
    await refreshWalletStoreFromLoadedBdk(operationScope)
    expect(writeOnchainDashboard).toHaveBeenCalledWith(
      operationScope,
      expect.objectContaining({
        balance: expect.objectContaining({ totalSats: 100 }),
        transactions: expect.arrayContaining([expect.objectContaining({ txid: 'abc' })]),
      }),
    )
  })

  it('refreshWalletStoreFromLoadedBdk skips write when WASM changes during the read', async () => {
    let resolveBalance: ((balance: { totalSats: number }) => void) | undefined
    getBalance.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveBalance = resolve
        }),
    )

    const refreshPromise = refreshWalletStoreFromLoadedBdk(operationScope)
    await vi.waitFor(() => expect(getBalance).toHaveBeenCalled())
    wasmDescriptorScope.current = {
      walletId: 2,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    resolveBalance?.({
      confirmedSats: 100,
      trustedPendingSats: 0,
      untrustedPendingSats: 0,
      immatureSats: 0,
      totalSats: 100,
    })
    await refreshPromise

    expect(writeOnchainDashboard).not.toHaveBeenCalled()
  })

  it('refreshWalletStoreFromLoadedBdk skips write when WASM descriptor scope differs', async () => {
    wasmDescriptorScope.current = {
      walletId: 2,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }

    await refreshWalletStoreFromLoadedBdk(operationScope)

    expect(writeOnchainDashboard).not.toHaveBeenCalled()
  })
})
