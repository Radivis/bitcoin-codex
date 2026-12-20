import { useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { getOnchainLoadLifecycleSnapshot } from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import { getOnchainSyncLifecycleSnapshot } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import { getOnchainSaveLifecycleSnapshot } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'
import {
  onchainRailDescriptorScopesEqual,
  type OnchainRailDescriptorScope,
} from '@/lib/wallet/lifecycle/onchain-rail-types'
import { railPhaseForActiveScope } from '@/lib/wallet/lifecycle/rail-scope-equality'
import type { OnchainRailSnapshot } from '@/lib/wallet/lifecycle/rail-lifecycle-types'

export type { OnchainRailDescriptorScope } from '@/lib/wallet/lifecycle/onchain-rail-types'

const NOT_CONFIGURED_ONCHAIN_RAIL: OnchainRailSnapshot = {
  loadPhase: 'not-configured',
  syncPhase: 'not-configured',
  savePhase: 'not-configured',
}

export function getOnchainRailSnapshot(): OnchainRailSnapshot {
  const loadSnapshot = getOnchainLoadLifecycleSnapshot()
  const { loadPhase, networkMode } = loadSnapshot

  if (loadPhase === 'not-configured') {
    return NOT_CONFIGURED_ONCHAIN_RAIL
  }
  if (
    !onchainRailDescriptorScopesEqual(
      loadSnapshot.railScope,
      useDashboardStore.getState().activeDashboardScopes.onchain,
    )
  ) {
    return NOT_CONFIGURED_ONCHAIN_RAIL
  }
  if (loadPhase === 'load-error') {
    return {
      loadPhase: 'load-error',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    }
  }

  const syncSnapshot = getOnchainSyncLifecycleSnapshot()
  const saveSnapshot = getOnchainSaveLifecycleSnapshot()

  if (networkMode === 'lab') {
    return {
      loadPhase,
      syncPhase: 'not-configured',
      savePhase: labSavePhaseForLoadedDescriptor(saveSnapshot),
    }
  }

  return {
    loadPhase,
    syncPhase: syncPhaseForLoadedDescriptor(syncSnapshot),
    savePhase: savePhaseForLoadedDescriptor(saveSnapshot),
  }
}

function savePhaseForLoadedDescriptor(
  saveSnapshot: ReturnType<typeof getOnchainSaveLifecycleSnapshot>,
): OnchainRailSnapshot['savePhase'] {
  return railPhaseForActiveScope(
    saveSnapshot.descriptorScope,
    useDashboardStore.getState().activeDashboardScopes.onchain,
    saveSnapshot.savePhase,
    onchainRailDescriptorScopesEqual,
  )
}

function labSavePhaseForLoadedDescriptor(
  saveSnapshot: ReturnType<typeof getOnchainSaveLifecycleSnapshot>,
): OnchainRailSnapshot['savePhase'] {
  if (saveSnapshot.savePhase === 'not-configured') {
    return 'not-saving'
  }
  return savePhaseForLoadedDescriptor(saveSnapshot)
}

/**
 * A scan that still describes another descriptor (the public network we just
 * left) is not this rail's sync. Showing it keeps the error banner up after
 * the switch even though the new descriptor has not failed.
 */
function syncPhaseForLoadedDescriptor(
  syncSnapshot: ReturnType<typeof getOnchainSyncLifecycleSnapshot>,
): OnchainRailSnapshot['syncPhase'] {
  if (syncSnapshot.syncPhase === 'not-configured') {
    return 'not-configured'
  }
  const remoteScope = syncSnapshot.descriptorScope
  const localScope = getLocalOnchainRailDescriptorScope()
  if (remoteScope == null || localScope == null) {
    return syncSnapshot.syncPhase
  }
  if (!localDescriptorScopeMatchesRemote(remoteScope)) {
    return 'not-syncing'
  }
  return syncSnapshot.syncPhase
}

export function getLocalOnchainRailDescriptorScope(): OnchainRailDescriptorScope | null {
  const loadSnapshot = getOnchainLoadLifecycleSnapshot()
  if (loadSnapshot.loadPhase !== 'loaded' || loadSnapshot.networkMode == null) {
    return null
  }

  const walletState = useWalletStore.getState()
  if (walletState.activeWalletId == null) {
    return null
  }

  const loadedDescriptorWallet = walletState.loadedDescriptorWallet
  const networkMode = loadedDescriptorWallet?.networkMode ?? walletState.networkMode
  const addressType = loadedDescriptorWallet?.addressType ?? walletState.addressType
  const accountId = loadedDescriptorWallet?.accountId ?? walletState.accountId

  return {
    walletId: walletState.activeWalletId,
    networkMode,
    addressType,
    accountId,
  }
}

export function localDescriptorScopeMatchesRemote(
  remoteScope: OnchainRailDescriptorScope,
): boolean {
  return onchainRailDescriptorScopesEqual(
    getLocalOnchainRailDescriptorScope(),
    remoteScope,
  )
}
