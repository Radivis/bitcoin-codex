import { useDashboardStore } from '@/stores/dashboardStore'
import { useWalletStore } from '@/stores/walletStore'
import type { ArkadeDashboardValues, OnchainDashboardValues } from '@/stores/walletStore'
import {
  arkadeDashboardValuesFromMap,
  onchainDashboardValuesFromMap,
} from '@/lib/wallet/session/active-dashboard-values'

export function useActiveOnchainDashboardValues(): OnchainDashboardValues {
  const onchainScope = useDashboardStore((state) => state.activeDashboardScopes.onchain)
  return useWalletStore((walletState) =>
    onchainDashboardValuesFromMap(walletState.onchainDashboardByScope, onchainScope),
  )
}

export function useActiveArkadeDashboardValues(): ArkadeDashboardValues {
  const arkadeScope = useDashboardStore((state) => state.activeDashboardScopes.arkade)
  return useWalletStore((walletState) =>
    arkadeDashboardValuesFromMap(walletState.arkadeDashboardByScope, arkadeScope),
  )
}
