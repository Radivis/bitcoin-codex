import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useOnchainFeeRateSelection } from '@/hooks/useOnchainFeeRateSelection'
import { useRailQueryGate } from '@/hooks/useRailQueryGate'
import { effectiveBarkEmergencyExitMaxFeeRate } from '@/lib/bark/bark-emergency-exit-automated-fee'
import {
  syncBarkEmergencyExitAutomation,
  stopBarkEmergencyExitAutomation,
} from '@/lib/bark/bark-emergency-exit-automation'
import {
  barkQueryFnForScope,
  barkScopeQueryKey,
  withCapturedBarkWorker,
} from '@/lib/bark/bark-wallet-queries'
import { isBarkNetworkMode } from '@/lib/bark/bark-utils'
import { errorMessage } from '@/lib/shared/utils'
import {
  defaultMaxFeeRateSatPerVb,
  resolveAutomatedStepFeeRateSatPerVb,
} from '@/lib/onchain/automated-step-fee-rate'
import { DEFAULT_BARK_EMERGENCY_EXIT_FEE_PRESET } from '@/lib/wallet/wallet-domain-types'
import { getActiveBarkDashboardScope } from '@/lib/wallet/session/active-dashboard-scopes'
import type { BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'
import {
  clearBarkEmergencyExitAutomationPause,
  pauseBarkEmergencyExitAutomation,
  useBarkEmergencyExitAutomationStore,
} from '@/stores/barkEmergencyExitAutomationStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { selectCommittedNetworkMode, useWalletStore } from '@/stores/walletStore'
import type { BarkEmergencyExitFeePrefs, PendingEmergencyClaim } from '@/workers/bark-api'
import { getBarkWorker } from '@/workers/bark-factory'

export function barkPendingEmergencyClaimQueryKey(scope: BarkRailScope | null) {
  return barkScopeQueryKey(scope, 'pending-emergency-claim')
}

export function barkProceedAutomaticallyQueryKey(scope: BarkRailScope | null) {
  return barkScopeQueryKey(scope, 'proceed-automatically')
}

export function barkEmergencyExitFeePrefsQueryKey(scope: BarkRailScope | null) {
  return barkScopeQueryKey(scope, 'emergency-exit-fee-prefs')
}

function replaceFeePrefs(
  current: BarkEmergencyExitFeePrefs | undefined,
  next: Partial<BarkEmergencyExitFeePrefs>,
  fallbackPreset: BarkEmergencyExitFeePrefs['feePresetLabel'],
): BarkEmergencyExitFeePrefs {
  return {
    feePresetLabel: next.feePresetLabel ?? current?.feePresetLabel ?? fallbackPreset,
    maxFeeRateSatPerVb:
      next.maxFeeRateSatPerVb !== undefined
        ? next.maxFeeRateSatPerVb
        : (current?.maxFeeRateSatPerVb ?? null),
  }
}

function writeFeePrefsCache(
  queryClient: QueryClient,
  feePrefsKey: ReturnType<typeof barkEmergencyExitFeePrefsQueryKey>,
  next: Partial<BarkEmergencyExitFeePrefs>,
  fallbackPreset: BarkEmergencyExitFeePrefs['feePresetLabel'],
): void {
  queryClient.setQueryData(feePrefsKey, (current: BarkEmergencyExitFeePrefs | undefined) =>
    replaceFeePrefs(current, next, fallbackPreset),
  )
}

/**
 * Persisted emergency-exit reads and the fee-pref writes.
 * Start, progress, and claim stay on the page hook.
 */
export function useBarkEmergencyExitPersistedState() {
  const barkScope = useDashboardStore((state) => state.activeDashboardScopes.bark)
  const gate = useRailQueryGate('bark')
  const committedNetworkMode = useWalletStore(selectCommittedNetworkMode)
  const networkMode = barkScope?.networkMode ?? committedNetworkMode
  const feeSelection = useOnchainFeeRateSelection(networkMode)
  const queryClient = useQueryClient()
  const enabled = gate.enabled && barkScope != null

  const pendingClaimQuery = useQuery({
    queryKey: barkPendingEmergencyClaimQueryKey(barkScope),
    enabled,
    queryFn: () =>
      barkQueryFnForScope(barkScope, () => getBarkWorker().readPendingEmergencyClaim()),
  })
  const proceedAutomaticallyQuery = useQuery({
    queryKey: barkProceedAutomaticallyQueryKey(barkScope),
    enabled,
    queryFn: () =>
      barkQueryFnForScope(barkScope, () => getBarkWorker().readProceedAutomatically()),
  })
  const feePrefsQuery = useQuery({
    queryKey: barkEmergencyExitFeePrefsQueryKey(barkScope),
    enabled,
    queryFn: () =>
      barkQueryFnForScope(barkScope, () => getBarkWorker().readEmergencyExitFeePrefs()),
  })

  const proceedAutomatically = proceedAutomaticallyQuery.data === true
  const pausedReason = useBarkEmergencyExitAutomationStore(
    (automationState) => automationState.pausedReason,
  )
  const automatedFeePresetLabel =
    feePrefsQuery.data?.feePresetLabel ?? DEFAULT_BARK_EMERGENCY_EXIT_FEE_PRESET
  const maxFeeRateSatPerVb = effectiveBarkEmergencyExitMaxFeeRate(
    feePrefsQuery.data?.maxFeeRateSatPerVb ?? null,
    feeSelection.presetSatPerVbByLabel.High,
  )
  const automatedFeeResolution = resolveAutomatedStepFeeRateSatPerVb(
    automatedFeePresetLabel,
    feeSelection.presetSatPerVbByLabel,
    maxFeeRateSatPerVb,
  )
  const displayedPauseReason =
    !proceedAutomatically
      ? null
      : (pausedReason ?? (automatedFeeResolution.capExceeded ? 'feeCapExceeded' : null))
  const feeRateForActions = proceedAutomatically
    ? automatedFeeResolution.feeRateSatPerVb
    : feeSelection.effectiveFeeRate

  function feeCapBlocksBroadcast(): boolean {
    if (!proceedAutomatically) return false
    if (pausedReason === 'feeCapExceeded' || automatedFeeResolution.capExceeded) {
      if (pausedReason !== 'feeCapExceeded') {
        pauseBarkEmergencyExitAutomation('feeCapExceeded')
      }
      return true
    }
    return false
  }

  async function onProceedAutomaticallyChange(enabledProceeding: boolean) {
    const operationScope = getActiveBarkDashboardScope()
    if (operationScope == null || !isBarkNetworkMode(operationScope.networkMode)) return
    const queryKey = barkProceedAutomaticallyQueryKey(operationScope)
    const feePrefsKey = barkEmergencyExitFeePrefsQueryKey(operationScope)
    queryClient.setQueryData(queryKey, enabledProceeding)
    try {
      await withCapturedBarkWorker(operationScope, () =>
        getBarkWorker().writeProceedAutomatically(enabledProceeding),
      )
      if (enabledProceeding) {
        const maxFeeRate = defaultMaxFeeRateSatPerVb(feeSelection.presetSatPerVbByLabel.High)
        await withCapturedBarkWorker(operationScope, () =>
          getBarkWorker().writeEmergencyExitMaxFeeRate(maxFeeRate),
        )
        writeFeePrefsCache(
          queryClient,
          feePrefsKey,
          { maxFeeRateSatPerVb: maxFeeRate },
          automatedFeePresetLabel,
        )
        void syncBarkEmergencyExitAutomation({
          walletId: operationScope.walletId,
          networkMode: operationScope.networkMode,
        })
      } else {
        stopBarkEmergencyExitAutomation()
      }
    } catch (err) {
      queryClient.setQueryData(queryKey, !enabledProceeding)
      if (enabledProceeding) {
        await withCapturedBarkWorker(operationScope, () =>
          getBarkWorker().writeProceedAutomatically(false),
        ).catch(() => undefined)
      }
      toast.error(errorMessage(err) || 'Could not save automatic proceeding')
    }
  }

  async function onAutomaticFeePresetChange(
    feePresetLabel: BarkEmergencyExitFeePrefs['feePresetLabel'],
  ) {
    const operationScope = getActiveBarkDashboardScope()
    if (operationScope == null) return
    const feePrefsKey = barkEmergencyExitFeePrefsQueryKey(operationScope)
    try {
      await withCapturedBarkWorker(operationScope, () =>
        getBarkWorker().writeEmergencyExitFeePreset(feePresetLabel),
      )
      writeFeePrefsCache(queryClient, feePrefsKey, { feePresetLabel }, feePresetLabel)
      clearBarkEmergencyExitAutomationPause()
    } catch (err) {
      toast.error(errorMessage(err) || 'Could not save the fee rate')
    }
  }

  async function onMaxFeeRateChange(nextMaxFeeRateSatPerVb: number) {
    const operationScope = getActiveBarkDashboardScope()
    if (operationScope == null) return
    const feePrefsKey = barkEmergencyExitFeePrefsQueryKey(operationScope)
    try {
      await withCapturedBarkWorker(operationScope, () =>
        getBarkWorker().writeEmergencyExitMaxFeeRate(nextMaxFeeRateSatPerVb),
      )
      writeFeePrefsCache(
        queryClient,
        feePrefsKey,
        { maxFeeRateSatPerVb: nextMaxFeeRateSatPerVb },
        automatedFeePresetLabel,
      )
      clearBarkEmergencyExitAutomationPause()
    } catch (err) {
      toast.error(errorMessage(err) || 'Could not save the maximum fee rate')
    }
  }

  return {
    pendingEmergencyClaim: (pendingClaimQuery.data ?? null) as PendingEmergencyClaim | null,
    proceedAutomatically,
    proceedAutomaticallyPending: proceedAutomaticallyQuery.isPending,
    onProceedAutomaticallyChange: (enabledProceeding: boolean) =>
      void onProceedAutomaticallyChange(enabledProceeding),
    onAutomaticFeePresetChange: (
      preset: BarkEmergencyExitFeePrefs['feePresetLabel'],
      _rateSatPerVb: number,
    ) => void onAutomaticFeePresetChange(preset),
    onMaxFeeRateChange: (nextMaxFeeRateSatPerVb: number) =>
      void onMaxFeeRateChange(nextMaxFeeRateSatPerVb),
    displayedPauseReason,
    feeRateForActions,
    feeCapBlocksBroadcast,
    manualFeePresetSelection: feeSelection.feePresetSelection,
    automatedFeePresetLabel,
    presetSatPerVbByLabel: feeSelection.presetSatPerVbByLabel,
    feeEstimatesRefreshing: feeSelection.feeEstimatesRefreshing,
    customFeeRate: feeSelection.customFeeRate,
    useCustomFee: feeSelection.useCustomFee,
    maxFeeRateSatPerVb,
    onSelectManualPreset: feeSelection.handleSelectFeePreset,
    setCustomFeeRate: feeSelection.setCustomFeeRate,
    onSelectCustomMode: feeSelection.handleSelectCustomMode,
  }
}
