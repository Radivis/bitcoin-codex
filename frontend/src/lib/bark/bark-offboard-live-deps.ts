import type { PerformBarkOffboardDeps } from '@/lib/bark/perform-bark-offboard'
import type { ReviewBarkOffboardDeps } from '@/lib/bark/review-bark-offboard'
import {
  capturedBarkOperationScope,
  withBarkOperationScope,
} from '@/lib/bark/bark-wallet-queries'
import { orchestrateBarkSync } from '@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator'
import { committedOnchainOperationScope } from '@/lib/wallet/session/active-dashboard-values'
import { getBarkWorker } from '@/workers/bark-factory'

export function barkOffboardReviewDeps(): ReviewBarkOffboardDeps {
  const barkOperationScope = capturedBarkOperationScope()
  return {
    estimateSendOnchain: (address, amountSats) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().estimateSendOnchain(address, amountSats),
      ),
    estimateOffboardAll: (address) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().estimateOffboardAll(address),
      ),
    readBalance: () =>
      withBarkOperationScope(barkOperationScope, () => getBarkWorker().readSpendableBalance()),
  }
}

export function barkOffboardPerformDeps(): PerformBarkOffboardDeps {
  const barkOperationScope = capturedBarkOperationScope()
  const onchainOperationScope = committedOnchainOperationScope()
  return {
    sendOnchain: (address, amountSats) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().sendOnchain(address, amountSats),
      ),
    offboardAll: (address) =>
      withBarkOperationScope(barkOperationScope, () => getBarkWorker().offboardAll(address)),
    syncBark: async () => {
      if (barkOperationScope == null) return
      await orchestrateBarkSync({
        walletId: barkOperationScope.walletId,
        networkMode: barkOperationScope.networkMode,
        throwOnError: false,
      })
    },
    startOnchainBackgroundSync: () => {
      if (onchainOperationScope == null || onchainOperationScope.networkMode === 'lab') return
      void import('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator').then(
        ({ orchestrateOnchainSyncThenSave }) =>
          orchestrateOnchainSyncThenSave({
            walletId: onchainOperationScope.walletId,
            networkMode: onchainOperationScope.networkMode,
            addressType: onchainOperationScope.addressType,
            accountId: onchainOperationScope.accountId,
            syncKind: 'postBroadcast',
            useFullScan: false,
            markFullScanDone: false,
            awaitCompletion: false,
            throwOnError: false,
          }),
      )
    },
  }
}
