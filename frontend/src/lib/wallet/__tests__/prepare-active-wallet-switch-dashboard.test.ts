import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'
import { onchainRailDescriptorScopeKey } from '@/lib/wallet/lifecycle/onchain-rail-types'

vi.mock('@/db/wallet-secrets-write-tracker', () => ({
  awaitInFlightWalletSecretsWrites: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/lifecycle/lock-lifecycle-orchestrator', () => ({
  syncLockLifecycleFromWalletStore: vi.fn(),
}))

vi.mock('@/lib/wallet/session/rail-reconciler', () => ({
  awaitRailReconcilerIdle: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/wallet/session/drop-leftover-layer2-sessions', () => ({
  dropLeftoverLayer2Sessions: vi.fn(),
}))

vi.mock('@/lib/wallet/session/sync-active-dashboard-scopes', () => ({
  commitActiveDashboardScope: vi.fn(),
}))

import { prepareActiveWalletSwitch } from '@/lib/wallet/prepare-active-wallet-switch'

const PREVIOUS_ONCHAIN_SCOPE = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('prepareActiveWalletSwitch dashboard maps', () => {
  beforeEach(() => {
    useWalletStore.getState().resetWallet()
    useWalletStore.getState().setActiveWallet(1)
    useWalletStore.getState().setWalletStatus('unlocked')
    useWalletStore.getState().writeOnchainDashboard(PREVIOUS_ONCHAIN_SCOPE, {
      currentAddress: 'tb1qkeep',
    })
  })

  it('prepareActiveWalletSwitch keeps previous keyed dashboard values', async () => {
    await prepareActiveWalletSwitch(2)

    const previousKey = onchainRailDescriptorScopeKey(PREVIOUS_ONCHAIN_SCOPE)
    expect(useWalletStore.getState().activeWalletId).toBe(2)
    expect(useWalletStore.getState().walletStatus).toBe('unlocked')
    expect(useWalletStore.getState().onchainDashboardByScope[previousKey]?.currentAddress).toBe(
      'tb1qkeep',
    )
  })
})
