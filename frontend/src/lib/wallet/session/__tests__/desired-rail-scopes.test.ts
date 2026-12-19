import { describe, expect, it } from 'vitest'
import { AddressType, type NetworkMode } from '@/stores/walletStore'
import {
  desiredRailScopeKey,
  desiredRailScopes,
  isRailDesired,
  type DesiredRailScope,
  type RailId,
} from '@/lib/wallet/session/desired-rail-scopes'
import type {
  RailFeatureFlags,
  WalletSessionContext,
} from '@/lib/wallet/session/wallet-session-context'

const ALL_NETWORKS: readonly NetworkMode[] = [
  'lab',
  'regtest',
  'signet',
  'mutinynet',
  'testnet',
  'mainnet',
]

const ALL_FEATURES_ON: RailFeatureFlags = {
  isLightningEnabled: true,
  isArkadeEnabled: true,
  isBarkEnabled: true,
  isMainnetAccessEnabled: true,
}

function unlockedContext(
  overrides: {
    walletId?: number
    networkMode?: NetworkMode
    addressType?: AddressType
    accountId?: number
    features?: Partial<RailFeatureFlags>
    isE2eBarkRegtestEnabled?: boolean
  } = {},
): Extract<WalletSessionContext, { kind: 'unlocked' }> {
  return {
    kind: 'unlocked',
    walletId: overrides.walletId ?? 1,
    networkMode: overrides.networkMode ?? 'signet',
    addressType: overrides.addressType ?? AddressType.Taproot,
    accountId: overrides.accountId ?? 0,
    features: { ...ALL_FEATURES_ON, ...overrides.features },
    isE2eBarkRegtestEnabled: overrides.isE2eBarkRegtestEnabled ?? false,
  }
}

function railsOf(scopes: DesiredRailScope[]): RailId[] {
  return scopes.map((desired) => desired.rail)
}

function desiredOn(
  networkMode: NetworkMode,
  features: Partial<RailFeatureFlags> = {},
): DesiredRailScope[] {
  return desiredRailScopes(unlockedContext({ networkMode, features }))
}

describe('desiredRailScopes', () => {
  it('no-wallet desires no rails', () => {
    expect(desiredRailScopes({ kind: 'no-wallet' })).toEqual([])
  })

  it('locked desires no rails', () => {
    expect(desiredRailScopes({ kind: 'locked', walletId: 1 })).toEqual([])
  })

  it('unlocked on-chain is desired on every network including lab', () => {
    for (const networkMode of ALL_NETWORKS) {
      const scopes = desiredOn(networkMode)
      expect(scopes).toContainEqual({
        rail: 'onchain',
        scope: {
          walletId: 1,
          networkMode,
          addressType: AddressType.Taproot,
          accountId: 0,
        },
      })
    }
  })

  it('lab desires only on-chain even when every feature is on', () => {
    expect(railsOf(desiredOn('lab'))).toEqual(['onchain'])
  })

  it('lightning is not desired when the feature is off', () => {
    expect(railsOf(desiredOn('signet', { isLightningEnabled: false }))).not.toContain(
      'lightning',
    )
  })

  it('lightning is desired on supported networks when the feature is on', () => {
    for (const networkMode of ['mainnet', 'testnet', 'signet', 'mutinynet'] as const) {
      expect(desiredOn(networkMode)).toContainEqual({
        rail: 'lightning',
        scope: { walletId: 1, networkMode },
      })
    }
  })

  it('lightning is not desired on lab or regtest', () => {
    expect(railsOf(desiredOn('lab'))).not.toContain('lightning')
    expect(railsOf(desiredOn('regtest'))).not.toContain('lightning')
  })

  it('lightning stays desired on mainnet when mainnet access is off', () => {
    expect(
      railsOf(desiredOn('mainnet', { isMainnetAccessEnabled: false })),
    ).toContain('lightning')
  })

  it('arkade is not desired when the feature is off', () => {
    expect(railsOf(desiredOn('signet', { isArkadeEnabled: false }))).not.toContain(
      'arkade',
    )
  })

  it('arkade is not desired on testnet or lab', () => {
    expect(railsOf(desiredOn('testnet'))).not.toContain('arkade')
    expect(railsOf(desiredOn('lab'))).not.toContain('arkade')
  })

  it('arkade is desired on signet, mutinynet, and regtest when the feature is on', () => {
    for (const networkMode of ['signet', 'mutinynet', 'regtest'] as const) {
      expect(desiredOn(networkMode)).toContainEqual({
        rail: 'arkade',
        scope: { walletId: 1, networkMode },
      })
    }
  })

  it('arkade is desired on mainnet only when mainnet access is on', () => {
    expect(
      railsOf(desiredOn('mainnet', { isMainnetAccessEnabled: false })),
    ).not.toContain('arkade')
    expect(desiredOn('mainnet', { isMainnetAccessEnabled: true })).toContainEqual({
      rail: 'arkade',
      scope: { walletId: 1, networkMode: 'mainnet' },
    })
  })

  it('bark is not desired when the feature is off', () => {
    expect(railsOf(desiredOn('signet', { isBarkEnabled: false }))).not.toContain('bark')
  })

  it('bark is desired on signet and mainnet when the feature is on', () => {
    expect(desiredOn('signet')).toContainEqual({
      rail: 'bark',
      scope: { walletId: 1, networkMode: 'signet' },
    })
    expect(desiredOn('mainnet')).toContainEqual({
      rail: 'bark',
      scope: { walletId: 1, networkMode: 'mainnet' },
    })
  })

  it('bark is not desired on testnet, mutinynet, or lab', () => {
    expect(railsOf(desiredOn('testnet'))).not.toContain('bark')
    expect(railsOf(desiredOn('mutinynet'))).not.toContain('bark')
    expect(railsOf(desiredOn('lab'))).not.toContain('bark')
  })

  it('bark is desired on regtest only when the context Playwright flag is on', () => {
    expect(railsOf(desiredOn('regtest'))).not.toContain('bark')
    expect(
      desiredRailScopes(
        unlockedContext({ networkMode: 'regtest', isE2eBarkRegtestEnabled: true }),
      ),
    ).toContainEqual({
      rail: 'bark',
      scope: { walletId: 1, networkMode: 'regtest' },
    })
  })

  it('bark stays desired on mainnet when mainnet access is off', () => {
    expect(railsOf(desiredOn('mainnet', { isMainnetAccessEnabled: false }))).toContain(
      'bark',
    )
  })
})

describe('isRailDesired', () => {
  it('isRailDesired matches desiredRailScopes', () => {
    const contexts: WalletSessionContext[] = [
      { kind: 'no-wallet' },
      { kind: 'locked', walletId: 1 },
      unlockedContext({ networkMode: 'signet' }),
      unlockedContext({ networkMode: 'lab' }),
      unlockedContext({
        networkMode: 'mainnet',
        features: { isMainnetAccessEnabled: false },
      }),
    ]
    const rails: RailId[] = ['onchain', 'lightning', 'arkade', 'bark']

    for (const context of contexts) {
      const desiredRails = new Set(railsOf(desiredRailScopes(context)))
      for (const rail of rails) {
        expect(isRailDesired(context, rail)).toBe(desiredRails.has(rail))
      }
    }
  })
})

describe('desiredRailScopeKey', () => {
  it('desiredRailScopeKey changes when wallet, network, address type, or account changes', () => {
    const baseOnchain: DesiredRailScope = {
      rail: 'onchain',
      scope: {
        walletId: 1,
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    }
    const baseKey = desiredRailScopeKey(baseOnchain)

    expect(
      desiredRailScopeKey({
        rail: 'onchain',
        scope: { ...baseOnchain.scope, walletId: 2 },
      }),
    ).not.toBe(baseKey)
    expect(
      desiredRailScopeKey({
        rail: 'onchain',
        scope: { ...baseOnchain.scope, networkMode: 'testnet' },
      }),
    ).not.toBe(baseKey)
    expect(
      desiredRailScopeKey({
        rail: 'onchain',
        scope: { ...baseOnchain.scope, addressType: AddressType.SegWit },
      }),
    ).not.toBe(baseKey)
    expect(
      desiredRailScopeKey({
        rail: 'onchain',
        scope: { ...baseOnchain.scope, accountId: 1 },
      }),
    ).not.toBe(baseKey)

    const lightningKey = desiredRailScopeKey({
      rail: 'lightning',
      scope: { walletId: 1, networkMode: 'signet' },
    })
    expect(
      desiredRailScopeKey({
        rail: 'lightning',
        scope: { walletId: 2, networkMode: 'signet' },
      }),
    ).not.toBe(lightningKey)
    expect(
      desiredRailScopeKey({
        rail: 'lightning',
        scope: { walletId: 1, networkMode: 'testnet' },
      }),
    ).not.toBe(lightningKey)
  })

  it('desiredRailScopeKey changes when Arkade wallet or network changes', () => {
    const arkadeKey = desiredRailScopeKey({
      rail: 'arkade',
      scope: { walletId: 1, networkMode: 'signet' },
    })
    expect(
      desiredRailScopeKey({
        rail: 'arkade',
        scope: { walletId: 2, networkMode: 'signet' },
      }),
    ).not.toBe(arkadeKey)
    expect(
      desiredRailScopeKey({
        rail: 'arkade',
        scope: { walletId: 1, networkMode: 'mutinynet' },
      }),
    ).not.toBe(arkadeKey)
    expect(arkadeKey.startsWith('arkade:')).toBe(true)
  })

  it('desiredRailScopeKey changes when Bark wallet or network changes', () => {
    const barkKey = desiredRailScopeKey({
      rail: 'bark',
      scope: { walletId: 1, networkMode: 'signet' },
    })
    expect(
      desiredRailScopeKey({
        rail: 'bark',
        scope: { walletId: 2, networkMode: 'signet' },
      }),
    ).not.toBe(barkKey)
    expect(
      desiredRailScopeKey({
        rail: 'bark',
        scope: { walletId: 1, networkMode: 'mainnet' },
      }),
    ).not.toBe(barkKey)
    expect(barkKey.startsWith('bark:')).toBe(true)
    expect(barkKey).not.toBe(
      desiredRailScopeKey({
        rail: 'arkade',
        scope: { walletId: 1, networkMode: 'signet' },
      }),
    )
  })
})
