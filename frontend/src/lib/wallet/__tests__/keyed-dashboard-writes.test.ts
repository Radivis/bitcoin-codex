import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'

const getBalance = vi.fn()
const getTransactionList = vi.fn()

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      getBalance,
      getTransactionList,
    }),
  },
}))

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

import { refreshWalletStoreFromLoadedBdk } from '@/lib/wallet/onchain-bdk-store-sync'
import { readActiveOnchainDashboardValues } from '@/lib/wallet/session/active-dashboard-values'
import {
  noteOnchainWasmDescriptorScope,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'

const firstScope: OnchainRailDescriptorScope = {
  walletId: 1,
  networkMode: 'signet',
  addressType: AddressType.Taproot,
  accountId: 0,
}

const secondScope: OnchainRailDescriptorScope = {
  walletId: 2,
  networkMode: 'signet',
  addressType: AddressType.Taproot,
  accountId: 0,
}

const descriptorSwitchScope: OnchainRailDescriptorScope = {
  walletId: 1,
  networkMode: 'signet',
  addressType: AddressType.SegWit,
  accountId: 0,
}

describe('keyed on-chain dashboard writes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().clearActiveDashboardScopes()
    resetOnchainLoadLifecycleStateForTests()
    noteOnchainWasmDescriptorScope(firstScope)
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

  it('late on-chain write lands in the operation scope', async () => {
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: secondScope,
      lightning: null,
      arkade: null,
      bark: null,
    })

    await refreshWalletStoreFromLoadedBdk(firstScope)

    const firstKey = onchainRailDescriptorScopeKey(firstScope)
    expect(useWalletStore.getState().onchainDashboardByScope[firstKey]?.balance?.totalSats).toBe(
      100,
    )
    expect(readActiveOnchainDashboardValues().balance).toBeNull()
  })

  it('descriptor switch does not keep the previous on-chain balance', async () => {
    await refreshWalletStoreFromLoadedBdk(firstScope)
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: descriptorSwitchScope,
      lightning: null,
      arkade: null,
      bark: null,
    })

    expect(readActiveOnchainDashboardValues().balance).toBeNull()
    expect(readActiveOnchainDashboardValues().transactions).toEqual([])
    expect(
      useWalletStore.getState().onchainDashboardByScope[
        onchainRailDescriptorScopeKey(firstScope)
      ]?.balance?.totalSats,
    ).toBe(100)
  })
})
