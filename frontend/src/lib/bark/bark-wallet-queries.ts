import { getBarkLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/bark-load-lifecycle-orchestrator'
import {
  barkRailScopeKey,
  barkRailScopesEqual,
  type BarkRailScope,
} from '@/lib/wallet/lifecycle/bark-rail-types'
import { getActiveBarkDashboardScope } from '@/lib/wallet/session/active-dashboard-scopes'
import { railQueryKey, type RailQueryKey } from '@/lib/wallet/session/rail-query-keys'

const BARK_QUERY_SCOPE_KEY_INDEX = 2
export const BARK_SESSION_SCOPE_MISMATCH_ERROR = 'Bark session scope mismatch'
export const BARK_SESSION_NOT_READY_ERROR = 'Bark session is not ready'

export function barkScopeQueryKey<const Resource extends readonly unknown[]>(
  scope: BarkRailScope | null,
  ...resource: Resource
): RailQueryKey<'bark', Resource> {
  return railQueryKey(
    'bark',
    scope == null ? null : barkRailScopeKey(scope),
    ...resource,
  )
}

/**
 * Keeps the previous query result while a sync stamp changes.
 * A different Bark scope gets no placeholder.
 */
export function keepBarkQueryDataForSameWallet<TData>(
  previousData: TData | undefined,
  previousQueryKey: readonly unknown[] | undefined,
  scope: BarkRailScope | null,
): TData | undefined {
  if (previousData == null || previousQueryKey == null || scope == null) {
    return undefined
  }
  if (previousQueryKey[BARK_QUERY_SCOPE_KEY_INDEX] !== barkRailScopeKey(scope)) {
    return undefined
  }
  return previousData
}

function barkLoadSnapshotHoldsOperationScope(operationScope: BarkRailScope): boolean {
  const loadSnapshot = getBarkLoadLifecycleSnapshot()
  return (
    loadSnapshot.loadPhase === 'loaded' &&
    barkRailScopesEqual(loadSnapshot.railScope, operationScope)
  )
}

/**
 * Runs a Bark worker read against the scope that started the query.
 * Throws if the singleton worker has moved to another wallet before or after the call.
 */
export async function withCapturedBarkWorker<T>(
  operationScope: BarkRailScope,
  run: () => Promise<T>,
): Promise<T> {
  if (!barkLoadSnapshotHoldsOperationScope(operationScope)) {
    throw new Error(BARK_SESSION_SCOPE_MISMATCH_ERROR)
  }
  const result = await run()
  if (!barkLoadSnapshotHoldsOperationScope(operationScope)) {
    throw new Error(BARK_SESSION_SCOPE_MISMATCH_ERROR)
  }
  return result
}

export function barkQueryFnForScope<T>(
  barkScope: BarkRailScope | null,
  run: () => Promise<T>,
): Promise<T> {
  if (barkScope == null) {
    throw new Error(BARK_SESSION_NOT_READY_ERROR)
  }
  return withCapturedBarkWorker(barkScope, run)
}

/** Dashboard Bark scope at the start of a board, offboard, or emergency-exit operation. */
export function capturedBarkOperationScope(): BarkRailScope | null {
  return getActiveBarkDashboardScope()
}

export async function withBarkOperationScope<T>(
  operationScope: BarkRailScope | null,
  run: () => Promise<T>,
): Promise<T> {
  if (operationScope == null) {
    throw new Error(BARK_SESSION_NOT_READY_ERROR)
  }
  return withCapturedBarkWorker(operationScope, run)
}
