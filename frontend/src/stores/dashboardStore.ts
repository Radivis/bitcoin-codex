import { create } from 'zustand'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import type { BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'
import type { LightningRailScope } from '@/lib/wallet/lifecycle/lightning-rail-types'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { NETWORK_LABELS, type NetworkMode } from '@/stores/walletStore'

export type DashboardSwitchLoading = {
  networkMode: NetworkMode
  includeLayer2Rails: boolean
  signal: AbortSignal
  walletName?: string
}

export type ActiveDashboardScopes = {
  onchain: OnchainRailDescriptorScope | null
  lightning: LightningRailScope | null
  arkade: ArkadeRailScope | null
  bark: BarkRailScope | null
}

const NO_ACTIVE_DASHBOARD_SCOPES: ActiveDashboardScopes = {
  onchain: null,
  lightning: null,
  arkade: null,
  bark: null,
}

function copyDashboardScope<TScope>(scope: TScope | null): TScope | null {
  return scope == null ? null : { ...scope }
}

function copyActiveDashboardScopes(scopes: ActiveDashboardScopes): ActiveDashboardScopes {
  return {
    onchain: copyDashboardScope(scopes.onchain),
    lightning: copyDashboardScope(scopes.lightning),
    arkade: copyDashboardScope(scopes.arkade),
    bark: copyDashboardScope(scopes.bark),
  }
}

type DashboardState = {
  dashboardSwitchLoading: DashboardSwitchLoading | null
  activeDashboardScopes: ActiveDashboardScopes
  beginNetworkSwitchLoading: (
    signal: AbortSignal,
    networkMode: NetworkMode,
    includeLayer2Rails: boolean,
  ) => void
  beginWalletSwitchLoading: (
    signal: AbortSignal,
    walletName: string,
    networkMode: NetworkMode,
  ) => void
  endDashboardSwitchLoading: (signal: AbortSignal) => void
  clearAbortedDashboardSwitchLoading: () => void
  setActiveDashboardScopes: (scopes: ActiveDashboardScopes) => void
  clearActiveDashboardScopes: () => void
}

export const useDashboardStore = create<DashboardState>((set, get) => ({
  dashboardSwitchLoading: null,
  activeDashboardScopes: { ...NO_ACTIVE_DASHBOARD_SCOPES },
  beginNetworkSwitchLoading: (signal, networkMode, includeLayer2Rails) => {
    set({
      dashboardSwitchLoading: { signal, networkMode, includeLayer2Rails },
    })
  },
  beginWalletSwitchLoading: (signal, walletName, networkMode) => {
    set({
      dashboardSwitchLoading: {
        signal,
        networkMode,
        includeLayer2Rails: true,
        walletName,
      },
    })
  },
  endDashboardSwitchLoading: (signal) => {
    const current = get().dashboardSwitchLoading
    if (current?.signal !== signal || signal.aborted) return
    set({ dashboardSwitchLoading: null })
  },
  clearAbortedDashboardSwitchLoading: () => {
    if (get().dashboardSwitchLoading?.signal.aborted !== true) return
    set({ dashboardSwitchLoading: null })
  },
  setActiveDashboardScopes: (scopes) => {
    set({ activeDashboardScopes: copyActiveDashboardScopes(scopes) })
  },
  clearActiveDashboardScopes: () => {
    set({ activeDashboardScopes: { ...NO_ACTIVE_DASHBOARD_SCOPES } })
  },
}))

export function networkSwitchDashboardLoadingMessage(networkMode: NetworkMode): string {
  return `Loading data for ${NETWORK_LABELS[networkMode]} network`
}

export function walletSwitchDashboardLoadingMessage(walletName: string): string {
  return `Loading data for ${walletName}`
}

export function dashboardSwitchLoadingMessage(
  loading: DashboardSwitchLoading,
): string {
  if (loading.walletName != null) {
    return walletSwitchDashboardLoadingMessage(loading.walletName)
  }
  return networkSwitchDashboardLoadingMessage(loading.networkMode)
}
