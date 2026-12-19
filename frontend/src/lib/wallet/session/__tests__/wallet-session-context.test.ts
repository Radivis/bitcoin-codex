import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { useFeatureStore } from '@/stores/featureStore'
import type { LockLifecycleSnapshot } from '@/lib/wallet/lifecycle/lock-lifecycle-types'
import { desiredRailScopes } from '@/lib/wallet/session/desired-rail-scopes'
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
    vi.unstubAllEnvs()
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

  it('readWalletSessionContext maps no-lock with an active wallet to locked', () => {
    lockSnapshot.phase = 'no-lock'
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
      isE2eBarkRegtestEnabled: false,
    })
  })

  it('readWalletSessionContext copies the Playwright Bark regtest flag', () => {
    lockSnapshot.phase = 'unlocked'
    useWalletStore.setState({ walletStatus: 'unlocked' })
    vi.stubEnv('VITE_E2E_BARK_REGTEST', 'true')

    expect(readWalletSessionContext()).toEqual(
      expect.objectContaining({
        kind: 'unlocked',
        isE2eBarkRegtestEnabled: true,
      }),
    )
  })

  it('unfinished hydration with default-off feature flags keeps optional rails off', () => {
    lockSnapshot.phase = 'unlocked'
    useWalletStore.setState({ walletStatus: 'unlocked' })
    useFeatureStore.setState({
      isLightningEnabled: false,
      isArkadeEnabled: false,
      isBarkEnabled: false,
      isMainnetAccessEnabled: false,
    })
    vi.spyOn(useWalletStore.persist, 'hasHydrated').mockReturnValue(false)
    vi.spyOn(useFeatureStore.persist, 'hasHydrated').mockReturnValue(false)

    const sessionContext = readWalletSessionContext()
    expect(sessionContext).toEqual({
      kind: 'unlocked',
      walletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      features: {
        isLightningEnabled: false,
        isArkadeEnabled: false,
        isBarkEnabled: false,
        isMainnetAccessEnabled: false,
      },
      isE2eBarkRegtestEnabled: false,
    })
    expect(desiredRailScopes(sessionContext).map((desired) => desired.rail)).toEqual([
      'onchain',
    ])
  })
})
