import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/lib/wallet/wallet-domain-types'

const exportChangeset = vi.hoisted(() => vi.fn())
const updateWalletChangeset = vi.hoisted(() => vi.fn())

vi.mock('@/lib/wallet/wallet-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/wallet-utils')>()
  return {
    ...actual,
    updateWalletChangeset: (...args: unknown[]) => updateWalletChangeset(...args),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  exportChangesetForPersistence: () => exportChangeset(),
  exportChangesetForPersistenceAfterSyncFailure: () => exportChangeset(),
}))

import { persistCapturedOnchainChangeset } from '@/lib/wallet/persist-captured-onchain-changeset'
import {
  noteOnchainWasmDescriptorScope,
  resetOnchainLoadLifecycleStateForTests,
  wrapUpAbortedOnchainSwitchLoad,
} from '@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator'

const operationScope = {
  walletId: 1,
  networkMode: 'signet' as const,
  addressType: AddressType.Taproot,
  accountId: 0,
}

describe('persistCapturedOnchainChangeset', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetOnchainLoadLifecycleStateForTests()
    exportChangeset.mockResolvedValue('{"chain":{}}')
    updateWalletChangeset.mockResolvedValue(undefined)
  })

  it('persist skips an unfinished WASM destination', async () => {
    wrapUpAbortedOnchainSwitchLoad(operationScope)

    await persistCapturedOnchainChangeset(operationScope)

    expect(updateWalletChangeset).not.toHaveBeenCalled()
  })

  it('persist writes a loaded WASM destination', async () => {
    noteOnchainWasmDescriptorScope(operationScope)

    await persistCapturedOnchainChangeset(operationScope)

    expect(updateWalletChangeset).toHaveBeenCalledWith({
      walletId: 1,
      changesetJson: '{"chain":{}}',
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })
})
