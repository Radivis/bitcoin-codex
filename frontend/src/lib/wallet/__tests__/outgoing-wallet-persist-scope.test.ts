import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType, useWalletStore } from '@/stores/walletStore'

const exportChangesetForNetworkSwitch = vi.hoisted(() =>
  vi.fn().mockResolvedValue('{"wasm":true}'),
)
const updateDescriptorWalletChangeset = vi.hoisted(() =>
  vi.fn().mockResolvedValue(undefined),
)

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  shouldSkipOutgoingDescriptorSaveOnSyncError: () => false,
  exportChangesetForNetworkSwitch: (...args: unknown[]) =>
    exportChangesetForNetworkSwitch(...args),
}))

vi.mock('@/lib/wallet/descriptor-wallet-manager', () => ({
  updateDescriptorWalletChangeset: (...args: unknown[]) =>
    updateDescriptorWalletChangeset(...args),
}))

vi.mock('@/lib/shared/opfs-writer-lock', () => ({
  withWalletWriterLock: async (work: () => Promise<unknown>) => work(),
}))

import { persistOutgoingOnchainChangesetForWalletChange } from '@/lib/wallet/outgoing-wallet-change'
import {
  noteOnchainWasmDescriptorScope,
  resetOnchainLoadLifecycleStateForTests,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'

const TAPROOT_SCOPE = {
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('persistOutgoingOnchainChangesetForWalletChange', () => {
  beforeEach(() => {
    resetOnchainLoadLifecycleStateForTests()
    vi.clearAllMocks()
    exportChangesetForNetworkSwitch.mockResolvedValue('{"wasm":true}')
    updateDescriptorWalletChangeset.mockResolvedValue(undefined)
    useWalletStore.getState().resetWallet()
    useWalletStore.setState({
      activeWalletId: 4,
      walletStatus: 'unlocked',
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      loadedDescriptorWallet: TAPROOT_SCOPE,
    })
  })

  it('persistOutgoing writes the outgoing wallet descriptor key', async () => {
    noteOnchainWasmDescriptorScope({ walletId: 4, ...TAPROOT_SCOPE })

    await persistOutgoingOnchainChangesetForWalletChange()

    expect(updateDescriptorWalletChangeset).toHaveBeenCalledWith({
      walletId: 4,
      network: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      changesetJson: '{"wasm":true}',
    })
  })

  it('persistOutgoing skips the write when WASM holds another wallet', async () => {
    noteOnchainWasmDescriptorScope({ walletId: 2, ...TAPROOT_SCOPE })

    await persistOutgoingOnchainChangesetForWalletChange()

    expect(updateDescriptorWalletChangeset).not.toHaveBeenCalled()
  })
})
