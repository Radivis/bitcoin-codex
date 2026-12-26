import { describe, expect, it } from 'vitest'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { barkRailScopeKey } from '@/lib/wallet/lifecycle/bark-rail-types'
import { lightningRailScopeKey } from '@/lib/wallet/lifecycle/lightning-rail-types'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import {
  RAIL_QUERY_INACTIVE,
  RAIL_QUERY_SCOPE_KEY_INDEX,
  railQueryKey,
  railQueryKeyPrefix,
} from '@/lib/wallet/session/rail-query-keys'
import { AddressType } from '@/stores/walletStore'

describe('railQueryKeyPrefix', () => {
  it('rail query prefix uses wallet, rail, and committed scope key', () => {
    const onchainScopeKey = onchainRailDescriptorScopeKey({
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
    const lightningScopeKey = lightningRailScopeKey({
      walletId: 1,
      networkMode: 'signet',
    })
    const arkadeScopeKey = arkadeRailScopeKey({
      walletId: 1,
      networkMode: 'signet',
      arkadeAccountId: 'acct-1',
    })
    const barkScopeKey = barkRailScopeKey({
      walletId: 1,
      networkMode: 'signet',
    })

    expect(railQueryKeyPrefix('onchain', onchainScopeKey)).toEqual([
      'wallet',
      'onchain',
      onchainScopeKey,
    ])
    expect(railQueryKeyPrefix('lightning', lightningScopeKey)).toEqual([
      'wallet',
      'lightning',
      lightningScopeKey,
    ])
    expect(railQueryKeyPrefix('arkade', arkadeScopeKey)).toEqual([
      'wallet',
      'arkade',
      arkadeScopeKey,
    ])
    expect(railQueryKeyPrefix('bark', barkScopeKey)).toEqual([
      'wallet',
      'bark',
      barkScopeKey,
    ])
    expect(railQueryKey('arkade', arkadeScopeKey, 'balance')).toEqual([
      'wallet',
      'arkade',
      arkadeScopeKey,
      'balance',
    ])
    expect(railQueryKey('arkade', arkadeScopeKey, 'balance')[RAIL_QUERY_SCOPE_KEY_INDEX]).toBe(
      arkadeScopeKey,
    )
  })

  it('inactive rail query key uses the inactive sentinel', () => {
    expect(railQueryKeyPrefix('onchain', null)).toEqual([
      'wallet',
      'onchain',
      RAIL_QUERY_INACTIVE,
    ])
    expect(railQueryKey('lightning', null, 'history', 'fp')).toEqual([
      'wallet',
      'lightning',
      RAIL_QUERY_INACTIVE,
      'history',
      'fp',
    ])
  })
})
