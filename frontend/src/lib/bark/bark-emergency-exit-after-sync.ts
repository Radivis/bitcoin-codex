import { claimTransactionVisibility } from '@/lib/bark/bark-claim-transaction-visibility'
import { progressBarkEmergencyExitAutomatically } from '@/lib/bark/bark-emergency-exit-automation'
import { barkEmergencyExitScopeFor } from '@/lib/bark/bark-emergency-exit-funding-status'
import { requireExistingBarkWorker } from '@/lib/bark/bark-existing-worker'
import { runBarkEmergencyExitProgress } from '@/lib/bark/bark-emergency-exit-progress-deps'
import { isBarkNetworkMode } from '@/lib/bark/bark-utils'
import { withBarkOperationScope } from '@/lib/bark/bark-wallet-queries'
import { isBarkSessionGoneError } from '@/lib/bark/perform-bark-emergency-exit'
import { pendingClaimDecision } from '@/lib/bark/bark-emergency-claim'
import { presetRatesForNetwork } from '@/hooks/useEsploraFeePresets'
import type { BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'
import { getEsploraUrl } from '@/lib/wallet/bitcoin-utils'
import { loadCustomEsploraUrl } from '@/lib/wallet/wallet-utils'
import { useBarkEmergencyExitFundingStore } from '@/stores/barkEmergencyExitFundingStore'
import { useWalletStore, type NetworkMode } from '@/stores/walletStore'

function barkScopeForSyncSettle(
  walletId: number | null,
  networkMode: NetworkMode,
): BarkRailScope | null {
  if (walletId == null || !isBarkNetworkMode(networkMode)) return null
  return { walletId, networkMode }
}

async function reconcilePendingEmergencyClaim(
  networkMode: NetworkMode,
  barkOperationScope: BarkRailScope | null,
): Promise<void> {
  const pending = await withBarkOperationScope(barkOperationScope, () =>
    requireExistingBarkWorker().readPendingEmergencyClaim(),
  )
  if (pending == null) return
  const rows = await withBarkOperationScope(barkOperationScope, () =>
    requireExistingBarkWorker().listEmergencyExits(),
  )
  const customUrl = await loadCustomEsploraUrl(networkMode)
  const esploraUrl = getEsploraUrl(networkMode, customUrl)
  const visibility =
    esploraUrl.length === 0
      ? 'unknown'
      : await claimTransactionVisibility(esploraUrl, pending.txid)
  if (
    pendingClaimDecision({ vtxoIds: pending.vtxoIds, rows, visibility }) === 'clear'
  ) {
    await withBarkOperationScope(barkOperationScope, () =>
      requireExistingBarkWorker().writePendingEmergencyClaim(null),
    )
  }
}

/**
 * After a successful Bark sync: drop a claim Bark has now seen, then broadcast
 * exits that are already started. An empty exit list skips progress.
 */
export async function settleBarkEmergencyExitAfterSync(
  networkMode: NetworkMode,
  walletId: number | null = useWalletStore.getState().activeWalletId,
): Promise<void> {
  try {
    await settleBarkEmergencyExitWhileSessionExists(networkMode, walletId)
  } catch (error) {
    if (isBarkSessionGoneError(error)) return
    throw error
  }
}

async function settleBarkEmergencyExitWhileSessionExists(
  networkMode: NetworkMode,
  walletId: number | null,
): Promise<void> {
  const barkOperationScope = barkScopeForSyncSettle(walletId, networkMode)
  await reconcilePendingEmergencyClaim(networkMode, barkOperationScope)
  const rows = await withBarkOperationScope(barkOperationScope, () =>
    requireExistingBarkWorker().listEmergencyExits(),
  )
  if (rows.length === 0) {
    const fundingStore = useBarkEmergencyExitFundingStore.getState()
    fundingStore.clearFundingStatus()
    fundingStore.clearUnfundedParents()
    return
  }
  const scope = barkEmergencyExitScopeFor(walletId, networkMode)
  const proceedAutomatically = await withBarkOperationScope(barkOperationScope, () =>
    requireExistingBarkWorker().readProceedAutomatically(),
  )
  if (proceedAutomatically) {
    await progressBarkEmergencyExitAutomatically({ scope, networkMode })
    return
  }
  const feeRates = await presetRatesForNetwork(networkMode)
  requireExistingBarkWorker()
  await runBarkEmergencyExitProgress(scope, feeRates.High)
}
