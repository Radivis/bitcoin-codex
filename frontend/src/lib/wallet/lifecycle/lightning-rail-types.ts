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

/** Rebuilds a Lightning rail scope from `lightningRailScopeKey`. */
export function lightningRailScopeFromKey(
  scopeKey: string,
): LightningRailScope | null {
  const separatorIndex = scopeKey.indexOf(':')
  if (separatorIndex <= 0) {
    return null
  }
  const walletId = Number(scopeKey.slice(0, separatorIndex))
  const networkMode = scopeKey.slice(separatorIndex + 1)
  if (!Number.isInteger(walletId) || networkMode.length === 0) {
    return null
  }
  return { walletId, networkMode: networkMode as NetworkMode }
}

export function lightningRailScopesEqual(
  left: LightningRailScope | null | undefined,
  right: LightningRailScope | null | undefined,
): boolean {
  return railScopesEqual(left, right, lightningRailScopeKey)
}
