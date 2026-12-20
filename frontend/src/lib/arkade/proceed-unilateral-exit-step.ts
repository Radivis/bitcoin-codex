import { awaitArkadeLoadQuiescence } from '@/lib/wallet/lifecycle/arkade-load-lifecycle-orchestrator'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { persistBumperSidecarBestEffort } from '@/lib/wallet/persist-bumper-sidecar-after-sync'
import { getArkadeWorker } from '@/workers/arkade-factory'
import type { ArkadeVtxoOutpoint } from '@/workers/arkade-api'
import { sortArkadeVtxoOutpoints } from '@/workers/arkade-api'

export const ARKADE_WALLET_UNLOCKED_ERROR = 'Wallet must be unlocked'

export function assertArkadeSessionUnlocked(
  activeWalletId: number | null,
): asserts activeWalletId is number {
  if (activeWalletId == null) {
    throw new Error(ARKADE_WALLET_UNLOCKED_ERROR)
  }
}

export async function proceedUnilateralExitStepWithGuards(params: {
  walletScope: ArkadeRailScope
  vtxoOutpoints: ArkadeVtxoOutpoint[]
  feeRateSatPerVb: number
}) {
  assertArkadeSessionUnlocked(params.walletScope.walletId)
  await awaitArkadeLoadQuiescence()
  const result = await getArkadeWorker().proceedUnilateralExitStep({
    walletScope: params.walletScope,
    vtxoOutpoints: sortArkadeVtxoOutpoints(params.vtxoOutpoints),
    feeRateSatPerVb: params.feeRateSatPerVb,
  })
  await persistBumperSidecarBestEffort(
    {
      walletId: params.walletScope.walletId,
      networkMode: params.walletScope.networkMode,
    },
    'after proceed',
  )
  return result
}
