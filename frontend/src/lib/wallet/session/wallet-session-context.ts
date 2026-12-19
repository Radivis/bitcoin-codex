import { getLockLifecycleSnapshot } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { useFeatureStore } from '@/stores/featureStore'
import {
  getCommittedAccountId,
  getCommittedAddressType,
  getCommittedNetworkMode,
  useWalletStore,
  type AddressType,
  type NetworkMode,
} from '@/stores/walletStore'

export type RailFeatureFlags = {
  isLightningEnabled: boolean
  isArkadeEnabled: boolean
  isBarkEnabled: boolean
  isMainnetAccessEnabled: boolean
}

export type WalletSessionContext =
  | { kind: 'no-wallet' }
  | { kind: 'locked'; walletId: number }
  | {
      kind: 'unlocked'
      walletId: number
      networkMode: NetworkMode
      addressType: AddressType
      accountId: number
      features: RailFeatureFlags
    }

function readRailFeatureFlags(): RailFeatureFlags {
  const featureState = useFeatureStore.getState()
  return {
    isLightningEnabled: featureState.isLightningEnabled,
    isArkadeEnabled: featureState.isArkadeEnabled,
    isBarkEnabled: featureState.isBarkEnabled,
    isMainnetAccessEnabled: featureState.isMainnetAccessEnabled,
  }
}

export function readWalletSessionContext(): WalletSessionContext {
  const { activeWalletId } = useWalletStore.getState()
  if (activeWalletId == null) {
    return { kind: 'no-wallet' }
  }

  const lockPhase = getLockLifecycleSnapshot().phase
  if (lockPhase === 'no-lock') {
    return { kind: 'no-wallet' }
  }
  if (lockPhase !== 'unlocked') {
    return { kind: 'locked', walletId: activeWalletId }
  }

  return {
    kind: 'unlocked',
    walletId: activeWalletId,
    networkMode: getCommittedNetworkMode(),
    addressType: getCommittedAddressType(),
    accountId: getCommittedAccountId(),
    features: readRailFeatureFlags(),
  }
}
