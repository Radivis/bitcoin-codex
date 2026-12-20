import { useCryptoStore } from '@/stores/cryptoStore'
import { useWalletStore } from '@/stores/walletStore'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'

/**
 * Read balance and tx list from the loaded BDK wallet in WASM into the
 * operation scope's dashboard key.
 */
export async function refreshWalletStoreFromLoadedBdk(
  operationScope: OnchainRailDescriptorScope,
): Promise<void> {
  const { getBalance, getTransactionList } = useCryptoStore.getState()
  const balance = await getBalance()
  const transactions = await getTransactionList()
  useWalletStore.getState().writeOnchainDashboard(operationScope, {
    balance,
    transactions,
  })
}
