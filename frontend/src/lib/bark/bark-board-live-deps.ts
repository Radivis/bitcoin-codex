import type { PerformBarkBoardDeps } from '@/lib/bark/perform-bark-board'
import type { ReviewBarkBoardDeps } from '@/lib/bark/review-bark-board'
import { orchestrateBarkSync } from '@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import { persistCapturedOnchainChangeset } from '@/lib/wallet/persist-captured-onchain-changeset'
import { requireOnchainWasmHoldsOperationScope } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { committedOnchainOperationScope } from '@/lib/wallet/session/active-dashboard-values'
import { useCryptoStore } from '@/stores/cryptoStore'
import { useWalletStore, type NetworkMode } from '@/stores/walletStore'
import { getBarkWorker } from '@/workers/bark-factory'

export function barkBoardReviewDeps(networkMode: NetworkMode): ReviewBarkBoardDeps {
  return {
    estimateBoardOffchainFee: (amountSats) =>
      getBarkWorker().estimateBoardOffchainFee(amountSats),
    prepareBoardFunding: () => getBarkWorker().prepareBoardFunding(),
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
  return {
    signFundingPsbt: async (psbtBase64) => {
      requireOnchainWasmHoldsOperationScope(operationScope)
      return useCryptoStore.getState().signFundingPsbt(psbtBase64)
    },
    submitBoardPsbt: (signedPsbtBase64) => getBarkWorker().boardPsbt(signedPsbtBase64),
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
      const { activeWalletId, networkMode } = useWalletStore.getState()
      if (activeWalletId == null) return
      await orchestrateBarkSync({
        walletId: activeWalletId,
        networkMode,
        throwOnError: false,
      })
    },
  }
}
