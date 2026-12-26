import { requireExistingBarkWorker } from '@/lib/bark/bark-existing-worker'
import type { BarkEmergencyExitScope } from '@/lib/bark/bark-emergency-exit-funding-status'
import { isBarkNetworkMode } from '@/lib/bark/bark-utils'
import {
  capturedBarkOperationScope,
  withBarkOperationScope,
} from '@/lib/bark/bark-wallet-queries'
import {
  isBarkCpfpUnfundableError,
  progressBarkEmergencyExits,
  type BarkEmergencyExitProgressOutcome,
  type ProgressBarkEmergencyExitDeps,
} from '@/lib/bark/perform-bark-emergency-exit'
import type { BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'
import { useBarkEmergencyExitFundingStore } from '@/stores/barkEmergencyExitFundingStore'
import { getCryptoWorker } from '@/workers/crypto-factory'

function barkScopeForProgress(scope: BarkEmergencyExitScope | null): BarkRailScope | null {
  if (scope != null && isBarkNetworkMode(scope.networkMode)) {
    return { walletId: scope.walletId, networkMode: scope.networkMode }
  }
  return capturedBarkOperationScope()
}

export function barkEmergencyExitProgressDeps(
  barkOperationScope: BarkRailScope | null = capturedBarkOperationScope(),
): ProgressBarkEmergencyExitDeps {
  return {
    progress: () =>
      withBarkOperationScope(barkOperationScope, () =>
        requireExistingBarkWorker().progressEmergencyExits(),
      ),
    signChild: (request, feeRateSatPerVb) => {
      requireExistingBarkWorker()
      return getCryptoWorker().signP2aCpfpChild({
        parentTxHex: request.parentTxHex,
        effectiveFeeRateSatPerVb: feeRateSatPerVb,
      })
    },
    provideChild: (parentTxid, childTxHex) =>
      withBarkOperationScope(barkOperationScope, () =>
        requireExistingBarkWorker().provideEmergencyExitCpfp(parentTxid, childTxHex),
      ),
    rememberUnconfirmedChild: (childTxHex) => {
      requireExistingBarkWorker()
      return getCryptoWorker().applyUnconfirmedFundingTx(
        childTxHex,
        Math.floor(Date.now() / 1000),
      )
    },
    onchainTotalSats: async () => {
      requireExistingBarkWorker()
      return (await getCryptoWorker().getBalance()).totalSats
    },
  }
}

/**
 * The one entry point for every progress trigger. Records whether exits are still
 * waiting for confirmed funds for `scope`; a null scope records nothing.
 */
export async function runBarkEmergencyExitProgress(
  scope: BarkEmergencyExitScope | null,
  feeRateSatPerVb: number,
): Promise<BarkEmergencyExitProgressOutcome> {
  const fundingStore = useBarkEmergencyExitFundingStore.getState()
  const barkOperationScope = barkScopeForProgress(scope)
  let outcome: BarkEmergencyExitProgressOutcome
  try {
    outcome = await progressBarkEmergencyExits(
      barkEmergencyExitProgressDeps(barkOperationScope),
      feeRateSatPerVb,
    )
  } catch (err) {
    if (isBarkCpfpUnfundableError(err)) {
      fundingStore.clearFundingStatus()
      if (scope != null) fundingStore.recordUnfundedParents(scope, err.unfundedParentTxids)
    }
    throw err
  }
  if (scope != null) fundingStore.recordProgressOutcome(scope, outcome)
  return outcome
}
