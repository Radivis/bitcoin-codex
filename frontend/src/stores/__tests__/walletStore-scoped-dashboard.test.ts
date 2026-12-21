import { beforeEach, describe, expect, it } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'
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

const firstBalance = {
  confirmedSats: 100,
  trustedPendingSats: 0,
  untrustedPendingSats: 0,
  immatureSats: 0,
  totalSats: 100,
}

describe('walletStore scoped dashboard values', () => {
  beforeEach(() => {
    useWalletStore.getState().resetWallet()
  })

  it('on-chain dashboard values live under the on-chain scope key', () => {
    useWalletStore.getState().writeOnchainDashboard(firstOnchainScope, {
      balance: firstBalance,
      currentAddress: 'tb1qfirst',
      transactions: [],
      lastSyncTime: new Date('2026-01-01T00:00:00.000Z'),
    })
    useWalletStore.getState().writeOnchainDashboard(secondOnchainScope, {
      balance: { ...firstBalance, confirmedSats: 7, totalSats: 7 },
      currentAddress: 'tb1qsecond',
    })

    const firstKey = onchainRailDescriptorScopeKey(firstOnchainScope)
    const secondKey = onchainRailDescriptorScopeKey(secondOnchainScope)
    const state = useWalletStore.getState()

    expect(state.onchainDashboardByScope[firstKey]?.balance?.totalSats).toBe(100)
    expect(state.onchainDashboardByScope[firstKey]?.currentAddress).toBe('tb1qfirst')
    expect(state.onchainDashboardByScope[secondKey]?.balance?.totalSats).toBe(7)
    expect(state.onchainDashboardByScope[secondKey]?.currentAddress).toBe('tb1qsecond')
  })

  it('arkade dashboard values live under the arkade scope key', () => {
    useWalletStore.getState().writeArkadeDashboard(firstArkadeScope, {
      balance: { confirmedSats: 11, totalSats: 11 },
      payments: [],
      receiveAddress: 'tark1qfirst',
      lastOperatorSyncTime: new Date('2026-01-01T00:00:00.000Z'),
    })
    useWalletStore.getState().writeArkadeDashboard(secondArkadeScope, {
      balance: { confirmedSats: 22, totalSats: 22 },
      receiveAddress: 'tark1qsecond',
    })

    const firstKey = arkadeRailScopeKey(firstArkadeScope)
    const secondKey = arkadeRailScopeKey(secondArkadeScope)
    const state = useWalletStore.getState()

    expect(state.arkadeDashboardByScope[firstKey]?.balance?.totalSats).toBe(11)
    expect(state.arkadeDashboardByScope[firstKey]?.receiveAddress).toBe('tark1qfirst')
    expect(state.arkadeDashboardByScope[secondKey]?.balance?.totalSats).toBe(22)
    expect(state.arkadeDashboardByScope[secondKey]?.receiveAddress).toBe('tark1qsecond')
  })

  it('lockWalletKeepingKeyedDashboardMaps keeps keyed dashboard values', () => {
    useWalletStore.getState().writeOnchainDashboard(firstOnchainScope, {
      currentAddress: 'tb1qkeep',
    })
    useWalletStore.getState().writeArkadeDashboard(firstArkadeScope, {
      receiveAddress: 'tark1qkeep',
    })

    useWalletStore.getState().lockWalletKeepingKeyedDashboardMaps()

    const onchainKey = onchainRailDescriptorScopeKey(firstOnchainScope)
    const arkadeKey = arkadeRailScopeKey(firstArkadeScope)
    const state = useWalletStore.getState()
    expect(state.walletStatus).toBe('locked')
    expect(state.loadedDescriptorWallet).toBeNull()
    expect(state.onchainDashboardByScope[onchainKey]?.currentAddress).toBe('tb1qkeep')
    expect(state.arkadeDashboardByScope[arkadeKey]?.receiveAddress).toBe('tark1qkeep')
  })
})
