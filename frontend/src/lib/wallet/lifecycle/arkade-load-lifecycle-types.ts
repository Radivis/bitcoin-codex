import type { NetworkMode } from '@/stores/walletStore'
import type { LoadLifecyclePhase } from '@/lib/wallet/lifecycle/rail-lifecycle-types'

export type ArkadeLoadLifecycleSnapshot = {
  loadPhase: LoadLifecyclePhase
  networkMode: NetworkMode | null
  railScope: import('@/lib/wallet/lifecycle/arkade-rail-types').ArkadeRailScope | null
  errorMessage: string | null
}

export type ArkadeLoadParams = {
  walletId: number
  networkMode: NetworkMode
  /** When true, allows load to proceed from `load-error` (unlock retry path). */
  allowRetryFromError?: boolean
}
