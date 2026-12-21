import { awaitInFlightWalletSecretsWrites } from '@/db/wallet-secrets-write-tracker'
import {
  loadOnchainWalletForCommittedDescriptor,
  readOutgoingWalletDescriptor,
  restoreOutgoingWalletAfterFailedLoad,
  wrapUpAndPersistOutgoingWalletForChange,
} from '@/lib/wallet/outgoing-wallet-change'
import { dropLeftoverLayer2Sessions } from '@/lib/wallet/session/drop-leftover-layer2-sessions'
import { awaitRailReconcilerIdle } from '@/lib/wallet/session/rail-reconciler'
import { commitActiveDashboardScope } from '@/lib/wallet/session/sync-active-dashboard-scopes'
import { useWalletStore } from '@/stores/walletStore'

/**
 * Wrap up and persist the outgoing wallet, then set the active wallet id
 * while the session stays unlocked. Lock is global and does not trigger on a
 * wallet change. The switch loads the target descriptor. The reconciler
 * restarts Arkade, Bark, and Lightning because the session remains unlocked.
 * Keyed dashboard maps from the previous scope stay in the store.
 *
 * Call before navigating to wallet UI after the user picks a different wallet.
 * This does not end the app-password session or send the user to the library.
 * Those steps belong to a user-facing lock (`lockAndPurgeSensitiveRuntimeState`).
 */
export async function prepareActiveWalletSwitch(walletId: number): Promise<void> {
  await awaitInFlightWalletSecretsWrites()
  const outgoing = readOutgoingWalletDescriptor()
  await wrapUpAndPersistOutgoingWalletForChange()
  useWalletStore.getState().setActiveWallet(walletId)
  try {
    await loadOnchainWalletForCommittedDescriptor(walletId)
  } catch (loadError) {
    if (outgoing != null) {
      await restoreOutgoingWalletAfterFailedLoad(outgoing)
    }
    throw loadError
  }
  commitActiveDashboardScope()
  await awaitRailReconcilerIdle()
  dropLeftoverLayer2Sessions()
}
