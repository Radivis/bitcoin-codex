import {
  arkadeAddressQueryKey,
  arkadeBalanceQueryKey,
  arkadeHistoryQueryKey,
  arkadeReceiveGapQueryKey,
} from '@/lib/arkade/arkade-query-keys'
import { isArkadeSupportedNetworkMode } from '@/lib/arkade/arkade-endpoints'
import { appQueryClient } from '@/lib/shared/app-query-client'
import { getArkadeWorker } from '@/workers/arkade-factory'
import type {
  ArkadeBalanceInfo,
  ArkadePaymentRow,
} from '@/workers/arkade-api'
import { useWalletStore } from '@/stores/walletStore'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import { readActiveArkadeDashboardValues } from '@/lib/wallet/session/active-dashboard-values'

function syncArkadeDashboardQueryCaches(params: {
  walletId: number
  networkMode: ArkadeRailScope['networkMode']
  arkadeAccountId: string
  balance: ArkadeBalanceInfo
  payments: ArkadePaymentRow[]
  receiveAddress: string
}): void {
  if (!isArkadeSupportedNetworkMode(params.networkMode)) {
    return
  }
  appQueryClient.setQueryData(
    arkadeBalanceQueryKey({ walletId: params.walletId, networkMode: params.networkMode, arkadeAccountId: params.arkadeAccountId }),
    params.balance,
  )
  appQueryClient.setQueryData(
    arkadeHistoryQueryKey({ walletId: params.walletId, networkMode: params.networkMode, arkadeAccountId: params.arkadeAccountId }),
    params.payments,
  )
  if (params.receiveAddress.length > 0) {
    appQueryClient.setQueryData(
      arkadeAddressQueryKey({ walletId: params.walletId, networkMode: params.networkMode, arkadeAccountId: params.arkadeAccountId }),
      params.receiveAddress,
    )
  }
  void appQueryClient.invalidateQueries({
    queryKey: arkadeReceiveGapQueryKey({
      walletId: params.walletId,
      networkMode: params.networkMode,
      arkadeAccountId: params.arkadeAccountId,
    }),
  })
}

function writeArkadeDashboardState(
  operationScope: ArkadeRailScope,
  dashboard: {
    balance: ArkadeBalanceInfo
    payments: ArkadePaymentRow[]
    receiveAddress: string
  },
): void {
  useWalletStore.getState().writeArkadeDashboard(operationScope, {
    balance: dashboard.balance,
    payments: dashboard.payments,
    receiveAddress: dashboard.receiveAddress,
  })
  syncArkadeDashboardQueryCaches({
    walletId: operationScope.walletId,
    networkMode: operationScope.networkMode,
    arkadeAccountId: operationScope.arkadeAccountId,
    balance: dashboard.balance,
    payments: dashboard.payments,
    receiveAddress: dashboard.receiveAddress,
  })
}

export async function publishArkadeDashboardFromOpenSession(
  operationScope: ArkadeRailScope,
): Promise<void> {
  const dashboard = await getArkadeWorker().getPersistedDashboard()
  writeArkadeDashboardState(operationScope, {
    balance: dashboard.balance,
    payments: dashboard.payments,
    receiveAddress: dashboard.receiveAddress,
  })
}

export async function refreshArkadeStoreFromLoadedWasm(
  operationScope: ArkadeRailScope,
): Promise<void> {
  const worker = getArkadeWorker()
  const [dashboard, receiveAddress] = await Promise.all([
    worker.getLiveDashboard(),
    worker.getAddress(),
  ])
  writeArkadeDashboardState(operationScope, {
    balance: dashboard.balance,
    payments: dashboard.payments,
    receiveAddress,
  })
}

export function clearArkadeDashboardStore(): void {
  useWalletStore.getState().clearArkadeDashboardState()
}

export function readArkadeDashboardStateFromStore(): {
  balance: ArkadeBalanceInfo | null
  payments: ArkadePaymentRow[]
  receiveAddress: string | null
} {
  const dashboard = readActiveArkadeDashboardValues()
  return {
    balance: dashboard.balance,
    payments: dashboard.payments,
    receiveAddress: dashboard.receiveAddress,
  }
}
