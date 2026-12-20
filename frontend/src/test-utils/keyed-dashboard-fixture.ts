import {
  EMPTY_ARKADE_DASHBOARD_VALUES,
  EMPTY_ONCHAIN_DASHBOARD_VALUES,
  type ArkadeDashboardValues,
  type OnchainDashboardValues,
} from '@/stores/walletStore'
import {
  arkadeRailScopeKey,
  type ArkadeRailScope,
} from '@/lib/wallet/lifecycle/arkade-rail-types'
import {
  onchainRailDescriptorScopeKey,
  type OnchainRailDescriptorScope,
} from '@/lib/wallet/lifecycle/onchain-rail-types'

export function onchainDashboardMapForScope(
  scope: OnchainRailDescriptorScope,
  values: Partial<OnchainDashboardValues> = {},
): Record<string, OnchainDashboardValues> {
  return {
    [onchainRailDescriptorScopeKey(scope)]: {
      ...EMPTY_ONCHAIN_DASHBOARD_VALUES,
      ...values,
    },
  }
}

export function writeOnchainDashboardFixture(
  dashboardByScope: Record<string, OnchainDashboardValues>,
  scope: OnchainRailDescriptorScope,
  patch: Partial<OnchainDashboardValues>,
): Record<string, OnchainDashboardValues> {
  const scopeKey = onchainRailDescriptorScopeKey(scope)
  return {
    ...dashboardByScope,
    [scopeKey]: {
      ...(dashboardByScope[scopeKey] ?? EMPTY_ONCHAIN_DASHBOARD_VALUES),
      ...patch,
    },
  }
}

export function arkadeDashboardMapForScope(
  scope: ArkadeRailScope,
  values: Partial<ArkadeDashboardValues> = {},
): Record<string, ArkadeDashboardValues> {
  return {
    [arkadeRailScopeKey(scope)]: {
      ...EMPTY_ARKADE_DASHBOARD_VALUES,
      ...values,
    },
  }
}

export function writeArkadeDashboardFixture(
  dashboardByScope: Record<string, ArkadeDashboardValues>,
  scope: ArkadeRailScope,
  patch: Partial<ArkadeDashboardValues>,
): Record<string, ArkadeDashboardValues> {
  const scopeKey = arkadeRailScopeKey(scope)
  return {
    ...dashboardByScope,
    [scopeKey]: {
      ...(dashboardByScope[scopeKey] ?? EMPTY_ARKADE_DASHBOARD_VALUES),
      ...patch,
    },
  }
}
