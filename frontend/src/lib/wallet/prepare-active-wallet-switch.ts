import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import { dropLeftoverLayer2Sessions } from '@/lib/wallet/session/drop-leftover-layer2-sessions'
import { awaitRailReconcilerIdle } from '@/lib/wallet/session/rail-reconciler'
import { commitActiveDashboardScope } from '@/lib/wallet/session/sync-active-dashboard-scopes'
import { useWalletStore } from '@/stores/walletStore'

/**
 * Set the active wallet id while the session stays unlocked. Lock is global
 * and does not trigger on a wallet change. The reconciler restarts rails for
 * the new wallet because the session remains unlocked. Keyed dashboard maps
 * from the previous scope stay in the store.
 *
 * Call before navigating to wallet UI after the user picks a different wallet.
 * This does not end the app-password session or send the user to the library.
 * Those steps belong to a user-facing lock (`lockAndPurgeSensitiveRuntimeState`).
 */
export async function prepareActiveWalletSwitch(walletId: number): Promise<void> {
  await awaitInFlightWalletSecretsWrites()
  useWalletStore.getState().setActiveWallet(walletId)
  commitActiveDashboardScope()
  await awaitRailReconcilerIdle()
  dropLeftoverLayer2Sessions()
}
