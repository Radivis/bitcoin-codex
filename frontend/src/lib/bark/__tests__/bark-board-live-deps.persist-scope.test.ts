import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AddressType } from '@/lib/wallet/wallet-domain-types'
import { onchainRailDescriptorScopesEqual } from '@/lib/wallet/lifecycle/onchain-rail-types'

const exportChangeset = vi.hoisted(() => vi.fn())
const updateWalletChangeset = vi.hoisted(() => vi.fn())
const signFundingPsbt = vi.hoisted(() => vi.fn())
const applyUnconfirmedFundingTx = vi.hoisted(() => vi.fn())
const wasmDescriptorScope = vi.hoisted(() => ({
  current: {
    walletId: 1,
    networkMode: 'signet' as const,
    addressType: 'taproot' as const,
    accountId: 0,
  } as {
    walletId: number
    networkMode: 'signet'
    addressType: 'taproot'
    accountId: number
  } | null,
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      exportChangeset,
      prepareOnchainSendTransaction: vi.fn(),
      signFundingPsbt,
      applyUnconfirmedFundingTx,
    }),
  },
}))

vi.mock('@/lib/wallet/wallet-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/wallet/wallet-utils')>()
  return {
    ...actual,
    updateWalletChangeset: (...args: unknown[]) => updateWalletChangeset(...args),
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-descriptor-mutation-guard', () => ({
  exportChangesetForPersistence: () => exportChangeset(),
}))

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator')
  >()
  return {
    ...actual,
    getOnchainWasmDescriptorScope: () => wasmDescriptorScope.current,
    onchainWasmStillHoldsOperationScope: (
      operationScope: Parameters<typeof actual.onchainWasmStillHoldsOperationScope>[0],
    ) => onchainRailDescriptorScopesEqual(wasmDescriptorScope.current, operationScope),
    requireOnchainWasmHoldsOperationScope: (
      operationScope: Parameters<typeof actual.requireOnchainWasmHoldsOperationScope>[0],
    ) => {
      if (
        operationScope == null ||
        !onchainRailDescriptorScopesEqual(wasmDescriptorScope.current, operationScope)
      ) {
        throw new Error('On-chain WASM wallet changed')
      }
    },
  }
})

vi.mock('@/workers/bark-factory', () => ({
  getBarkWorker: () => ({
    estimateBoardOffchainFee: vi.fn(),
    prepareBoardFunding: vi.fn(),
    boardPsbt: vi.fn(),
  }),
}))

import { useWalletStore } from '@/stores/walletStore'
import { barkBoardPerformDeps } from '@/lib/bark/bark-board-live-deps'

describe('barkBoardPerformDeps persist scope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    wasmDescriptorScope.current = {
      walletId: 1,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }
    useWalletStore.setState({
      activeWalletId: 1,
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
      loadedDescriptorWallet: {
        networkMode: 'signet',
        addressType: AddressType.Taproot,
        accountId: 0,
      },
    })
    exportChangeset.mockResolvedValue('{"chain":{}}')
    updateWalletChangeset.mockResolvedValue(undefined)
    signFundingPsbt.mockResolvedValue({ signedPsbtBase64: 'signed', rawTxHex: 'dead' })
    applyUnconfirmedFundingTx.mockResolvedValue(undefined)
  })

  it('Bark board skips signFundingPsbt when WASM descriptor scope differs', async () => {
    const deps = barkBoardPerformDeps()
    wasmDescriptorScope.current = {
      walletId: 2,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }

    await expect(deps.signFundingPsbt('reviewed-psbt')).rejects.toThrow()
    expect(signFundingPsbt).not.toHaveBeenCalled()
  })

  it('Bark board skips applyUnconfirmedFundingTx when WASM descriptor scope differs', async () => {
    const deps = barkBoardPerformDeps()
    wasmDescriptorScope.current = {
      walletId: 2,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }

    await expect(deps.applyUnconfirmedFundingTx('dead')).rejects.toThrow()
    expect(applyUnconfirmedFundingTx).not.toHaveBeenCalled()
  })

  it('Bark board persist uses the captured descriptor coordinates', async () => {
    await barkBoardPerformDeps().persistOnchainChangeset()

    expect(updateWalletChangeset).toHaveBeenCalledWith({
      walletId: 1,
      changesetJson: '{"chain":{}}',
      networkMode: 'signet',
      addressType: AddressType.Taproot,
      accountId: 0,
    })
  })

  it('Bark board skips persist when WASM descriptor scope differs', async () => {
    const deps = barkBoardPerformDeps()
    let resolveExport: ((changesetJson: string) => void) | undefined
    exportChangeset.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveExport = resolve
        }),
    )

    const persistPromise = deps.persistOnchainChangeset()
    await vi.waitFor(() => expect(exportChangeset).toHaveBeenCalled())
    wasmDescriptorScope.current = {
      walletId: 2,
      networkMode: 'signet',
      addressType: 'taproot',
      accountId: 0,
    }
    resolveExport?.('{"chain":{"other":true}}')
    await persistPromise

    expect(updateWalletChangeset).not.toHaveBeenCalled()
  })
})
