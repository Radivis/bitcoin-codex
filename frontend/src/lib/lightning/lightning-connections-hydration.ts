import { useLightningStore } from '@/stores/lightningStore'
import { loadLightningConnectionsForWallet } from '@/lib/lightning/lightning-wallet-secrets'

/**
 * Loads NWC connections from encrypted wallet secrets, then replaces the
 * in-memory slice for this wallet.
 */
export async function hydrateLightningConnectionsForWallet(params: {
  walletId: number
}): Promise<void> {
  const connections = await loadLightningConnectionsForWallet(params)
  useLightningStore.getState().replaceConnectionsForWallet(params.walletId, connections)
}
