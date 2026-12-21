import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import { syncLockLifecycleFromWalletStore } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { dropLeftoverLayer2Sessions } from '@/lib/wallet/session/drop-leftover-layer2-sessions'
import { awaitRailReconcilerIdle } from '@/lib/wallet/session/rail-reconciler'
import { commitActiveDashboardScope } from '@/lib/wallet/session/sync-active-dashboard-scopes'
import { useWalletStore } from '@/stores/walletStore'

/**
 * Store-lock and set the active wallet id. Rail teardown happens because the
 * reconciler sees a locked session. Dashboard scope commits to none until the
 * next unlock writes the new wallet's keys. Keyed dashboard maps from the
 * previous scope stay in the store.
 *
 * Call before navigating to wallet UI after the user picks a different wallet.
 * This does not end the app-password session or send the user to the library.
 * Those steps belong to a user-facing lock (`lockAndPurgeSensitiveRuntimeState`).
 */
export async function prepareActiveWalletSwitch(walletId: number): Promise<void> {
  await awaitInFlightWalletSecretsWrites()
  useWalletStore.getState().lockWalletKeepingKeyedDashboardMaps()
  // Session context follows the lock phase, not walletStatus. Lock the phase
  // before changing activeWalletId so the reconciler never treats the next
  // wallet as unlocked.
  syncLockLifecycleFromWalletStore()
  useWalletStore.getState().setActiveWallet(walletId)
  commitActiveDashboardScope()
  await awaitRailReconcilerIdle()
  dropLeftoverLayer2Sessions()
}
