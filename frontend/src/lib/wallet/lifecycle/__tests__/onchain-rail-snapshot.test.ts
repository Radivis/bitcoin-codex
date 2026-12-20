import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/stores/walletStore'

const loadSnapshot = {
  loadPhase: 'loaded' as 'loaded' | 'loading' | 'not-configured' | 'load-error',
  networkMode: 'testnet' as 'testnet' | 'regtest' | 'lab' | null,
  railScope: {
    walletId: 1,
    networkMode: 'testnet' as 'testnet' | 'regtest' | 'lab',
    addressType: AddressType.Taproot,
    accountId: 0,
  } as {
    walletId: number
    networkMode: 'testnet' | 'regtest' | 'lab'
    addressType: AddressType
    accountId: number
  } | null,
}
const syncSnapshot: {
  syncPhase: 'not-syncing' | 'syncing' | 'sync-error' | 'not-configured'
  descriptorScope: {
    walletId: number
    networkMode: 'testnet' | 'regtest'
    addressType: AddressType
    accountId: number
  } | null
} = {
  syncPhase: 'not-syncing',
  descriptorScope: {
    walletId: 1,
    networkMode: 'testnet',
    addressType: AddressType.Taproot,
    accountId: 0,
  },
}
const saveSnapshot: {
  savePhase: 'not-saving' | 'saving' | 'save-error' | 'not-configured'
  errorMessage: string | null
  descriptorScope: typeof syncSnapshot.descriptorScope
} = {
  savePhase: 'not-saving',
  errorMessage: null,
  descriptorScope: syncSnapshot.descriptorScope,
}

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', () => ({
  getOnchainLoadLifecycleSnapshot: () => loadSnapshot,
}))

vi.mock('@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator', () => ({
  getOnchainSyncLifecycleSnapshot: () => syncSnapshot,
}))

vi.mock('@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator', () => ({
  getOnchainSaveLifecycleSnapshot: () => saveSnapshot,
}))

const walletStoreState = {
  activeWalletId: 1 as number | null,
  networkMode: 'testnet' as 'testnet' | 'regtest',
  addressType: AddressType.Taproot,
  accountId: 0,
  loadedDescriptorWallet: {
    networkMode: 'testnet' as 'testnet' | 'regtest',
    addressType: AddressType.Taproot,
    accountId: 0,
  },
}

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => walletStoreState,
    },
  }
})

import { useDashboardStore } from '@/stores/dashboardStore'
import {
  getLocalOnchainRailDescriptorScope,
  getOnchainRailSnapshot,
  localDescriptorScopeMatchesRemote,
} from '@/lib/wallet/lifecycle/onchain-rail-snapshot'

describe('onchain-rail-snapshot', () => {
  beforeEach(() => {
    loadSnapshot.loadPhase = 'loaded'
    loadSnapshot.networkMode = 'testnet'
    loadSnapshot.railScope = {
      walletId: 1,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: {
        walletId: 1,
        networkMode: 'testnet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
      lightning: null,
      arkade: null,
      bark: null,
    })
    syncSnapshot.syncPhase = 'not-syncing'
    syncSnapshot.descriptorScope = {
      walletId: 1,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    saveSnapshot.savePhase = 'not-saving'
    saveSnapshot.descriptorScope = {
      walletId: 1,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
    walletStoreState.activeWalletId = 1
    walletStoreState.networkMode = 'testnet'
    walletStoreState.loadedDescriptorWallet = {
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }
  })

  it('getOnchainRailSnapshot reflects all three phases', () => {
    expect(getOnchainRailSnapshot()).toEqual({
      loadPhase: 'loaded',
      syncPhase: 'not-syncing',
      savePhase: 'not-saving',
    })
  })

  it('lab network keeps sync not-configured', () => {
    loadSnapshot.networkMode = 'lab'
    expect(getOnchainRailSnapshot()).toEqual({
      loadPhase: 'loaded',
      syncPhase: 'not-configured',
      savePhase: 'not-saving',
    })
  })

  it('localDescriptorScopeMatchesRemote when triple matches', () => {
    const scope = getLocalOnchainRailDescriptorScope()
    expect(scope).not.toBeNull()
    expect(localDescriptorScopeMatchesRemote(scope!)).toBe(true)
  })

  it('localDescriptorScopeMatchesRemote false when walletId differs', () => {
    const scope = getLocalOnchainRailDescriptorScope()
    expect(localDescriptorScopeMatchesRemote({ ...scope!, walletId: 99 })).toBe(false)
  })

  it('localDescriptorScopeMatchesRemote false when addressType differs', () => {
    const scope = getLocalOnchainRailDescriptorScope()
    expect(
      localDescriptorScopeMatchesRemote({ ...scope!, addressType: AddressType.SegWit }),
    ).toBe(false)
  })

  it('localDescriptorScopeMatchesRemote false when accountId differs', () => {
    const scope = getLocalOnchainRailDescriptorScope()
    expect(localDescriptorScopeMatchesRemote({ ...scope!, accountId: 1 })).toBe(false)
  })

  it('localDescriptorScopeMatchesRemote false when networkMode differs', () => {
    const scope = getLocalOnchainRailDescriptorScope()
    expect(
      localDescriptorScopeMatchesRemote({ ...scope!, networkMode: 'regtest' }),
    ).toBe(false)
  })

  it('hides a sync-error that still describes the descriptor we left', () => {
    syncSnapshot.syncPhase = 'sync-error'
    walletStoreState.networkMode = 'regtest'
    walletStoreState.loadedDescriptorWallet = {
      networkMode: 'regtest',
      addressType: AddressType.Taproot,
      accountId: 0,
    }

    expect(getOnchainRailSnapshot().syncPhase).toBe('not-syncing')
  })

  it('getOnchainRailSnapshot hides save phase from another descriptor', () => {
    saveSnapshot.savePhase = 'save-error'
    saveSnapshot.descriptorScope = {
      walletId: 2,
      networkMode: 'testnet',
      addressType: AddressType.Taproot,
      accountId: 0,
    }

    expect(getOnchainRailSnapshot()).toEqual({
      loadPhase: 'loaded',
      syncPhase: 'not-syncing',
      savePhase: 'not-configured',
    })
  })

  it('getOnchainRailSnapshot is not-configured when snapshot scope differs from active scope', () => {
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: {
        walletId: 2,
        networkMode: 'testnet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
      lightning: null,
      arkade: null,
      bark: null,
    })

    expect(getOnchainRailSnapshot()).toEqual({
      loadPhase: 'not-configured',
      syncPhase: 'not-configured',
      savePhase: 'not-configured',
    })
  })
})
