import { normalizeEsploraBaseUrl } from '@/lib/esplora/esplora-service-whitelist'
import {
  DEFAULT_ESPLORA_FALLBACK_URLS,
  isEsploraFallbackNetwork,
  loadEsploraFallbackPreference,
} from '@/lib/esplora/esplora-fallback-settings'
import {
  clearEsploraEndpointBackoff,
  esploraEndpointBackoffUiMessage,
  esploraEndpointIsBackingOff,
  recordEsploraEndpointFailure,
  resetEsploraEndpointBackoffForTests,
} from '@/lib/esplora/esplora-endpoint-backoff'
import { esploraHttpStatusFromError } from '@/lib/esplora/esplora-http-error'
import { isSyncSupersededError } from '@/lib/shared/wasm-crypto-error'
import { errorMessage } from '@/lib/shared/utils'
import { getEsploraUrl } from '@/lib/wallet/bitcoin-utils'
import { isOnchainScanCancelledError } from '@/lib/wallet/onchain-scan-cancelled'
import { loadCustomEsploraUrl } from '@/lib/wallet/wallet-utils'
import type { NetworkMode } from '@/stores/walletStore'

const CLIENT_ERROR_HTTP_STATUSES = [400, 404] as const

function isAsciiDigit(character: string): boolean {
  return character >= '0' && character <= '9'
}

/** True when `token` appears and the next character does not continue a longer number. */
function messageContainsBoundedToken(message: string, token: string): boolean {
  let searchFrom = 0
  while (searchFrom <= message.length) {
    const start = message.indexOf(token, searchFrom)
    if (start < 0) return false
    const characterAfterToken = message[start + token.length]
    if (characterAfterToken == null || !isAsciiDigit(characterAfterToken)) return true
    searchFrom = start + token.length
  }
  return false
}

/**
 * Fee and tip helpers throw `HTTP 400` / `HTTP 404`.
 * The Esplora client surfaces the same statuses as `status: 400` inside the error text.
 */
function messageReportsClientHttpStatus(message: string): boolean {
  return CLIENT_ERROR_HTTP_STATUSES.some(
    (status) =>
      messageContainsBoundedToken(message, `HTTP ${status}`) ||
      messageContainsBoundedToken(message, `status: ${status}`) ||
      messageContainsBoundedToken(message, `status:${status}`),
  )
}

function clientHttpStatusSkipsEsploraFallback(error: unknown): boolean {
  const status = esploraHttpStatusFromError(error)
  if (status === 400 || status === 404) return true
  return messageReportsClientHttpStatus(errorMessage(error))
}

/**
 * A failed Esplora operation may try the fallback URL once.
 * A superseded or cancelled scan, and HTTP 400 or 404, stay on the primary error.
 */
export function shouldRetryEsploraOperationOnFallback(error: unknown): boolean {
  if (isSyncSupersededError(error)) return false
  if (isOnchainScanCancelledError(error)) return false
  return !clientHttpStatusSkipsEsploraFallback(error)
}

function sameResolvedEsploraUrl(left: string, right: string): boolean {
  const normalizedLeft = normalizeEsploraBaseUrl(left)
  const normalizedRight = normalizeEsploraBaseUrl(right)
  if (normalizedLeft == null || normalizedRight == null) return left === right
  return normalizedLeft === normalizedRight
}

async function resolveEnabledEsploraFallbackUrl(network: NetworkMode): Promise<string | null> {
  if (!isEsploraFallbackNetwork(network)) return null
  const preference = await loadEsploraFallbackPreference(network)
  if (!preference.enabled) return null
  const configuredUrl = preference.url ?? DEFAULT_ESPLORA_FALLBACK_URLS[network]
  const resolvedUrl = getEsploraUrl(network, configuredUrl)
  return resolvedUrl.length > 0 ? resolvedUrl : null
}

/** Test-only: clear in-memory backoff so cases do not leak preferred endpoints. */
export function resetEsploraFallbackRuntimeForTests(): void {
  resetEsploraEndpointBackoffForTests()
}

async function runAgainstEsploraUrl<T>(
  esploraUrl: string,
  run: (esploraUrl: string) => Promise<T>,
): Promise<T> {
  const backoffMessage = esploraEndpointBackoffUiMessage(esploraUrl)
  if (backoffMessage != null) {
    throw new Error(backoffMessage)
  }
  try {
    const result = await run(esploraUrl)
    clearEsploraEndpointBackoff(esploraUrl)
    return result
  } catch (error) {
    recordEsploraEndpointFailure(esploraUrl, error)
    throw error
  }
}

/**
 * Runs `run` against the configured Esplora URL. When that throws and Use fallback
 * is saved on for mainnet, testnet, or signet, runs it once more against the fallback URL.
 * After a 429 or 5xx, later operations prefer the fallback until the primary backoff ends.
 * Use fallback stays off unless the user saved it on, including on mainnet.
 */
export async function runWithOptionalEsploraFallback<T>(
  network: NetworkMode,
  run: (esploraUrl: string) => Promise<T>,
): Promise<T> {
  const primaryUrl = getEsploraUrl(network, await loadCustomEsploraUrl(network))
  const fallbackUrl = await resolveEnabledEsploraFallbackUrl(network)
  const fallbackIsDistinct =
    fallbackUrl != null && !sameResolvedEsploraUrl(fallbackUrl, primaryUrl)

  const preferFallback =
    fallbackIsDistinct &&
    esploraEndpointIsBackingOff(primaryUrl) &&
    fallbackUrl != null &&
    !esploraEndpointIsBackingOff(fallbackUrl)

  if (preferFallback && fallbackUrl != null) {
    try {
      return await runAgainstEsploraUrl(fallbackUrl, run)
    } catch (fallbackError) {
      if (!shouldRetryEsploraOperationOnFallback(fallbackError)) throw fallbackError
      if (esploraEndpointIsBackingOff(primaryUrl)) throw fallbackError
      return await runAgainstEsploraUrl(primaryUrl, run)
    }
  }

  try {
    return await runAgainstEsploraUrl(primaryUrl, run)
  } catch (error) {
    if (!shouldRetryEsploraOperationOnFallback(error)) throw error
    if (!fallbackIsDistinct || fallbackUrl == null) throw error
    if (esploraEndpointIsBackingOff(fallbackUrl)) throw error
    return await runAgainstEsploraUrl(fallbackUrl, run)
  }
}
