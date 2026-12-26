import { describe, expect, it } from 'vitest'
import { arkadeDelegateInfoQueryKey } from '@/lib/arkade/arkade-query-keys'
import { arkadeRailScopeKey } from '@/lib/wallet/lifecycle/arkade-rail-types'

describe('arkadeDelegateInfoQueryKey', () => {
  it('arkade delegate info key includes the rail scope', () => {
    const walletKey = {
      walletId: 1,
      networkMode: 'signet' as const,
      arkadeAccountId: 'acct-1',
    }

    expect(arkadeDelegateInfoQueryKey(walletKey)).toEqual([
      'wallet',
      'arkade',
      arkadeRailScopeKey(walletKey),
      'delegator',
    ])
  })
})
