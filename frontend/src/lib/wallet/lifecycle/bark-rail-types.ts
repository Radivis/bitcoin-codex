import type { BarkRailNetwork } from '@/lib/wallet/wallet-domain-types'

export type BarkRailScope = {
  walletId: number
  networkMode: BarkRailNetwork
}

export function barkRailScopeKey(
  scope: Pick<BarkRailScope, 'walletId' | 'networkMode'>,
): string {
  return `${scope.walletId}:${scope.networkMode}`
}
