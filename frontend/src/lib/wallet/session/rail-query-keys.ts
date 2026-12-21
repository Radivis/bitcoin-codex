import type { RailId } from '@/lib/wallet/session/desired-rail-scopes'

export const RAIL_QUERY_INACTIVE = 'inactive' as const

export type RailQueryKeyPrefix<Rail extends RailId = RailId> = readonly [
  'wallet',
  Rail,
  string,
]

export type RailQueryKey<
  Rail extends RailId = RailId,
  Resource extends readonly unknown[] = readonly unknown[],
> = readonly ['wallet', Rail, string, ...Resource]

export function railQueryKeyPrefix<Rail extends RailId>(
  rail: Rail,
  scopeKey: string | null,
): RailQueryKeyPrefix<Rail> {
  return ['wallet', rail, scopeKey ?? RAIL_QUERY_INACTIVE]
}

export function railQueryKey<
  Rail extends RailId,
  const Resource extends readonly unknown[],
>(
  rail: Rail,
  scopeKey: string | null,
  ...resource: Resource
): RailQueryKey<Rail, Resource> {
  return ['wallet', rail, scopeKey ?? RAIL_QUERY_INACTIVE, ...resource]
}
