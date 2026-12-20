import { isArkadeSupportedNetworkMode } from '@/lib/arkade/arkade-endpoints'
import { useDashboardStore } from '@/stores/dashboardStore'
import {
  EMPTY_ARKADE_DASHBOARD_VALUES,
  EMPTY_ONCHAIN_DASHBOARD_VALUES,
  getCommittedAccountId,
  getCommittedAddressType,
  getCommittedNetworkMode,
  useWalletStore,
  type ArkadeDashboardValues,
  type OnchainDashboardValues,
} from '@/stores/walletStore'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { barkRailScopeKey } from '@/lib/wallet/lifecycle/bark-rail-types'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import {
  getBarkSyncLifecycleSnapshot,
  type BarkSyncLifecycleSnapshot,
} from '@/lib/wallet/lifecycle/bark-sync-lifecycle-orchestrator'

export function onchainDashboardValuesFromMap(
  dashboardByScope: Record<string, OnchainDashboardValues> | undefined,
  scope: OnchainRailDescriptorScope | null,
): OnchainDashboardValues {
  if (scope == null) {
    return EMPTY_ONCHAIN_DASHBOARD_VALUES
  }
  return dashboardByScope?.[onchainRailDescriptorScopeKey(scope)] ?? EMPTY_ONCHAIN_DASHBOARD_VALUES
}

export function arkadeDashboardValuesFromMap(
  dashboardByScope: Record<string, ArkadeDashboardValues> | undefined,
  scope: ArkadeRailScope | null,
): ArkadeDashboardValues {
  if (scope == null) {
    return EMPTY_ARKADE_DASHBOARD_VALUES
  }
  return dashboardByScope?.[arkadeRailScopeKey(scope)] ?? EMPTY_ARKADE_DASHBOARD_VALUES
}

export function readOnchainDashboardValuesForScope(
  scope: OnchainRailDescriptorScope | null,
): OnchainDashboardValues {
  return onchainDashboardValuesFromMap(
    useWalletStore.getState().onchainDashboardByScope,
    scope,
  )
}

export function readArkadeDashboardValuesForScope(
  scope: ArkadeRailScope | null,
): ArkadeDashboardValues {
  return arkadeDashboardValuesFromMap(
    useWalletStore.getState().arkadeDashboardByScope,
    scope,
  )
}

export function readActiveOnchainDashboardValues(): OnchainDashboardValues {
  return readOnchainDashboardValuesForScope(
    useDashboardStore.getState().activeDashboardScopes.onchain,
  )
}

export function readActiveArkadeDashboardValues(): ArkadeDashboardValues {
  return readArkadeDashboardValuesForScope(
    useDashboardStore.getState().activeDashboardScopes.arkade,
  )
}

export function readActiveBarkDashboardValues(): Pick<
  BarkSyncLifecycleSnapshot,
  'spendableSats' | 'lockedSats' | 'exitingSats' | 'lastSuccessfulSyncAt'
> {
  const barkScope = useDashboardStore.getState().activeDashboardScopes.bark
  if (barkScope == null) {
    return {
      spendableSats: null,
      lockedSats: null,
      exitingSats: null,
      lastSuccessfulSyncAt: null,
    }
  }
  const snapshot = getBarkSyncLifecycleSnapshot(barkScope)
  return {
    spendableSats: snapshot.spendableSats,
    lockedSats: snapshot.lockedSats,
    exitingSats: snapshot.exitingSats,
    lastSuccessfulSyncAt: snapshot.lastSuccessfulSyncAt,
  }
}

export function activeBarkDashboardScopeKey(): string | null {
  const barkScope = useDashboardStore.getState().activeDashboardScopes.bark
  return barkScope == null ? null : barkRailScopeKey(barkScope)
}

export function committedOnchainOperationScope(): OnchainRailDescriptorScope | null {
  const { activeWalletId } = useWalletStore.getState()
  if (activeWalletId == null) {
    return null
  }
  return {
    walletId: activeWalletId,
    networkMode: getCommittedNetworkMode(),
    addressType: getCommittedAddressType(),
    accountId: getCommittedAccountId(),
  }
}

export function committedArkadeOperationScope(): ArkadeRailScope | null {
  const { activeWalletId, activeArkadeAccountId } = useWalletStore.getState()
  const networkMode = getCommittedNetworkMode()
  if (
    activeWalletId == null ||
    activeArkadeAccountId == null ||
    !isArkadeSupportedNetworkMode(networkMode)
  ) {
    return null
  }
  return {
    walletId: activeWalletId,
    networkMode,
    arkadeAccountId: activeArkadeAccountId,
  }
}

export function writeCommittedOnchainDashboard(
  patch: Partial<OnchainDashboardValues>,
): void {
  const operationScope = committedOnchainOperationScope()
  if (operationScope == null) {
    return
  }
  useWalletStore.getState().writeOnchainDashboard(operationScope, patch)
}

export function writeCommittedArkadeDashboard(
  patch: Partial<ArkadeDashboardValues>,
): void {
  const operationScope = committedArkadeOperationScope()
  if (operationScope == null) {
    return
  }
  useWalletStore.getState().writeArkadeDashboard(operationScope, patch)
}
