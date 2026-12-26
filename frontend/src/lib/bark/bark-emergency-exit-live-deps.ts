import {
  barkEmergencyExitProgressDeps,
  runBarkEmergencyExitProgress,
} from '@/lib/bark/bark-emergency-exit-progress-deps'
import type { ClaimBarkEmergencyExitDeps } from '@/lib/bark/perform-bark-emergency-exit'
import type { StartBarkEmergencyExitDeps } from '@/lib/bark/perform-bark-emergency-exit'
import {
  capturedBarkOperationScope,
  withBarkOperationScope,
} from '@/lib/bark/bark-wallet-queries'
import { runWithOptionalEsploraFallback } from '@/lib/esplora/esplora-fallback'
import { committedOnchainOperationScope } from '@/lib/wallet/session/active-dashboard-values'
import { useWalletStore } from '@/stores/walletStore'
import type { BarkEmergencyExitEstimate } from '@/workers/bark-api'
import { getBarkWorker } from '@/workers/bark-factory'
import { getCryptoWorker } from '@/workers/crypto-factory'

export { barkEmergencyExitProgressDeps, runBarkEmergencyExitProgress }

export type ReviewBarkEmergencyExitDeps = {
  estimate: (vtxoIds: string[], feeRateSatPerVb: number) => Promise<BarkEmergencyExitEstimate>
}

export function barkEmergencyExitReviewDeps(): ReviewBarkEmergencyExitDeps {
  const barkOperationScope = capturedBarkOperationScope()
  return {
    estimate: (vtxoIds, feeRateSatPerVb) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().estimateEmergencyExit(vtxoIds, feeRateSatPerVb),
      ),
  }
}

export function barkEmergencyExitStartDeps(): StartBarkEmergencyExitDeps {
  const barkOperationScope = capturedBarkOperationScope()
  return {
    start: (vtxoIds) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().startEmergencyExit(vtxoIds),
      ),
  }
}

export function barkEmergencyExitClaimDeps(): ClaimBarkEmergencyExitDeps {
  const barkOperationScope = capturedBarkOperationScope()
  const onchainOperationScope = committedOnchainOperationScope()
  return {
    pendingVtxoIds: async () => {
      const pending = await withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().readPendingEmergencyClaim(),
      )
      return pending?.vtxoIds ?? []
    },
    drain: (address, feeRateSatPerVb, excludeVtxoIds) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().drainEmergencyExits(address, feeRateSatPerVb, excludeVtxoIds),
      ),
    broadcast: async (rawTxHex) => {
      const { networkMode } = useWalletStore.getState()
      return runWithOptionalEsploraFallback(networkMode, (esploraUrl) =>
        getCryptoWorker().broadcastTransaction(rawTxHex, esploraUrl),
      )
    },
    rememberPendingClaim: (pending) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().writePendingEmergencyClaim(pending),
      ),
    broadcastOnBarkChain: (rawTxHex) =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().broadcastEmergencyExitClaim(rawTxHex),
      ),
    syncExits: () =>
      withBarkOperationScope(barkOperationScope, () => getBarkWorker().syncEmergencyExits()),
    clearPendingClaim: () =>
      withBarkOperationScope(barkOperationScope, () =>
        getBarkWorker().writePendingEmergencyClaim(null),
      ),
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
