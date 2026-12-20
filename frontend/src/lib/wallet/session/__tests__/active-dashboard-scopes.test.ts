import { afterEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/stores/walletStore'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import type { BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'
import type { LightningRailScope } from '@/lib/wallet/lifecycle/lightning-rail-types'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import {
  clearActiveDashboardScopes,
  getActiveArkadeDashboardScope,
  getActiveBarkDashboardScope,
  getActiveLightningDashboardScope,
  getActiveOnchainDashboardScope,
  publishIfActiveArkadeScope,
  publishIfActiveBarkScope,
  publishIfActiveLightningScope,
  publishIfActiveOnchainScope,
  setActiveDashboardScopes,
} from '@/lib/wallet/session/active-dashboard-scopes'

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

const allScopes = {
  onchain: onchainScope,
  lightning: lightningScope,
  arkade: arkadeScope,
  bark: barkScope,
}

describe('active dashboard scopes', () => {
  afterEach(() => {
    clearActiveDashboardScopes()
  })

  it('active dashboard scopes start as none', () => {
    expect(getActiveOnchainDashboardScope()).toBeNull()
    expect(getActiveLightningDashboardScope()).toBeNull()
    expect(getActiveArkadeDashboardScope()).toBeNull()
    expect(getActiveBarkDashboardScope()).toBeNull()
  })

  it('setActiveDashboardScopes stores each rail independently', () => {
    setActiveDashboardScopes(allScopes)

    expect(getActiveOnchainDashboardScope()).toEqual(onchainScope)
    expect(getActiveLightningDashboardScope()).toEqual(lightningScope)
    expect(getActiveArkadeDashboardScope()).toEqual(arkadeScope)
    expect(getActiveBarkDashboardScope()).toEqual(barkScope)
  })

  it('setting one rail does not change another rail', () => {
    setActiveDashboardScopes({
      onchain: onchainScope,
      lightning: null,
      arkade: null,
      bark: null,
    })
    setActiveDashboardScopes({
      onchain: onchainScope,
      lightning: lightningScope,
      arkade: null,
      bark: null,
    })

    expect(getActiveOnchainDashboardScope()).toEqual(onchainScope)
    expect(getActiveLightningDashboardScope()).toEqual(lightningScope)
    expect(getActiveArkadeDashboardScope()).toBeNull()
    expect(getActiveBarkDashboardScope()).toBeNull()
  })

  it('clearActiveDashboardScopes sets every rail to none', () => {
    setActiveDashboardScopes(allScopes)
    clearActiveDashboardScopes()

    expect(getActiveOnchainDashboardScope()).toBeNull()
    expect(getActiveLightningDashboardScope()).toBeNull()
    expect(getActiveArkadeDashboardScope()).toBeNull()
    expect(getActiveBarkDashboardScope()).toBeNull()
  })
})

describe('publishIfActiveOnchainScope', () => {
  afterEach(() => {
    clearActiveDashboardScopes()
  })

  it('publishIfActiveOnchainScope publishes when the operation scope is active', () => {
    setActiveDashboardScopes({ ...allScopes, lightning: null, arkade: null, bark: null })
    const publish = vi.fn()

    expect(publishIfActiveOnchainScope(onchainScope, publish)).toBe(true)
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('publishIfActiveOnchainScope skips publish when the active scope is none', () => {
    const publish = vi.fn()

    expect(publishIfActiveOnchainScope(onchainScope, publish)).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishIfActiveOnchainScope skips publish when walletId matches but addressType differs', () => {
    setActiveDashboardScopes({ ...allScopes, lightning: null, arkade: null, bark: null })
    const publish = vi.fn()

    expect(
      publishIfActiveOnchainScope(
        { ...onchainScope, addressType: AddressType.SegWit },
        publish,
      ),
    ).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishIfActiveOnchainScope skips publish when walletId matches but networkMode differs', () => {
    setActiveDashboardScopes({ ...allScopes, lightning: null, arkade: null, bark: null })
    const publish = vi.fn()

    expect(
      publishIfActiveOnchainScope({ ...onchainScope, networkMode: 'mutinynet' }, publish),
    ).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishIfActiveOnchainScope does not throw on mismatch', () => {
    const publish = vi.fn()

    expect(() => publishIfActiveOnchainScope(onchainScope, publish)).not.toThrow()
  })
})

describe('publishIfActiveLightningScope', () => {
  afterEach(() => {
    clearActiveDashboardScopes()
  })

  it('publishIfActiveLightningScope publishes only for the active Lightning scope', () => {
    setActiveDashboardScopes({ ...allScopes, onchain: null, arkade: null, bark: null })
    const matchingPublish = vi.fn()
    const mismatchPublish = vi.fn()

    expect(publishIfActiveLightningScope(lightningScope, matchingPublish)).toBe(true)
    expect(matchingPublish).toHaveBeenCalledTimes(1)

    expect(
      publishIfActiveLightningScope({ ...lightningScope, walletId: 2 }, mismatchPublish),
    ).toBe(false)
    expect(mismatchPublish).not.toHaveBeenCalled()
  })

  it('publishIfActiveLightningScope skips publish when the active scope is none', () => {
    const publish = vi.fn()

    expect(publishIfActiveLightningScope(lightningScope, publish)).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishIfActiveLightningScope skips publish when walletId matches but networkMode differs', () => {
    setActiveDashboardScopes({ ...allScopes, onchain: null, arkade: null, bark: null })
    const publish = vi.fn()

    expect(
      publishIfActiveLightningScope({ ...lightningScope, networkMode: 'mainnet' }, publish),
    ).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishIfActiveLightningScope does not throw on mismatch', () => {
    const publish = vi.fn()

    expect(() => publishIfActiveLightningScope(lightningScope, publish)).not.toThrow()
  })
})

describe('publishIfActiveArkadeScope', () => {
  afterEach(() => {
    clearActiveDashboardScopes()
  })

  it('publishIfActiveArkadeScope publishes only for the active Arkade scope', () => {
    setActiveDashboardScopes({ ...allScopes, onchain: null, lightning: null, bark: null })
    const matchingPublish = vi.fn()
    const mismatchPublish = vi.fn()

    expect(publishIfActiveArkadeScope(arkadeScope, matchingPublish)).toBe(true)
    expect(matchingPublish).toHaveBeenCalledTimes(1)

    expect(
      publishIfActiveArkadeScope(
        { ...arkadeScope, arkadeAccountId: 'conn-2' },
        mismatchPublish,
      ),
    ).toBe(false)
    expect(mismatchPublish).not.toHaveBeenCalled()
  })

  it('publishIfActiveArkadeScope skips publish when the active scope is none', () => {
    const publish = vi.fn()

    expect(publishIfActiveArkadeScope(arkadeScope, publish)).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishIfActiveArkadeScope skips publish when walletId matches but networkMode differs', () => {
    setActiveDashboardScopes({ ...allScopes, onchain: null, lightning: null, bark: null })
    const publish = vi.fn()

    expect(
      publishIfActiveArkadeScope({ ...arkadeScope, networkMode: 'mutinynet' }, publish),
    ).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishIfActiveArkadeScope does not throw on mismatch', () => {
    const publish = vi.fn()

    expect(() => publishIfActiveArkadeScope(arkadeScope, publish)).not.toThrow()
  })
})

describe('publishIfActiveBarkScope', () => {
  afterEach(() => {
    clearActiveDashboardScopes()
  })

  it('publishIfActiveBarkScope publishes only for the active Bark scope', () => {
    setActiveDashboardScopes({ ...allScopes, onchain: null, lightning: null, arkade: null })
    const matchingPublish = vi.fn()
    const mismatchPublish = vi.fn()

    expect(publishIfActiveBarkScope(barkScope, matchingPublish)).toBe(true)
    expect(matchingPublish).toHaveBeenCalledTimes(1)

    expect(
      publishIfActiveBarkScope({ ...barkScope, networkMode: 'mainnet' }, mismatchPublish),
    ).toBe(false)
    expect(mismatchPublish).not.toHaveBeenCalled()
  })

  it('publishIfActiveBarkScope skips publish when the active scope is none', () => {
    const publish = vi.fn()

    expect(publishIfActiveBarkScope(barkScope, publish)).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishIfActiveBarkScope skips publish when walletId differs', () => {
    setActiveDashboardScopes({ ...allScopes, onchain: null, lightning: null, arkade: null })
    const publish = vi.fn()

    expect(publishIfActiveBarkScope({ ...barkScope, walletId: 2 }, publish)).toBe(false)
    expect(publish).not.toHaveBeenCalled()
  })

  it('publishIfActiveBarkScope does not throw on mismatch', () => {
    const publish = vi.fn()

    expect(() => publishIfActiveBarkScope(barkScope, publish)).not.toThrow()
  })
})
