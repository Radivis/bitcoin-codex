import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SyncSupersededError } from '@/lib/shared/wasm-crypto-error'

const customUrl = vi.hoisted(() => ({ current: null as string | null }))
const preference = vi.hoisted(() => ({
  url: null as string | null,
  enabled: false,
}))

vi.mock('@/lib/wallet/wallet-utils', () => ({
  loadCustomEsploraUrl: async () => customUrl.current,
}))

vi.mock('@/lib/esplora/esplora-fallback-settings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/esplora/esplora-fallback-settings')>()
  return {
    ...actual,
    loadEsploraFallbackPreference: async () => ({
      url: preference.url,
      enabled: preference.enabled,
    }),
  }
})

import {
  resetEsploraFallbackRuntimeForTests,
  runWithOptionalEsploraFallback,
} from '@/lib/esplora/esplora-fallback'

const SIGNET_PRIMARY_URL = `${window.location.origin}/api/esplora/default/signet`
const SIGNET_FALLBACK_URL = `${window.location.origin}/api/esplora/blockstream/signet`

describe('runWithOptionalEsploraFallback', () => {
  beforeEach(() => {
    customUrl.current = null
    preference.url = null
    preference.enabled = false
    resetEsploraFallbackRuntimeForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    resetEsploraFallbackRuntimeForTests()
  })

  it('does not call the fallback when Use fallback is off', async () => {
    const run = vi.fn(async () => {
      throw new Error('error trying to connect')
    })

    await expect(runWithOptionalEsploraFallback('mainnet', run)).rejects.toThrow(
      'error trying to connect',
    )
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('calls the proxied Blockstream URL once after an unreachable primary when the flag is on', async () => {
    preference.enabled = true
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error('Esplora upstream timed out'))
      .mockResolvedValueOnce('fallback-ok')

    await expect(runWithOptionalEsploraFallback('mainnet', run)).resolves.toBe('fallback-ok')

    expect(run).toHaveBeenCalledTimes(2)
    expect(run.mock.calls[1]?.[0]).toBe(
      `${window.location.origin}/api/esplora/blockstream/mainnet`,
    )
  })

  it('does not call the fallback after the primary succeeds', async () => {
    preference.enabled = true
    const run = vi.fn(async () => 'primary-ok')

    await expect(runWithOptionalEsploraFallback('signet', run)).resolves.toBe('primary-ok')
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('calls the fallback when the error text says not found', async () => {
    preference.enabled = true
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error('Transaction not found in block 400'))
      .mockResolvedValueOnce('fallback-ok')

    await expect(runWithOptionalEsploraFallback('mainnet', run)).resolves.toBe('fallback-ok')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('does not call the fallback when the blockchain error reports HTTP status 400', async () => {
    preference.enabled = true
    const run = vi.fn(async () => {
      throw new Error(
        'Blockchain error: HttpResponse { status: 400, message: "txn-mempool-conflict" }',
      )
    })

    await expect(runWithOptionalEsploraFallback('mainnet', run)).rejects.toThrow(
      'txn-mempool-conflict',
    )
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('does not call the fallback for HTTP 400 or HTTP 404', async () => {
    preference.enabled = true
    const run = vi.fn(async () => {
      throw new Error('Esplora tip height failed: HTTP 404')
    })

    await expect(runWithOptionalEsploraFallback('testnet', run)).rejects.toThrow('HTTP 404')
    expect(run).toHaveBeenCalledTimes(1)

    run.mockRejectedValueOnce(Object.assign(new Error('bad request'), { status: 400 }))
    await expect(runWithOptionalEsploraFallback('testnet', run)).rejects.toThrow('bad request')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('does not call the fallback when the scan was cancelled or superseded', async () => {
    preference.enabled = true
    const cancelled = vi.fn(async () => {
      throw new Error('On-chain scan cancelled')
    })
    await expect(runWithOptionalEsploraFallback('mainnet', cancelled)).rejects.toThrow(
      'cancelled',
    )
    expect(cancelled).toHaveBeenCalledTimes(1)

    const superseded = vi.fn(async () => {
      throw new SyncSupersededError()
    })
    await expect(runWithOptionalEsploraFallback('mainnet', superseded)).rejects.toBeInstanceOf(
      SyncSupersededError,
    )
    expect(superseded).toHaveBeenCalledTimes(1)
  })

  it('does not call the fallback when the worker reports sync_superseded', async () => {
    preference.enabled = true
    const run = vi.fn(async () => {
      throw new Error(
        JSON.stringify({
          code: 'sync_superseded',
          message: 'On-chain sync was discarded because the loaded wallet changed',
        }),
      )
    })

    await expect(runWithOptionalEsploraFallback('mainnet', run)).rejects.toThrow(
      'loaded wallet changed',
    )
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('prefers the fallback after a primary 429 when Use fallback is on', async () => {
    preference.enabled = true
    const run = vi
      .fn()
      .mockRejectedValueOnce(
        new Error(
          'Blockchain error: HttpResponse { status: 429, message: "<html>Too Many Requests</html>" }',
        ),
      )
      .mockResolvedValueOnce('fallback-ok')
      .mockResolvedValueOnce('fallback-again')

    await expect(runWithOptionalEsploraFallback('signet', run)).resolves.toBe('fallback-ok')
    await expect(runWithOptionalEsploraFallback('signet', run)).resolves.toBe('fallback-again')

    expect(run).toHaveBeenCalledTimes(3)
    expect(run.mock.calls[0]?.[0]).toBe(SIGNET_PRIMARY_URL)
    expect(run.mock.calls[1]?.[0]).toBe(SIGNET_FALLBACK_URL)
    expect(run.mock.calls[2]?.[0]).toBe(SIGNET_FALLBACK_URL)
  })

  it('does not call the fallback after a 429 when Use fallback is off', async () => {
    const run = vi.fn(async () => {
      throw new Error('HTTP status 429')
    })

    await expect(runWithOptionalEsploraFallback('signet', run)).rejects.toThrow('HTTP status 429')
    expect(run).toHaveBeenCalledTimes(1)
    expect(run.mock.calls[0]?.[0]).toBe(SIGNET_PRIMARY_URL)

    await expect(runWithOptionalEsploraFallback('signet', run)).rejects.toThrow(
      'The block explorer is rate-limiting requests.',
    )
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('honors Retry-After before probing the primary again', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-30T10:00:00.000Z'))
    preference.enabled = true
    const rateLimited = Object.assign(new Error('HTTP 429'), {
      status: 429,
      retryAfterMs: 5_000,
    })
    const run = vi
      .fn()
      .mockRejectedValueOnce(rateLimited)
      .mockResolvedValueOnce('fallback-ok')
      .mockResolvedValueOnce('fallback-during-backoff')
      .mockResolvedValueOnce('primary-after-backoff')

    await expect(runWithOptionalEsploraFallback('signet', run)).resolves.toBe('fallback-ok')
    await expect(runWithOptionalEsploraFallback('signet', run)).resolves.toBe(
      'fallback-during-backoff',
    )
    expect(run.mock.calls[2]?.[0]).toBe(SIGNET_FALLBACK_URL)

    vi.setSystemTime(new Date('2026-12-30T10:00:05.000Z'))
    await expect(runWithOptionalEsploraFallback('signet', run)).resolves.toBe(
      'primary-after-backoff',
    )
    expect(run.mock.calls[3]?.[0]).toBe(SIGNET_PRIMARY_URL)
  })

  it('tries the fallback after a broadcast 502 and returns one txid', async () => {
    preference.enabled = true
    const txid = '771f70313ef5575040321cdb3d6209ee3d935ef6dfe3ee101eaad9937fa9a1ee'
    const run = vi
      .fn()
      .mockRejectedValueOnce(
        new Error(
          'Blockchain error: HttpResponse { status: 502, message: "<html>Bad Gateway</html>" }',
        ),
      )
      .mockResolvedValueOnce(txid)

    await expect(runWithOptionalEsploraFallback('signet', run)).resolves.toBe(txid)
    expect(run).toHaveBeenCalledTimes(2)
    expect(run.mock.calls[0]?.[0]).toBe(SIGNET_PRIMARY_URL)
    expect(run.mock.calls[1]?.[0]).toBe(SIGNET_FALLBACK_URL)
  })
})
