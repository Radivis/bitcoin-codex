import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { useWalletStore } from '@/stores/walletStore'
import { useActiveOnchainDashboardValues } from '@/hooks/useActiveDashboardValues'
import { useCryptoStore } from '@/stores/cryptoStore'
import { useSendStore } from '@/stores/sendStore'
import { toBitcoinNetwork } from '@/lib/wallet/bitcoin-utils'
import { runWithOptionalEsploraFallback } from '@/lib/esplora/esplora-fallback'
import { persistCapturedOnchainChangeset } from '@/lib/wallet/persist-captured-onchain-changeset'
import { awaitOnchainQuiescenceBeforeDescriptorMutation } from '@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard'
import { requireOnchainWasmHoldsOperationScope } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { committedOnchainOperationScope } from '@/lib/wallet/session/active-dashboard-values'
import { walletLabOwner } from '@/lib/lab/lab-owner'
import { labBitcoinAddressesEqual } from '@/lib/lab/lab-utils'
import { getLabWorker, initLabWorkerWithState } from '@/workers/lab-factory'
import { runLabOp } from '@/lib/lab/lab-coordinator'
import { labOpAddSignedTransaction } from '@/lib/lab/lab-worker-operations'
import { setLabChainStateCache } from '@/hooks/useLabChainStateQuery'
import { invalidateLabPaginatedQueries } from '@/lib/lab/lab-paginated-queries'
import { errorMessage } from '@/lib/shared/utils'
import { isWalletAlreadyBorrowedError } from '@/lib/shared/wasm-crypto-error'
import { formatAmountInputFromSats } from '@/lib/wallet/bitcoin-dust'
import { onchainDustPrepareWarningLines } from '@/lib/wallet/send/onchain-dust-prepare-messages'
import { reviewUtxoToOutpoint } from '@/lib/wallet/manual-utxo-selection'

const TRANSACTION_BROADCAST_RECORD_FAILURE_PREFIX =
  'Transaction broadcast, but the wallet could not record the spend:'

const POST_BROADCAST_RECORD_WARNING_DURATION_MS = 8_000

class BroadcastSpendRecordError extends Error {
  readonly txid: string

  constructor(txid: string, recordError: unknown) {
    super(`${TRANSACTION_BROADCAST_RECORD_FAILURE_PREFIX} ${errorMessage(recordError)}`, {
      cause: recordError,
    })
    this.name = 'BroadcastSpendRecordError'
    this.txid = txid
  }
}

/**
 * Mutation to prepare a PSBT (mainnet/testnet/signet/regtest).
 * Caller handles change-free modal then `applyChangeFreeBump: true` when the user opts in.
 */
export function useBuildTransactionMutation() {
  const networkMode = useWalletStore((walletState) => walletState.networkMode)
  const prepareOnchainSendTransaction = useCryptoStore(
    (cryptoState) => cryptoState.prepareOnchainSendTransaction,
  )

  return useMutation({
    mutationFn: async (params: {
      normalizedRecipient: string
      amountSats: number
      effectiveFeeRate: number
      applyChangeFreeBump?: boolean
    }) => {
      const network = toBitcoinNetwork(networkMode)
      return prepareOnchainSendTransaction({
        toAddress: params.normalizedRecipient,
        amountSats: params.amountSats,
        feeRateSatPerVb: params.effectiveFeeRate,
        network,
        applyChangeFreeBump: params.applyChangeFreeBump ?? false,
      })
    },
    onError: (err) => {
      console.error('Build transaction failed:', err)
      toast.error(errorMessage(err) || 'Failed to build transaction')
    },
  })
}

/**
 * Apply the broadcast spend immediately. Esplora scan HTTP drops the WASM
 * session borrow, so this can run while a scan is in flight. If the scan is
 * applying its update, retry after that scan finishes.
 */
async function applyBroadcastSpendToCommittedSession(rawTxHex: string): Promise<void> {
  const { applyUnconfirmedFundingTx } = useCryptoStore.getState()
  const lastSeenUnixSeconds = Math.floor(Date.now() / 1000)
  try {
    await applyUnconfirmedFundingTx(rawTxHex, lastSeenUnixSeconds)
  } catch (applyError) {
    if (!isWalletAlreadyBorrowedError(applyError)) {
      throw applyError
    }
    await awaitOnchainQuiescenceBeforeDescriptorMutation()
    await applyUnconfirmedFundingTx(rawTxHex, lastSeenUnixSeconds)
  }
}

/**
 * Mutation to broadcast a transaction (mainnet/testnet/signet/regtest).
 * Signs and extracts from PSBT, broadcasts via Esplora, then records the
 * signed transaction as unconfirmed so spent inputs cannot be selected again.
 * Review is cleared and Dashboard opens after that record attempt. Persist
 * then aborts any in-flight loaded-wallet scan without waiting for that scan
 * and without terminating the crypto worker. Post-broadcast `syncWallet` runs
 * in the background after the aborted scan's WASM call settles.
 */
export function useBroadcastTransactionMutation() {
  const navigate = useNavigate()
  const networkMode = useWalletStore((walletState) => walletState.networkMode)
  const psbt = useSendStore((sendState) => sendState.psbt)
  const reset = useSendStore((sendState) => sendState.reset)

  return useMutation({
    mutationFn: async () => {
      if (!psbt) throw new Error('No PSBT to broadcast')

      const { signAndExtractTransaction, broadcastTransaction } = useCryptoStore.getState()
      const operationScope = committedOnchainOperationScope()
      requireOnchainWasmHoldsOperationScope(operationScope)

      const rawTxHex = await signAndExtractTransaction(psbt)

      const txid = await runWithOptionalEsploraFallback(networkMode, (esploraUrl) =>
        broadcastTransaction(rawTxHex, esploraUrl),
      )

      const leaveReviewForDashboard = () => {
        reset()
        navigate({ to: '/wallet' })
      }

      const startPostBroadcastSync = () => {
        if (operationScope == null || operationScope.networkMode === 'lab') {
          return
        }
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
      }

      try {
        if (operationScope != null) {
          requireOnchainWasmHoldsOperationScope(operationScope)
          await applyBroadcastSpendToCommittedSession(rawTxHex)
        }
      } catch (recordError) {
        startPostBroadcastSync()
        throw new BroadcastSpendRecordError(txid, recordError)
      } finally {
        leaveReviewForDashboard()
      }

      try {
        if (operationScope != null) {
          await persistCapturedOnchainChangeset(operationScope, {
            persistEvenWhenSyncFailed: true,
          })
        }
      } catch (recordError) {
        startPostBroadcastSync()
        throw new BroadcastSpendRecordError(txid, recordError)
      }

      startPostBroadcastSync()

      return { txid }
    },
    onSuccess: ({ txid }) => {
      toast.success(`Transaction broadcast! TXID: ${txid.slice(0, 16)}...`)
    },
    onError: (err) => {
      if (err instanceof BroadcastSpendRecordError) {
        toast.warning(
          `Transaction broadcast (${err.txid}). This device could not record the spend yet; the next sync will pick it up.`,
          { duration: POST_BROADCAST_RECORD_WARNING_DURATION_MS },
        )
        return
      }
      toast.error(`Broadcast failed: ${errorMessage(err)}`)
    },
  })
}

/**
 * Mutation to build, sign, and add a lab transaction to the mempool.
 * Uses lab worker and crypto worker.
 */
export function useLabSendMutation() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const activeWalletId = useWalletStore((walletState) => walletState.activeWalletId)
  const currentAddress = useActiveOnchainDashboardValues().currentAddress
  const getLabChangeAddress = useCryptoStore((cryptoState) => cryptoState.getLabChangeAddress)
  const buildAndSignLabTransaction = useCryptoStore((cryptoState) => cryptoState.buildAndSignLabTransaction)
  const reset = useSendStore((sendState) => sendState.reset)

  return useMutation({
    mutationFn: async ({
      normalizedRecipient,
      amountSats,
      effectiveFeeRate,
      applyChangeFreeBump,
    }: {
      normalizedRecipient: string
      amountSats: number
      effectiveFeeRate: number
      applyChangeFreeBump?: boolean
    }) => {
      if (activeWalletId == null) throw new Error('No active wallet')

      const operationScope = committedOnchainOperationScope()
      requireOnchainWasmHoldsOperationScope(operationScope)

      const { signedTxHex, labMempoolTransactionMetadata } = await runLabOp(async () => {
        await initLabWorkerWithState()
        const labWorker = getLabWorker()
        const walletChangeAddress = await getLabChangeAddress()

        const knownRecipientOwner =
          currentAddress != null &&
          labBitcoinAddressesEqual(normalizedRecipient, currentAddress)
            ? walletLabOwner(activeWalletId)
            : undefined

        const {
          reviewInputUtxos,
          isManualUtxoSelectionActive,
        } = useSendStore.getState()
        const selectedOutpoints =
          isManualUtxoSelectionActive && reviewInputUtxos != null
            ? reviewInputUtxos.map(reviewUtxoToOutpoint)
            : undefined

        const { utxosJson, mempoolMetadata, totalInput } =
          await labWorker.prepareLabWalletTransaction({
            walletId: activeWalletId,
            toAddress: normalizedRecipient,
            amountSats,
            feeRateSatPerVb: effectiveFeeRate,
            walletChangeAddress,
            knownRecipientOwner,
            selectedOutpoints,
          })

        const signedLabTransaction = await buildAndSignLabTransaction({
          utxosJson,
          toAddress: normalizedRecipient,
          amountSats,
          feeRateSatPerVb: effectiveFeeRate,
          changeAddress: walletChangeAddress,
          applyChangeFreeBump: applyChangeFreeBump ?? false,
        })
        const {
          signedTxHex,
          feeSats,
          hasChange,
          finalAmountSats,
          isRaisedToMinDust,
          isBumpedChangeFree,
        } = signedLabTransaction

        const { amountUnit } = useSendStore.getState()
        if (isRaisedToMinDust || isBumpedChangeFree) {
          toast.warning(
            onchainDustPrepareWarningLines({
              isRaisedToMinDust,
              isBumpedChangeFree,
            }).join(' '),
          )
          useSendStore.setState({
            amount: formatAmountInputFromSats(finalAmountSats, amountUnit),
            onchainDustWarning: {
              previousSats: signedLabTransaction.originalAmountSats,
              isRaisedToMinDust,
              isBumpedChangeFree,
            },
          })
        }

        const outputsDetail = hasChange
          ? [
              {
                ...mempoolMetadata.outputsDetail[0],
                amountSats: finalAmountSats,
              },
              {
                address: walletChangeAddress,
                amountSats: totalInput - finalAmountSats - feeSats,
                isChange: true as const,
                owner: mempoolMetadata.sender,
              },
            ]
          : [
              {
                ...mempoolMetadata.outputsDetail[0],
                amountSats: totalInput - feeSats,
              },
            ]

        const labMempoolTransactionMetadata = {
          ...mempoolMetadata,
          feeSats,
          hasChange,
          outputsDetail,
        }

        return { signedTxHex, labMempoolTransactionMetadata }
      })

      const labState = await labOpAddSignedTransaction(
        signedTxHex,
        labMempoolTransactionMetadata,
      )
      requireOnchainWasmHoldsOperationScope(operationScope)
      await persistCapturedOnchainChangeset(operationScope)
      return labState
    },
    onSuccess: (state) => {
      setLabChainStateCache(queryClient, state)
      void invalidateLabPaginatedQueries(queryClient)
      toast.success('Transaction added to mempool')
      reset()
      navigate({ to: '/wallet' })
    },
    onError: (err) => {
      console.error('Lab send failed:', err)
      toast.error(`Lab send failed: ${errorMessage(err)}`)
    },
  })
}
