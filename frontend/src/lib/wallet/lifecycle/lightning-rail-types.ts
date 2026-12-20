import { railScopesEqual } from '@/lib/wallet/lifecycle/rail-scope-equality'
import type { NetworkMode } from '@/stores/walletStore'

export type LightningRailScope = {
  walletId: number
  networkMode: NetworkMode
}

export function lightningRailScopeKey(
  scope: Pick<LightningRailScope, 'walletId' | 'networkMode'>,
): string {
  return `${scope.walletId}:${scope.networkMode}`
}

export function lightningRailScopesEqual(
  left: LightningRailScope | null | undefined,
  right: LightningRailScope | null | undefined,
): boolean {
  return railScopesEqual(left, right, lightningRailScopeKey)
}
