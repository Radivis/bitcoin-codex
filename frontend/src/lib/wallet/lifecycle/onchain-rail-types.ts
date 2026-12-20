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
  if (left == null || right == null) {
    return false
  }
  return onchainRailDescriptorScopeKey(left) === onchainRailDescriptorScopeKey(right)
}
