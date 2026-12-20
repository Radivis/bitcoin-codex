import { beforeEach, describe, expect, it, vi } from 'vitest'

const getBalance = vi.fn()
const getTransactionList = vi.fn()
const writeOnchainDashboard = vi.fn()
const wasmDescriptorScope = vi.hoisted(() => ({
  current: {
    walletId: 1,
    networkMode: 'lab' as const,
    addressType: 'taproot' as const,
    accountId: 0,
  } as {
    walletId: number
    networkMode: 'lab'
    addressType: 'taproot'
    accountId: number
  } | null,
}))

vi.mock('@/stores/cryptoStore', () => ({
  useCryptoStore: {
    getState: () => ({
      getBalance,
      getTransactionList,
    }),
  },
}))

vi.mock('@/stores/walletStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/walletStore')>()
  return {
    ...actual,
    useWalletStore: {
      getState: () => ({
        activeWalletId: 1,
        networkMode: 'lab',
        addressType: 'taproot',
        accountId: 0,
        loadedDescriptorWallet: {
          networkMode: 'lab',
          addressType: 'taproot',
          accountId: 0,
        },
        writeOnchainDashboard,
      }),
    },
    getCommittedNetworkMode: () => 'lab',
    getCommittedAddressType: () => 'taproot',
    getCommittedAccountId: () => 0,
  }
})

vi.mock('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/lib/wallet/lifecycle/onchain-load-lifecycle-orchestrator')
  >()
  const { onchainRailDescriptorScopesEqual } = await import(
    '@/lib/wallet/lifecycle/onchain-rail-types'
  )
  return {
    ...actual,
    getOnchainWasmDescriptorScope: () => wasmDescriptorScope.current,
    onchainWasmStillHoldsOperationScope: (
      operationScope: Parameters<typeof actual.onchainWasmStillHoldsOperationScope>[0],
    ) => onchainRailDescriptorScopesEqual(wasmDescriptorScope.current, operationScope),
  }
})

vi.mock('@/db/database', () => ({
  ensureSchemaAndDataMigrated: vi.fn().mockResolvedValue(undefined),
  getDatabase: vi.fn(() => ({
    selectFrom: vi.fn(() => ({
      select: vi.fn(() => ({
        where: vi.fn(() => ({
          executeTakeFirst: vi.fn(async () => undefined),
        })),
      })),
    })),
  })),
}))

import { runInitialEsploraSync } from '@/lib/wallet/wallet-utils'

describe('runInitialEsploraSync scope', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    wasmDescriptorScope.current = {
      walletId: 1,
      networkMode: 'lab',
      addressType: 'taproot',
      accountId: 0,
    }
    getBalance.mockResolvedValue({
      confirmedSats: 100,
      trustedPendingSats: 0,
      untrustedPendingSats: 0,
      immatureSats: 0,
      totalSats: 100,
    })
    getTransactionList.mockResolvedValue([])
  })

  it('runInitialEsploraSync skips write when WASM descriptor scope differs', async () => {
    getBalance.mockImplementation(async () => {
      wasmDescriptorScope.current = {
        walletId: 2,
        networkMode: 'lab',
        addressType: 'taproot',
        accountId: 0,
      }
      return {
        confirmedSats: 999,
        trustedPendingSats: 0,
        untrustedPendingSats: 0,
        immatureSats: 0,
        totalSats: 999,
      }
    })

    await runInitialEsploraSync()

    expect(writeOnchainDashboard).not.toHaveBeenCalled()
  })
})
