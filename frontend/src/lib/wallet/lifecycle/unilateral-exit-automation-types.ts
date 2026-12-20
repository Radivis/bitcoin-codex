import type { SendFeePresetLabel } from '@/lib/esplora/esplora-fee-estimates'
import { arkadeRailScopeKey, type ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'

export type UnilateralExitAutomationPausedReason =
  | 'feeCapExceeded'
  | 'bumperInsufficient'
  | 'error'
  | 'userDisabled'

export type UnilateralExitAutomationPrefs = {
  enabled: boolean
  feePresetLabel: SendFeePresetLabel
  maxFeeRateSatPerVb: number
}

export type UnilateralExitAutomationSnapshot = {
  prefs: UnilateralExitAutomationPrefs
  pausedReason: UnilateralExitAutomationPausedReason | null
  lastErrorMessage: string | null
  scheduling: 'idle' | 'scheduled' | 'paused'
}

export function defaultUnilateralExitAutomationPrefs(): UnilateralExitAutomationPrefs {
  return {
    enabled: false,
    feePresetLabel: 'Medium',
    maxFeeRateSatPerVb: 10,
  }
}

export function unilateralExitAutomationPrefsKey(
  scope: Pick<ArkadeRailScope, 'walletId' | 'networkMode' | 'arkadeAccountId'>,
): string {
  return arkadeRailScopeKey(scope)
}
