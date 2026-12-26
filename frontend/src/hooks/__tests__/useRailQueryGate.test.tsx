import { beforeEach, describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useDashboardStore } from '@/stores/dashboardStore'
import { useFeatureStore } from '@/stores/featureStore'
import { useRailQueryGate } from '@/hooks/useRailQueryGate'
import {
  markOnchainRailLoadedAfterExternalHydration,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'
import {
  resetLockLifecycleStateForTests,
  syncLockLifecycleFromWalletStore,
} from '@/lib/wallet/lifecycle/lock-lifecycle-orchestrator'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'
import { resetOnchainSyncLifecycleStateForTests } from '@/lib/wallet/lifecycle/onchain-sync-lifecycle-orchestrator'
import { resetOnchainSaveLifecycleStateForTests } from '@/lib/wallet/lifecycle/onchain-save-lifecycle-orchestrator'

const signetTaprootScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

const testnetTaprootScope = {
  walletId: 1,
  networkMode: 'testnet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

function unlockWallet(networkMode: 'signet' | 'testnet' = 'signet') {
  useWalletStore.setState({
    activeWalletId: 1,
    walletStatus: 'unlocked',
    networkMode,
    addressType: AddressType.Taproot,
    accountId: 0,
    loadedDescriptorWallet: {
      networkMode,
      addressType: AddressType.Taproot,
      accountId: 0,
    },
  })
  syncLockLifecycleFromWalletStore()
}

describe('useRailQueryGate', () => {
  beforeEach(() => {
    resetLockLifecycleStateForTests()
    resetOnchainLoadLifecycleStateForTests()
    resetOnchainSyncLifecycleStateForTests()
    resetOnchainSaveLifecycleStateForTests()
    useWalletStore.getState().resetWallet()
    useDashboardStore.getState().clearActiveDashboardScopes()
    useFeatureStore.setState({
      isLightningEnabled: true,
      isArkadeEnabled: true,
      isBarkEnabled: true,
      isMainnetAccessEnabled: false,
    })
  })

  it('useRailQueryGate is disabled while the rail is loading', () => {
    unlockWallet()
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: signetTaprootScope,
      lightning: null,
      arkade: null,
      bark: null,
    })

    const { result } = renderHook(() => useRailQueryGate('onchain'))

    expect(result.current.desired).toEqual({
      rail: 'onchain',
      scope: signetTaprootScope,
    })
    expect(result.current.enabled).toBe(false)
    expect(result.current.queryKeyPrefix).toEqual([
      'wallet',
      'onchain',
      onchainRailDescriptorScopeKey(signetTaprootScope),
    ])
  })

  it('useRailQueryGate is enabled when loaded for the active scope', () => {
    unlockWallet()
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: signetTaprootScope,
      lightning: null,
      arkade: null,
      bark: null,
    })
    markOnchainRailLoadedAfterExternalHydration(signetTaprootScope)

    const { result } = renderHook(() => useRailQueryGate('onchain'))

    expect(result.current.enabled).toBe(true)
    expect(result.current.queryKeyPrefix).toEqual([
      'wallet',
      'onchain',
      onchainRailDescriptorScopeKey(signetTaprootScope),
    ])
  })

  it('useRailQueryGate returns a new key after a network switch', () => {
    unlockWallet('signet')
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: signetTaprootScope,
      lightning: null,
      arkade: null,
      bark: null,
    })
    markOnchainRailLoadedAfterExternalHydration(signetTaprootScope)

    const { result } = renderHook(() => useRailQueryGate('onchain'))
    const firstKey = result.current.queryKeyPrefix

    act(() => {
      unlockWallet('testnet')
      useDashboardStore.getState().setActiveDashboardScopes({
        onchain: testnetTaprootScope,
        lightning: null,
        arkade: null,
        bark: null,
      })
      markOnchainRailLoadedAfterExternalHydration(testnetTaprootScope)
    })

    expect(result.current.queryKeyPrefix).toEqual([
      'wallet',
      'onchain',
      onchainRailDescriptorScopeKey(testnetTaprootScope),
    ])
    expect(result.current.queryKeyPrefix).not.toEqual(firstKey)
  })

  it('useRailQueryGate desired is null when the rail is not desired', () => {
    unlockWallet()
    useFeatureStore.setState({ isLightningEnabled: false })
    useDashboardStore.getState().setActiveDashboardScopes({
      onchain: signetTaprootScope,
      lightning: null,
      arkade: null,
      bark: null,
    })

    const { result } = renderHook(() => useRailQueryGate('lightning'))

    expect(result.current.desired).toBeNull()
    expect(result.current.enabled).toBe(false)
    expect(result.current.queryKeyPrefix).toBeNull()
  })
})
