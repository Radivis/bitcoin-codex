import { describe, expect, it } from 'vitest'
import {
  lnNwcNetworkPlausibilityQueryKey,
  lnWalletBalanceQueryKey,
} from '@/lib/lightning/lightning-query-keys'
import { lightningRailScopeKey } from '@/lib/wallet/lifecycle/lightning-rail-types'

describe('lightning management query keys', () => {
  it('lightning management balance key uses the rail prefix', () => {
    const scopeKey = lightningRailScopeKey({ walletId: 1, networkMode: 'signet' })

    expect(
      lnWalletBalanceQueryKey({
        connectionId: 'conn-1',
        walletId: 1,
        networkMode: 'signet',
      }),
    ).toEqual(['wallet', 'lightning', scopeKey, 'wallet-balance', 'conn-1'])
  })

  it('lightning network plausibility key uses the rail prefix', () => {
    const scopeKey = lightningRailScopeKey({ walletId: 1, networkMode: 'signet' })

    expect(
      lnNwcNetworkPlausibilityQueryKey({
        id: 'conn-1',
        walletId: 1,
        networkMode: 'signet',
      }),
    ).toEqual(['wallet', 'lightning', scopeKey, 'nwc-network-plausibility', 'conn-1'])
  })
})
