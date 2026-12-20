import type { LightningRailScope } from '@/lib/wallet/lifecycle/lightning-rail-types'

export function lightningSnapshotPersistScope(
  scope: LightningRailScope,
): LightningRailScope {
  return {
    walletId: scope.walletId,
    networkMode: scope.networkMode,
  }
}
