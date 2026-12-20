import type { ArkadeSupportedNetworkMode } from '@/lib/arkade/arkade-endpoints'
import { railScopesEqual } from '@/lib/wallet/lifecycle/rail-scope-equality'
import type { NetworkMode } from '@/stores/walletStore'

export type ArkadeRailScope = {
  walletId: number
  networkMode: NetworkMode
  arkadeAccountId: string
}

export type ArkadeDesiredRailScope = {
  walletId: number
  networkMode: ArkadeSupportedNetworkMode
}

export function arkadeRailScopeKey(
  scope: Pick<ArkadeRailScope, 'walletId' | 'networkMode' | 'arkadeAccountId'>,
): string {
  return `${scope.walletId}:${scope.networkMode}:${scope.arkadeAccountId}`
}

export function arkadeRailScopesEqual(
  left: ArkadeRailScope | null | undefined,
  right: ArkadeRailScope | null | undefined,
): boolean {
  return railScopesEqual(left, right, arkadeRailScopeKey)
}

/** Desired Arkade scope has no account id; load resolves that later. */
export function arkadeDesiredRailScopeKey(scope: ArkadeDesiredRailScope): string {
  return `${scope.walletId}:${scope.networkMode}`
}
