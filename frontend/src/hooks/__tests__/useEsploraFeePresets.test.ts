import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NON_ESPLORA_FEE_PRESET_RATES_SAT_PER_VB } from '@/lib/esplora/esplora-fee-estimates'

const fetchFeeEstimates = vi.hoisted(() => vi.fn())
const runWithOptionalEsploraFallback = vi.hoisted(() => vi.fn())

vi.mock('@/lib/esplora/esplora-fee-estimates', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/esplora/esplora-fee-estimates')>()
  return {
    ...actual,
    fetchFeeEstimates: (...args: unknown[]) => fetchFeeEstimates(...args),
  }
})

vi.mock('@/lib/esplora/esplora-fallback', () => ({
  runWithOptionalEsploraFallback: (
    _network: string,
    run: (url: string) => Promise<unknown>,
  ) => runWithOptionalEsploraFallback(_network, run),
}))

import {
  presetRatesForNetwork,
  resetEsploraFeePresetCacheForTests,
} from '@/hooks/useEsploraFeePresets'

describe('presetRatesForNetwork', () => {
  beforeEach(() => {
    fetchFeeEstimates.mockReset()
    runWithOptionalEsploraFallback.mockReset()
    runWithOptionalEsploraFallback.mockImplementation(
      async (_network: string, run: (url: string) => Promise<unknown>) =>
        run('https://esplora.example/api'),
    )
    resetEsploraFeePresetCacheForTests()
  })

  afterEach(() => {
    resetEsploraFeePresetCacheForTests()
  })

  it('uses cached rates after a later fee-estimate failure', async () => {
    fetchFeeEstimates.mockResolvedValueOnce({ '1': 12, '6': 4, '144': 1.5 })
    await expect(presetRatesForNetwork('signet')).resolves.toEqual({
      Low: 1.5,
      Medium: 4,
      High: 12,
    })

    fetchFeeEstimates.mockRejectedValueOnce(new Error('Fee estimates failed: HTTP 502'))
    await expect(presetRatesForNetwork('signet')).resolves.toEqual({
      Low: 1.5,
      Medium: 4,
      High: 12,
    })
  })

  it('uses static fallback rates when no cache exists and the explorer fails', async () => {
    fetchFeeEstimates.mockRejectedValueOnce(new Error('Fee estimates failed: HTTP 502'))
    await expect(presetRatesForNetwork('signet')).resolves.toEqual({
      ...NON_ESPLORA_FEE_PRESET_RATES_SAT_PER_VB,
    })
  })
})
