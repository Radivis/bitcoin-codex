import {
  arkadeRailScopesEqual,
  type ArkadeRailScope,
} from '@/lib/wallet/lifecycle/arkade-rail-types'
import {
  barkRailScopesEqual,
  type BarkRailScope,
} from '@/lib/wallet/lifecycle/bark-rail-types'
import {
  lightningRailScopesEqual,
  type LightningRailScope,
} from '@/lib/wallet/lifecycle/lightning-rail-types'
import {
  onchainRailDescriptorScopesEqual,
  type OnchainRailDescriptorScope,
} from '@/lib/wallet/lifecycle/onchain-rail-types'
import {
  useDashboardStore,
  type ActiveDashboardScopes,
} from '@/stores/dashboardStore'

function readActiveDashboardScopes(): ActiveDashboardScopes {
  return useDashboardStore.getState().activeDashboardScopes
}

export function getActiveOnchainDashboardScope(): OnchainRailDescriptorScope | null {
  return readActiveDashboardScopes().onchain
}

export function getActiveLightningDashboardScope(): LightningRailScope | null {
  return readActiveDashboardScopes().lightning
}

export function getActiveArkadeDashboardScope(): ArkadeRailScope | null {
  return readActiveDashboardScopes().arkade
}

export function getActiveBarkDashboardScope(): BarkRailScope | null {
  return readActiveDashboardScopes().bark
}

export function setActiveDashboardScopes(scopes: ActiveDashboardScopes): void {
  useDashboardStore.getState().setActiveDashboardScopes(scopes)
}

export function clearActiveDashboardScopes(): void {
  useDashboardStore.getState().clearActiveDashboardScopes()
}

function publishIfActiveScope(
  isActive: boolean,
  publish: () => void,
): boolean {
  if (!isActive) {
    return false
  }
  publish()
  return true
}

export function publishIfActiveOnchainScope(
  operationScope: OnchainRailDescriptorScope,
  publish: () => void,
): boolean {
  return publishIfActiveScope(
    onchainRailDescriptorScopesEqual(operationScope, readActiveDashboardScopes().onchain),
    publish,
  )
}

export function publishIfActiveLightningScope(
  operationScope: LightningRailScope,
  publish: () => void,
): boolean {
  return publishIfActiveScope(
    lightningRailScopesEqual(operationScope, readActiveDashboardScopes().lightning),
    publish,
  )
}

export function publishIfActiveArkadeScope(
  operationScope: ArkadeRailScope,
  publish: () => void,
): boolean {
  return publishIfActiveScope(
    arkadeRailScopesEqual(operationScope, readActiveDashboardScopes().arkade),
    publish,
  )
}

export function publishIfActiveBarkScope(
  operationScope: BarkRailScope,
  publish: () => void,
): boolean {
  return publishIfActiveScope(
    barkRailScopesEqual(operationScope, readActiveDashboardScopes().bark),
    publish,
  )
}
