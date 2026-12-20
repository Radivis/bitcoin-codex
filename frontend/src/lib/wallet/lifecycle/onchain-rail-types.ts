import { railScopesEqual } from '@/lib/wallet/lifecycle/rail-scope-equality'
import type { AddressType, NetworkMode } from '@/stores/walletStore'

export type OnchainRailDescriptorScope = {
  walletId: number
  networkMode: NetworkMode
  addressType: AddressType
  accountId: number
}

export function onchainRailDescriptorScopeKey(scope: OnchainRailDescriptorScope): string {
  return `${scope.walletId}:${scope.networkMode}:${scope.addressType}:${scope.accountId}`
}

export function onchainRailDescriptorScopesEqual(
  left: OnchainRailDescriptorScope | null | undefined,
  right: OnchainRailDescriptorScope | null | undefined,
): boolean {
  return railScopesEqual(left, right, onchainRailDescriptorScopeKey)
}
