import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useFeatureStore } from '@/stores/featureStore'
import type { LockLifecycleSnapshot } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import { readWalletSessionContext } from '@/lib/wallet/session/wallet-session-context'

const lockSnapshot: LockLifecycleSnapshot = {
  phase: 'locked',
  operation: 'none',
}

vi.mock('@/db/storage-adapter', () => ({
  sqliteStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}))

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', () => ({
  getLockLifecycleSnapshot: () => lockSnapshot,
}))

describe('readWalletSessionContext', () => {
  beforeEach(() => {
    lockSnapshot.phase = 'locked'
    lockSnapshot.operation = 'none'
    useWalletStore.setState({
      activeWalletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      walletStatus: 'locked',
      loadedDescriptorWallet: null,
    })
    useFeatureStore.setState({
      isLightningEnabled: true,
      isArkadeEnabled: true,
      isBarkEnabled: true,
      isMainnetAccessEnabled: false,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('readWalletSessionContext returns no-wallet when there is no active wallet', () => {
    useWalletStore.setState({ activeWalletId: null, walletStatus: 'none' })
    lockSnapshot.phase = 'no-lock'
    expect(readWalletSessionContext()).toEqual({ kind: 'no-wallet' })
  })

  it('readWalletSessionContext returns locked when the lock phase is locked', () => {
    expect(readWalletSessionContext()).toEqual({ kind: 'locked', walletId: 1 })
  })

  it('readWalletSessionContext maps unlocking and locking to locked', () => {
    lockSnapshot.phase = 'unlocking'
    expect(readWalletSessionContext()).toEqual({ kind: 'locked', walletId: 1 })

    lockSnapshot.phase = 'locking'
    expect(readWalletSessionContext()).toEqual({ kind: 'locked', walletId: 1 })
  })

  it('readWalletSessionContext uses lock phase rather than walletStatus', () => {
    useWalletStore.setState({ walletStatus: 'unlocked' })
    lockSnapshot.phase = 'locked'
    expect(readWalletSessionContext()).toEqual({ kind: 'locked', walletId: 1 })
  })

  it('readWalletSessionContext returns unlocked with committed descriptor and feature flags', () => {
    lockSnapshot.phase = 'unlocked'
    useWalletStore.setState({
      walletStatus: 'unlocked',
      networkMode: 'testnet',
      addressType: AddressType.SegWit,
      accountId: 3,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 1,
      },
    })

    expect(readWalletSessionContext()).toEqual({
      kind: 'unlocked',
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 1,
      features: {
        isLightningEnabled: true,
        isArkadeEnabled: true,
        isBarkEnabled: true,
        isMainnetAccessEnabled: false,
      },
    })
  })

  it('unfinished store hydration does not change an unlocked session context', () => {
    lockSnapshot.phase = 'unlocked'
    useWalletStore.setState({ walletStatus: 'unlocked' })
    vi.spyOn(useWalletStore.persist, 'hasHydrated').mockReturnValue(false)
    vi.spyOn(useFeatureStore.persist, 'hasHydrated').mockReturnValue(false)

    expect(readWalletSessionContext()).toEqual({
      kind: 'unlocked',
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      features: {
        isLightningEnabled: true,
        isArkadeEnabled: true,
        isBarkEnabled: true,
        isMainnetAccessEnabled: false,
      },
    })
  })
})
