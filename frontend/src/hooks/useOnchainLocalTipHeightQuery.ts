import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { useActiveRailScopeKey, useRailQueryGate } from '@/hooks/useRailQueryGate'
import {
  onchainWasmStillHoldsOperationScope,
  requireOnchainWasmHoldsOperationScope,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { railQueryKey } from '@/lib/wallet/session/rail-query-keys'
import { readChangesetLocalTipHeight } from '@/lib/wallet/signet-mutinynet-chain-classifier'
import { useCryptoStore } from '@/stores/cryptoStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useActiveOnchainDashboardValues } from '@/hooks/useActiveDashboardValues'
import type { TransactionDetails } from '@/workers/crypto-types'

export function onchainLocalTipHeightQueryKey(
  scopeKey: string | null,
  transactionListGeneration: number,
) {
  return railQueryKey('onchain', scopeKey, 'local-tip-height', transactionListGeneration)
}

/**
 * Counts replacements of the transaction list, including one whose rows are unchanged.
 *
 * Confirmation counts are the local chain tip minus each row's block height.
 * A sync can advance that tip and call `setTransactions` with an equal list:
 * same txids, same heights. A query key built from those fields would not
 * change, so the tip would stay stale. The generation changes on array
 * identity, which makes the query run again. This is not the activity page,
 * and it does not poll.
 */
function useTransactionListGeneration(transactions: TransactionDetails[]): number {
  const [snapshot, setSnapshot] = useState({ transactions, generation: 0 })
  if (snapshot.transactions !== transactions) {
    setSnapshot({ transactions, generation: snapshot.generation + 1 })
  }
  return snapshot.transactions === transactions ? snapshot.generation : snapshot.generation + 1
}

export function useOnchainLocalTipHeightQuery() {
  const onchainScope = useDashboardStore((state) => state.activeDashboardScopes.onchain)
  const scopeKey = useActiveRailScopeKey('onchain')
  const gate = useRailQueryGate('onchain')
  const transactions = useActiveOnchainDashboardValues().transactions
  const transactionListGeneration = useTransactionListGeneration(transactions)

  return useQuery({
    queryKey: onchainLocalTipHeightQueryKey(scopeKey, transactionListGeneration),
    enabled:
      gate.enabled &&
      onchainScope != null &&
      onchainScope.networkMode !== 'lab',
    queryFn: () => readLocalTipHeightFromLoadedWallet(onchainScope),
    refetchOnWindowFocus: false,
  })
}

async function readLocalTipHeightFromLoadedWallet(
  operationScope: OnchainRailDescriptorScope | null,
): Promise<number | null> {
  requireOnchainWasmHoldsOperationScope(operationScope)
  try {
    const changesetJson = await useCryptoStore.getState().exportChangeset()
    requireOnchainWasmHoldsOperationScope(operationScope)
    return readChangesetLocalTipHeight(changesetJson)
  } catch {
    if (!onchainWasmStillHoldsOperationScope(operationScope)) {
      throw new Error('On-chain WASM wallet changed')
    }
    return null
  }
}
