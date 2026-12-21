import { barkRailScopeKey, type BarkRailScope } from '@/lib/wallet/lifecycle/bark-rail-types'
import { railQueryKey, type RailQueryKey } from '@/lib/wallet/session/rail-query-keys'

const BARK_QUERY_SCOPE_KEY_INDEX = 2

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
