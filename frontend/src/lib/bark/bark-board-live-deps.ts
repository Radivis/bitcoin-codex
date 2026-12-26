import type { PerformBarkBoardDeps } from '@/lib/bark/perform-bark-board'
import type { ReviewBarkBoardDeps } from '@/lib/bark/review-bark-board'
import {
  capturedBarkOperationScope,
  withBarkOperationScope,
} from '@/lib/bark/bark-wallet-queries'
import { orchestrateBarkSync } from '@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import { persistCapturedOnchainChangeset } from '@/lib/wallet/persist-captured-onchain-changeset'
import { requireOnchainWasmHoldsOperationScope } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { committedOnchainOperationScope } from '@/lib/wallet/session/active-dashboard-values'
import { useCryptoStore } from '@/stores/cryptoStore'
import { type NetworkMode } from '@/stores/walletStore'
import { getBarkWorker } from '@/workers/bark-factory'

export function barkBoardReviewDeps(networkMode: NetworkMode): ReviewBarkBoardDeps {
  const barkOperationScope = capturedBarkOperationScope()
  return {
    estimateBoardOffchainFee: (amountSats) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().estimateBoardOffchainFee(amountSats),
      ),
    prepareBoardFunding: () =>
      withBarkOperationScope(barkOperationScope, () => getBarkWorker().prepareBoardFunding()),
    prepareOnchainSend: ({ toAddress, amountSats, feeRateSatPerVb }) =>
      useCryptoStore.getState().prepareOnchainSendTransaction({
        toAddress,
        amountSats,
        feeRateSatPerVb,
        network: toBitcoinNetwork(networkMode),
      }),
  }
}

export function barkBoardPerformDeps(): PerformBarkBoardDeps {
  const operationScope = committedOnchainOperationScope()
  const barkOperationScope = capturedBarkOperationScope()
  return {
    signFundingPsbt: async (psbtBase64) => {
      requireOnchainWasmHoldsOperationScope(operationScope)
      return useCryptoStore.getState().signFundingPsbt(psbtBase64)
    },
    submitBoardPsbt: (signedPsbtBase64) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().boardPsbt(signedPsbtBase64),
      ),
    applyUnconfirmedFundingTx: async (rawTxHex) => {
      requireOnchainWasmHoldsOperationScope(operationScope)
      return useCryptoStore.getState().applyUnconfirmedFundingTx(
        rawTxHex,
        Math.floor(Date.now() / 1000),
      )
    },
    persistOnchainChangeset: async () => {
      if (operationScope == null) {
        throw new Error('No active wallet')
      }
      await persistCapturedOnchainChangeset(operationScope)
    },
    startOnchainBackgroundSync: () => {
      if (operationScope == null || operationScope.networkMode === 'lab') return
      void import('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator').then(
        ({ orchestrateOnchainSyncThenSave }) =>
          orchestrateOnchainSyncThenSave({
            walletId: operationScope.walletId,
            networkMode: operationScope.networkMode,
            addressType: operationScope.addressType,
            accountId: operationScope.accountId,
            syncKind: 'postBroadcast',
            useFullScan: false,
            markFullScanDone: false,
            awaitCompletion: false,
            throwOnError: false,
          }),
      )
    },
    syncBark: async () => {
      if (barkOperationScope == null) return
      await orchestrateBarkSync({
        walletId: barkOperationScope.walletId,
        networkMode: barkOperationScope.networkMode,
        throwOnError: false,
      })
    },
  }
}
