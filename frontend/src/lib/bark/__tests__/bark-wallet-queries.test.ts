import { describe, expect, it } from 'vitest'
import { keepBarkQueryDataForSameWallet } from '@/lib/bark/bark-wallet-queries'
import { barkRailScopeKey } from '@/lib/wallet/lifecycle/bark-rail-types'
import { railQueryKey } from '@/lib/wallet/session/rail-query-keys'

describe('keepBarkQueryDataForSameWallet', () => {
  const pendingExit = [{ id: 'exit-1' }]
  const signetScope = { walletId: 1, networkMode: 'signet' as const }
  const otherWalletScope = { walletId: 2, networkMode: 'signet' as const }
  const mainnetScope = { walletId: 1, networkMode: 'mainnet' as const }

  it('keeps rows when the same wallet syncs again', () => {
    expect(
      keepBarkQueryDataForSameWallet(
        pendingExit,
        railQueryKey(
          'bark',
          barkRailScopeKey(signetScope),
          'pending-actions',
          '2024-03-01T12:00:00.000Z',
        ),
        signetScope,
      ),
    ).toEqual(pendingExit)
  })

  it('drops rows from a different wallet', () => {
    expect(
      keepBarkQueryDataForSameWallet(
        pendingExit,
        railQueryKey(
          'bark',
          barkRailScopeKey(signetScope),
          'pending-actions',
          '2024-03-01T12:00:00.000Z',
        ),
        otherWalletScope,
      ),
    ).toBeUndefined()
  })

  it('drops rows from a different network', () => {
    expect(
      keepBarkQueryDataForSameWallet(
        pendingExit,
        railQueryKey('bark', barkRailScopeKey(signetScope), 'pending-actions', null),
        mainnetScope,
      ),
    ).toBeUndefined()
  })
})
