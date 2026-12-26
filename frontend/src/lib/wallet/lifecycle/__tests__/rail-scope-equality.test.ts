import { describe, expect, it } from 'vitest'
import { AddressType } from '@/stores/walletStore'
import {
  arkadeRailScopesEqual,
  type ArkadeRailScope,
} from '@/lib/wallet/lifecycle/arkade-rail-types'
import {
  barkRailScopesEqual,
  type BarkRailScope,
} from '@/lib/wallet/lifecycle/bark-rail-types'
import {
  lightningRailScopeFromKey,
  lightningRailScopeKey,
  lightningRailScopesEqual,
  type LightningRailScope,
} from '@/lib/wallet/lifecycle/lightning-rail-types'
import {
  onchainRailDescriptorScopesEqual,
  type OnchainRailDescriptorScope,
} from '@/lib/wallet/lifecycle/onchain-rail-types'

const onchainScope: OnchainRailDescriptorScope = {
  walletId: 1,
  networkMode: 'signet',
  addressType: AddressType.Taproot,
  accountId: 0,
}

const lightningScope: LightningRailScope = {
  walletId: 1,
  networkMode: 'signet',
}

const arkadeScope: ArkadeRailScope = {
  walletId: 1,
  networkMode: 'signet',
  arkadeAccountId: 'conn-1',
}

const barkScope: BarkRailScope = {
  walletId: 1,
  networkMode: 'signet',
}

describe('onchainRailDescriptorScopesEqual', () => {
  it('onchain scopes equal when wallet, network, address type, and account match', () => {
    expect(onchainRailDescriptorScopesEqual(onchainScope, { ...onchainScope })).toBe(true)
  })

  it('onchain scopes differ when walletId differs', () => {
    expect(
      onchainRailDescriptorScopesEqual(onchainScope, { ...onchainScope, walletId: 2 }),
    ).toBe(false)
  })

  it('onchain scopes differ when networkMode differs', () => {
    expect(
      onchainRailDescriptorScopesEqual(onchainScope, {
        ...onchainScope,
        networkMode: 'mutinynet',
      }),
    ).toBe(false)
  })

  it('onchain scopes differ when addressType differs', () => {
    expect(
      onchainRailDescriptorScopesEqual(onchainScope, {
        ...onchainScope,
        addressType: AddressType.SegWit,
      }),
    ).toBe(false)
  })

  it('onchain scopes differ when accountId differs', () => {
    expect(
      onchainRailDescriptorScopesEqual(onchainScope, { ...onchainScope, accountId: 1 }),
    ).toBe(false)
  })

  it('onchain scopes are not equal when either side is null', () => {
    expect(onchainRailDescriptorScopesEqual(null, onchainScope)).toBe(false)
    expect(onchainRailDescriptorScopesEqual(onchainScope, null)).toBe(false)
    expect(onchainRailDescriptorScopesEqual(null, null)).toBe(false)
  })

  it('onchain scopes are not equal when either side is undefined', () => {
    expect(onchainRailDescriptorScopesEqual(undefined, onchainScope)).toBe(false)
    expect(onchainRailDescriptorScopesEqual(onchainScope, undefined)).toBe(false)
    expect(onchainRailDescriptorScopesEqual(undefined, undefined)).toBe(false)
  })
})

describe('lightningRailScopesEqual', () => {
  it('lightning scopes equal when wallet and network match', () => {
    expect(lightningRailScopesEqual(lightningScope, { ...lightningScope })).toBe(true)
  })

  it('lightning scopes differ when walletId or networkMode differs', () => {
    expect(
      lightningRailScopesEqual(lightningScope, { ...lightningScope, walletId: 2 }),
    ).toBe(false)
    expect(
      lightningRailScopesEqual(lightningScope, {
        ...lightningScope,
        networkMode: 'mainnet',
      }),
    ).toBe(false)
  })

  it('lightning scopes are not equal when either side is null', () => {
    expect(lightningRailScopesEqual(null, lightningScope)).toBe(false)
    expect(lightningRailScopesEqual(lightningScope, null)).toBe(false)
    expect(lightningRailScopesEqual(null, null)).toBe(false)
  })

  it('lightning scopes are not equal when either side is undefined', () => {
    expect(lightningRailScopesEqual(undefined, lightningScope)).toBe(false)
    expect(lightningRailScopesEqual(lightningScope, undefined)).toBe(false)
    expect(lightningRailScopesEqual(undefined, undefined)).toBe(false)
  })

  it('lightningRailScopeFromKey rebuilds the wallet and network', () => {
    expect(lightningRailScopeFromKey(lightningRailScopeKey(lightningScope))).toEqual(
      lightningScope,
    )
    expect(lightningRailScopeFromKey('inactive')).toBeNull()
  })
})

describe('arkadeRailScopesEqual', () => {
  it('arkade scopes equal when wallet, network, and account match', () => {
    expect(arkadeRailScopesEqual(arkadeScope, { ...arkadeScope })).toBe(true)
  })

  it('arkade scopes differ when walletId, networkMode, or arkadeAccountId differs', () => {
    expect(arkadeRailScopesEqual(arkadeScope, { ...arkadeScope, walletId: 2 })).toBe(false)
    expect(
      arkadeRailScopesEqual(arkadeScope, { ...arkadeScope, networkMode: 'mutinynet' }),
    ).toBe(false)
    expect(
      arkadeRailScopesEqual(arkadeScope, { ...arkadeScope, arkadeAccountId: 'conn-2' }),
    ).toBe(false)
  })

  it('arkade scopes are not equal when either side is null', () => {
    expect(arkadeRailScopesEqual(null, arkadeScope)).toBe(false)
    expect(arkadeRailScopesEqual(arkadeScope, null)).toBe(false)
    expect(arkadeRailScopesEqual(null, null)).toBe(false)
  })

  it('arkade scopes are not equal when either side is undefined', () => {
    expect(arkadeRailScopesEqual(undefined, arkadeScope)).toBe(false)
    expect(arkadeRailScopesEqual(arkadeScope, undefined)).toBe(false)
    expect(arkadeRailScopesEqual(undefined, undefined)).toBe(false)
  })
})

describe('barkRailScopesEqual', () => {
  it('bark scopes equal when wallet and network match', () => {
    expect(barkRailScopesEqual(barkScope, { ...barkScope })).toBe(true)
  })

  it('bark scopes differ when walletId or networkMode differs', () => {
    expect(barkRailScopesEqual(barkScope, { ...barkScope, walletId: 2 })).toBe(false)
    expect(
      barkRailScopesEqual(barkScope, { ...barkScope, networkMode: 'mainnet' }),
    ).toBe(false)
  })

  it('bark scopes are not equal when either side is null', () => {
    expect(barkRailScopesEqual(null, barkScope)).toBe(false)
    expect(barkRailScopesEqual(barkScope, null)).toBe(false)
    expect(barkRailScopesEqual(null, null)).toBe(false)
  })

  it('bark scopes are not equal when either side is undefined', () => {
    expect(barkRailScopesEqual(undefined, barkScope)).toBe(false)
    expect(barkRailScopesEqual(barkScope, undefined)).toBe(false)
    expect(barkRailScopesEqual(undefined, undefined)).toBe(false)
  })
})
