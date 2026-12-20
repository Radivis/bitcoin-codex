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
  if (left == null || right == null) {
    return false
  }
  return lightningRailScopeKey(left) === lightningRailScopeKey(right)
}
