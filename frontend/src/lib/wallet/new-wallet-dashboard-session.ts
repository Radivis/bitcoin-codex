import { startBarkLoadAfterUnlock } from '@/lib/bark/bark-session-service'
import { removeArkadeDashboardSyncQueries } from '@/lib/arkade/arkade-dashboard-sync'
import { removeArkadeDashboardQueries } from '@/lib/arkade/arkade-query-keys'
import { reportArkadeSessionOpenError } from '@/lib/arkade/arkade-session-open-error-toast'
import { isArkadeActiveForNetworkMode } from '@/lib/arkade/arkade-utils'
import { orchestrateArkadeLoad } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import { removeOnchainDashboardQueries } from '@/lib/wallet/onchain-dashboard-sync'
import type { NetworkMode } from '@/stores/walletStore'

/**
 * Drop dashboard query caches that still belong to the wallet being left.
 * Keyed dashboard values stay under the previous scope; the screen reads the new key.
 */
export function releasePreviousWalletDashboardSession(_nextWalletId: number): void {
  removeArkadeDashboardQueries()
  removeArkadeDashboardSyncQueries()
  removeOnchainDashboardQueries()
}

/** Open a Bark session for the wallet that was just activated. */
export function startBarkSessionForNewWallet(
  walletId: number,
  networkMode: NetworkMode,
): void {
  startBarkLoadAfterUnlock({ walletId, networkMode })
}

/** Open an Arkade session for the wallet that was just activated. */
export function startArkadeSessionForNewWallet(
  walletId: number,
  networkMode: NetworkMode,
): void {
  if (!isArkadeActiveForNetworkMode(networkMode)) {
    return
  }
  void orchestrateArkadeLoad({ walletId, networkMode }).catch((error: unknown) => {
    reportArkadeSessionOpenError(error)
  })
}
