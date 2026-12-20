import { describe, expect, it } from 'vitest'
import { lightningSnapshotPersistScope } from '@/lib/lightning/lightning-snapshot-persist-scope'

describe('lightningSnapshotPersistScope', () => {
  it('lightning persist uses the wallet that started the fetch', () => {
    expect(
      lightningSnapshotPersistScope({
        walletId: 1,
        networkMode: 'signet',
      }),
    ).toEqual({
      walletId: 1,
      networkMode: 'signet',
    })
  })
})
