import { create } from 'zustand'
import type { NetworkMode } from '@/stores/walletStore'
import type { ArkadeVtxoOutpoint } from '@/workers/arkade-api'
import { sortArkadeVtxoOutpoints } from '@/workers/arkade-api'
import { arkadeRailScopeKey, type ArkadeRailScope } from '@/lib/wallet/lifecycle/arkade-rail-types'
import type {
  PersistedUnilateralExitFailure,
  UnilateralExitFailureReasonCode,
} from '@/lib/wallet/lifecycle/unilateral-exit-lifecycle-types'
import { scheduleUnilateralExitFailureSdkWrite } from '@/lib/wallet/lifecycle/unilateral-exit-frontend-sdk-persistence'

interface UnilateralExitFailurePersistenceState {
  failuresByKey: Record<string, PersistedUnilateralExitFailure>
  getFailure: (
    walletId: number,
    networkMode: NetworkMode,
    arkadeAccountId: string,
  ) => PersistedUnilateralExitFailure | null
  hydrateFailure: (
    scope: ArkadeRailScope,
    failure: PersistedUnilateralExitFailure | null,
  ) => void
  persistFailure: (scope: ArkadeRailScope, failure: PersistedUnilateralExitFailure) => void
  clearFailure: (scope: ArkadeRailScope) => void
  clearScope: (scope: ArkadeRailScope) => void
}

export const useUnilateralExitFailurePersistenceStore =
  create<UnilateralExitFailurePersistenceState>()((set, get) => ({
    failuresByKey: {},

    getFailure: (walletId, networkMode, arkadeAccountId) => {
      const key = arkadeRailScopeKey({ walletId, networkMode, arkadeAccountId })
      return get().failuresByKey[key] ?? null
    },

    hydrateFailure: (scope, failure) => {
      const key = arkadeRailScopeKey(scope)
      set((state) => {
        const failuresByKey = { ...state.failuresByKey }
        if (failure == null) {
          delete failuresByKey[key]
        } else {
          failuresByKey[key] = failure
        }
        return { failuresByKey }
      })
    },

    persistFailure: (scope, failure) => {
      const key = arkadeRailScopeKey(scope)
      const sortedOutpoints = sortArkadeVtxoOutpoints(failure.selectedLeafOutpoints)
      set((state) => ({
        failuresByKey: {
          ...state.failuresByKey,
          [key]: {
            ...failure,
            selectedLeafOutpoints: sortedOutpoints,
          },
        },
      }))
      scheduleUnilateralExitFailureSdkWrite(scope)
    },

    clearFailure: (scope) => {
      const key = arkadeRailScopeKey(scope)
      set((state) => {
        if (state.failuresByKey[key] == null) {
          return state
        }
        const failuresByKey = { ...state.failuresByKey }
        delete failuresByKey[key]
        return { failuresByKey }
      })
      scheduleUnilateralExitFailureSdkWrite(scope)
    },

    clearScope: (scope) => {
      const key = arkadeRailScopeKey(scope)
      set((state) => {
        const failuresByKey = { ...state.failuresByKey }
        delete failuresByKey[key]
        return { failuresByKey }
      })
    },
  }))

export function getPersistedUnilateralExitFailure(
  scope: ArkadeRailScope,
): PersistedUnilateralExitFailure | null {
  return useUnilateralExitFailurePersistenceStore
    .getState()
    .getFailure(scope.walletId, scope.networkMode, scope.arkadeAccountId)
}

export function persistUnilateralExitFailureRecord(
  scope: ArkadeRailScope,
  failure: PersistedUnilateralExitFailure,
): void {
  useUnilateralExitFailurePersistenceStore.getState().persistFailure(scope, failure)
}

export function clearPersistedUnilateralExitFailure(scope: ArkadeRailScope): void {
  useUnilateralExitFailurePersistenceStore.getState().clearFailure(scope)
}

export function buildPersistedUnilateralExitFailure(params: {
  selectedLeafOutpoints: ArkadeVtxoOutpoint[]
  jobStartedAtUnix: number
  reasonCode: UnilateralExitFailureReasonCode
  detailMessage: string
  vtxoIds?: string[]
}): PersistedUnilateralExitFailure {
  return {
    selectedLeafOutpoints: params.selectedLeafOutpoints,
    jobStartedAtUnix: params.jobStartedAtUnix,
    detectedAtUnix: Math.floor(Date.now() / 1000),
    reasonCode: params.reasonCode,
    detailMessage: params.detailMessage,
    vtxoIds: params.vtxoIds ?? [],
  }
}
