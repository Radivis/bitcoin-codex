import { exportChangesetForPersistence } from '@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard'
import { onchainWasmStillHoldsOperationScope } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { updateWalletChangeset } from '@/lib/wallet/wallet-utils'

/**
 * Persist the loaded WASM changeset under the scope that started the mutation.
 * Skip the write when WASM no longer holds that descriptor.
 */
export async function persistCapturedOnchainChangeset(
  operationScope: OnchainRailDescriptorScope,
): Promise<void> {
  const changesetJson = await exportChangesetForPersistence()
  if (!onchainWasmStillHoldsOperationScope(operationScope)) {
    return
  }
  await updateWalletChangeset({
    walletId: operationScope.walletId,
    changesetJson,
    networkMode: operationScope.networkMode,
    addressType: operationScope.addressType,
    accountId: operationScope.accountId,
  })
}
