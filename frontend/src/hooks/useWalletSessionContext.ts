import { useSyncExternalStore } from 'react'
import {
  createStableSnapshotGetter,
  shallowRecordEqual,
} from '@/hooks/lifecycle-snapshot-subscription'
import { subscribeLockLifecycle } from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import {
  readWalletSessionContext,
  type RailFeatureFlags,
  type WalletSessionContext,
} from '@/lib/wallet/session/wallet-session-context'
import { useFeatureStore } from '@/stores/featureStore'
import { useWalletStore } from '@/stores/walletStore'

function walletSessionContextsEqual(
  previous: WalletSessionContext,
  next: WalletSessionContext,
): boolean {
  if (previous.kind !== next.kind) {
    return false
  }
  if (previous.kind === 'no-wallet' || next.kind === 'no-wallet') {
    return previous.kind === next.kind
  }
  if (previous.kind === 'locked' && next.kind === 'locked') {
    return previous.walletId === next.walletId
  }
  if (previous.kind !== 'unlocked' || next.kind !== 'unlocked') {
    return false
  }
  return (
    previous.walletId === next.walletId &&
    previous.networkMode === next.networkMode &&
    previous.addressType === next.addressType &&
    previous.accountId === next.accountId &&
    previous.isE2eBarkRegtestEnabled === next.isE2eBarkRegtestEnabled &&
    shallowRecordEqual(
      previous.features as RailFeatureFlags & Record<string, unknown>,
      next.features as RailFeatureFlags & Record<string, unknown>,
    )
  )
}

const getStableWalletSessionContext = createStableSnapshotGetter(
  readWalletSessionContext,
  walletSessionContextsEqual,
)

function subscribeStoreIfAvailable(
  store: { subscribe?: (listener: () => void) => () => void },
  onStoreChange: () => void,
): () => void {
  if (typeof store.subscribe !== 'function') {
    return () => {}
  }
  return store.subscribe(onStoreChange)
}

function subscribeWalletSessionContext(onStoreChange: () => void): () => void {
  const unsubscribeWallet = subscribeStoreIfAvailable(useWalletStore, onStoreChange)
  const unsubscribeFeatures = subscribeStoreIfAvailable(useFeatureStore, onStoreChange)
  const unsubscribeLock = subscribeLockLifecycle(() => {
    onStoreChange()
  })
  return () => {
    unsubscribeWallet()
    unsubscribeFeatures()
    unsubscribeLock()
  }
}

export function useWalletSessionContext(): WalletSessionContext {
  return useSyncExternalStore(
    subscribeWalletSessionContext,
    getStableWalletSessionContext,
    getStableWalletSessionContext,
  )
}
