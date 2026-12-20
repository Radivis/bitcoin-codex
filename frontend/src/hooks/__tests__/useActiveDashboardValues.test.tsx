import { beforeEach, describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import {
  useActiveArkadeDashboardValues,
  useActiveOnchainDashboardValues,
} from '@/hooks/useActiveDashboardValues'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'

const firstOnchainScope: OnchainRailDescriptorScope = {
  walletId: 1,
  networkMode: 'signet',
  addressType: AddressType.Taproot,
  accountId: 0,
}

const secondOnchainScope: OnchainRailDescriptorScope = {
  walletId: 1,
  networkMode: 'signet',
  addressType: AddressType.SegWit,
  accountId: 0,
}

const firstArkadeScope: ArkadeRailScope = {
  walletId: 1,
  networkMode: 'signet',
  arkadeAccountId: 'conn-1',
}

const secondArkadeScope: ArkadeRailScope = {
  walletId: 2,
  networkMode: 'signet',
  arkadeAccountId: 'conn-2',
}

describe('useActiveDashboardValues', () => {
  beforeEach(() => {
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().clearActiveDashboardScopes()
  })

  it('active on-chain reader returns the active scope key', () => {
    useWalletStore.getState().writeOnchainDashboard(firstOnchainScope, {
      balance: {
        confirmedSats: 100,
        trustedPendingSats: 0,
        untrustedPendingSats: 0,
        immatureSats: 0,
        totalSats: 100,
      },
      transactions: [{ txid: 'old' } as never],
    })
    useWalletStore.getState().writeOnchainDashboard(secondOnchainScope, {
      balance: {
        confirmedSats: 7,
        trustedPendingSats: 0,
        untrustedPendingSats: 0,
        immatureSats: 0,
        totalSats: 7,
      },
      transactions: [],
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: secondOnchainScope,
      lightning: null,
      arkade: null,
      bark: null,
    })

    const { result } = renderHook(() => useActiveOnchainDashboardValues())

    expect(result.current.balance?.totalSats).toBe(7)
    expect(result.current.transactions).toEqual([])
  })

  it('descriptor switch does not keep the previous on-chain balance', () => {
    useWalletStore.getState().writeOnchainDashboard(firstOnchainScope, {
      balance: {
        confirmedSats: 100,
        trustedPendingSats: 0,
        untrustedPendingSats: 0,
        immatureSats: 0,
        totalSats: 100,
      },
      transactions: [{ txid: 'old' } as never],
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: secondOnchainScope,
      lightning: null,
      arkade: null,
      bark: null,
    })

    const { result } = renderHook(() => useActiveOnchainDashboardValues())

    expect(result.current.balance).toBeNull()
    expect(result.current.transactions).toEqual([])
  })

  it('active arkade reader returns the active scope key', () => {
    useWalletStore.getState().writeArkadeDashboard(firstArkadeScope, {
      balance: { confirmedSats: 11, totalSats: 11 },
      payments: [],
      receiveAddress: 'tark1qfirst',
    })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: null,
      lightning: null,
      arkade: secondArkadeScope,
      bark: null,
    })

    const { result } = renderHook(() => useActiveArkadeDashboardValues())

    expect(result.current.balance).toBeNull()
    expect(result.current.receiveAddress).toBeNull()
  })
})
