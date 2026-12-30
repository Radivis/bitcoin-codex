import {
  exportChangesetForPersistence,
  exportChangesetForPersistenceAfterSyncFailure,
} from '@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard'
import { onchainWasmStillHoldsOperationScope } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { updateWalletChangeset } from '@/lib/wallet/wallet-utils'

export type PersistCapturedOnchainChangesetOptions = {
  /** Persist the loaded session even when on-chain syncPhase is sync-error. */
  persistEvenWhenSyncFailed?: boolean
}

/**
 * Persist the loaded WASM changeset under the scope that started the mutation.
 * Skip the write when WASM no longer holds that descriptor.
 */
export async function persistCapturedOnchainChangeset(
  operationScope: OnchainRailDescriptorScope,
  persistOptions?: PersistCapturedOnchainChangesetOptions,
): Promise<void> {
  const changesetJson = persistOptions?.persistEvenWhenSyncFailed
    ? await exportChangesetForPersistenceAfterSyncFailure()
    : await exportChangesetForPersistence()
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
