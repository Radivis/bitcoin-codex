import { create } from 'zustand'
import type { ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import type { BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'
import type { LightningRailScope } from '@/lib/wallet/lifecycle/lightning-rail-types'
import type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { NETWORK_LABELS, type NetworkMode } from '@/stores/walletStore'

export type NetworkSwitchDashboardLoading = {
  networkMode: NetworkMode
  includeLayer2Rails: boolean
  signal: AbortSignal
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

type DashboardState = {
  networkSwitchLoading: NetworkSwitchDashboardLoading | null
  activeDashboardScopes: ActiveDashboardScopes
  beginNetworkSwitchLoading: (
    signal: AbortSignal,
    networkMode: NetworkMode,
    includeLayer2Rails: boolean,
  ) => void
  endNetworkSwitchLoading: (signal: AbortSignal) => void
  clearAbortedNetworkSwitchLoading: () => void
  setActiveDashboardScopes: (scopes: ActiveDashboardScopes) => void
  clearActiveDashboardScopes: () => void
}

export const useDashboardStore = create<DashboardState>((set, get) => ({
  networkSwitchLoading: null,
  activeDashboardScopes: { ...NO_ACTIVE_DASHBOARD_SCOPES },
  beginNetworkSwitchLoading: (signal, networkMode, includeLayer2Rails) => {
    set({
      networkSwitchLoading: { signal, networkMode, includeLayer2Rails },
    })
  },
  endNetworkSwitchLoading: (signal) => {
    const current = get().networkSwitchLoading
    if (current?.signal !== signal || signal.aborted) return
    set({ networkSwitchLoading: null })
  },
  clearAbortedNetworkSwitchLoading: () => {
    if (get().networkSwitchLoading?.signal.aborted !== true) return
    set({ networkSwitchLoading: null })
  },
  setActiveDashboardScopes: (scopes) => {
    set({
      activeDashboardScopes: {
        onchain: scopes.onchain,
        lightning: scopes.lightning,
        arkade: scopes.arkade,
        bark: scopes.bark,
      },
    })
  },
  clearActiveDashboardScopes: () => {
    set({ activeDashboardScopes: { ...NO_ACTIVE_DASHBOARD_SCOPES } })
  },
}))

export function networkSwitchDashboardLoadingMessage(networkMode: NetworkMode): string {
  return `Loading data for ${NETWORK_LABELS[networkMode]} network`
}
