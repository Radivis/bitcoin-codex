import { useCryptoStore } from '@/stores/cryptoStore'
import { useWalletStore } from '@/stores/walletStore'
import { getOnchainWasmDescriptorScope } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  onchainRailDescriptorScopesEqual,
  type OnchainRailDescriptorScope,
} from '@/lib/wallet/lifecycle/onchain-rail-types'

function wasmStillHoldsOperationScope(
  operationScope: OnchainRailDescriptorScope,
): boolean {
  return onchainRailDescriptorScopesEqual(
    getOnchainWasmDescriptorScope(),
    operationScope,
  )
}

/**
 * Read balance and tx list from the loaded BDK wallet in WASM into the
 * operation scope's dashboard key.
 */
export async function refreshWalletStoreFromLoadedBdk(
  operationScope: OnchainRailDescriptorScope,
): Promise<void> {
  if (!wasmStillHoldsOperationScope(operationScope)) {
    return
  }
  const { getBalance, getTransactionList } = useCryptoStore.getState()
  const balance = await getBalance()
  const transactions = await getTransactionList()
  if (!wasmStillHoldsOperationScope(operationScope)) {
    return
  }
  useWalletStore.getState().writeOnchainDashboard(operationScope, {
    balance,
    transactions,
  })
}
