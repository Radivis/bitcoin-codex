import {
  isArkadeSupportedNetworkMode,
  type ArkadeSupportedNetworkMode,
} from '@/lib/arkade/arkade-endpoints'
import { isBarkNetworkMode } from '@/lib/bark/bark-utils'
import { isLightningSupported } from '@/lib/lightning/lightning-utils'
import {
  arkadeDesiredRailScopeKey,
  type ArkadeDesiredRailScope,
} from '@/lib/wallet/lifecycle/arkade-rail-types'
import {
  barkRailScopeKey,
  type BarkRailScope,
} from '@/lib/wallet/lifecycle/bark-rail-types'
import {
  lightningRailScopeKey,
  type LightningRailScope,
} from '@/lib/wallet/lifecycle/lightning-rail-types'
import {
  onchainRailDescriptorScopeKey,
  type OnchainRailDescriptorScope,
} from '@/lib/wallet/lifecycle/onchain-rail-types'
import type { BarkRailNetwork } from '@/lib/wallet/wallet-domain-types'
import type {
  RailFeatureFlags,
  WalletSessionContext,
} from '@/lib/wallet/session/wallet-session-context'
import type { NetworkMode } from '@/stores/walletStore'

export type RailId = 'onchain' | 'lightning' | 'arkade' | 'bark'

export type DesiredRailScope =
  | { rail: 'onchain'; scope: OnchainRailDescriptorScope }
  | { rail: 'lightning'; scope: LightningRailScope }
  | { rail: 'arkade'; scope: ArkadeDesiredRailScope }
  | { rail: 'bark'; scope: BarkRailScope }

type UnlockedWalletSessionContext = Extract<WalletSessionContext, { kind: 'unlocked' }>

function desiredOnchainScope(
  context: UnlockedWalletSessionContext,
): DesiredRailScope {
  return {
    rail: 'onchain',
    scope: {
      walletId: context.walletId,
      networkMode: context.networkMode,
      addressType: context.addressType,
      accountId: context.accountId,
    },
  }
}

function lightningIsDesired(
  networkMode: NetworkMode,
  features: RailFeatureFlags,
): boolean {
  return features.isLightningEnabled && isLightningSupported(networkMode)
}

function arkadeIsDesired(
  networkMode: NetworkMode,
  features: RailFeatureFlags,
): networkMode is ArkadeSupportedNetworkMode {
  if (!features.isArkadeEnabled) return false
  if (!isArkadeSupportedNetworkMode(networkMode)) return false
  if (networkMode === 'mainnet' && !features.isMainnetAccessEnabled) return false
  return true
}

function barkIsDesired(
  networkMode: NetworkMode,
  features: RailFeatureFlags,
  isE2eBarkRegtestEnabled: boolean,
): networkMode is BarkRailNetwork {
  return features.isBarkEnabled && isBarkNetworkMode(networkMode, isE2eBarkRegtestEnabled)
}

export function desiredRailScopes(context: WalletSessionContext): DesiredRailScope[] {
  if (context.kind !== 'unlocked') {
    return []
  }

  const desiredScopes: DesiredRailScope[] = [desiredOnchainScope(context)]

  if (lightningIsDesired(context.networkMode, context.features)) {
    desiredScopes.push({
      rail: 'lightning',
      scope: { walletId: context.walletId, networkMode: context.networkMode },
    })
  }
  if (arkadeIsDesired(context.networkMode, context.features)) {
    desiredScopes.push({
      rail: 'arkade',
      scope: { walletId: context.walletId, networkMode: context.networkMode },
    })
  }
  if (
    barkIsDesired(
      context.networkMode,
      context.features,
      context.isE2eBarkRegtestEnabled,
    )
  ) {
    desiredScopes.push({
      rail: 'bark',
      scope: { walletId: context.walletId, networkMode: context.networkMode },
    })
  }

  return desiredScopes
}

export function isRailDesired(context: WalletSessionContext, rail: RailId): boolean {
  return desiredRailScopes(context).some((desired) => desired.rail === rail)
}

export function desiredRailScopeKey(desired: DesiredRailScope): string {
  switch (desired.rail) {
    case 'onchain':
      return `onchain:${onchainRailDescriptorScopeKey(desired.scope)}`
    case 'lightning':
      return `lightning:${lightningRailScopeKey(desired.scope)}`
    case 'arkade':
      return `arkade:${arkadeDesiredRailScopeKey(desired.scope)}`
    case 'bark':
      return `bark:${barkRailScopeKey(desired.scope)}`
  }
}
