import {
  esploraBackoffMsForError,
  esploraBackoffUiMessage,
} from '@/lib/esplora/esplora-http-error'
import { normalizeEsploraBaseUrl } from '@/lib/esplora/esplora-service-whitelist'

type EndpointBackoff = {
  untilMs: number
  uiMessage: string
}

const backoffByNormalizedUrl = new Map<string, EndpointBackoff>()

function backoffKey(esploraUrl: string): string {
  return normalizeEsploraBaseUrl(esploraUrl) ?? esploraUrl
}

function liveBackoff(esploraUrl: string, nowMs: number): EndpointBackoff | null {
  const backoff = backoffByNormalizedUrl.get(backoffKey(esploraUrl))
  if (backoff == null) return null
  if (nowMs >= backoff.untilMs) {
    backoffByNormalizedUrl.delete(backoffKey(esploraUrl))
    return null
  }
  return backoff
}

export function recordEsploraEndpointFailure(
  esploraUrl: string,
  error: unknown,
  nowMs: number = Date.now(),
): void {
  const backoffMs = esploraBackoffMsForError(error)
  if (backoffMs == null) return
  backoffByNormalizedUrl.set(backoffKey(esploraUrl), {
    untilMs: nowMs + backoffMs,
    uiMessage: esploraBackoffUiMessage(error),
  })
}

export function clearEsploraEndpointBackoff(esploraUrl: string): void {
  backoffByNormalizedUrl.delete(backoffKey(esploraUrl))
}

export function esploraEndpointIsBackingOff(
  esploraUrl: string,
  nowMs: number = Date.now(),
): boolean {
  return liveBackoff(esploraUrl, nowMs) != null
}

export function esploraEndpointBackoffUiMessage(
  esploraUrl: string,
  nowMs: number = Date.now(),
): string | null {
  return liveBackoff(esploraUrl, nowMs)?.uiMessage ?? null
}

export function resetEsploraEndpointBackoffForTests(): void {
  backoffByNormalizedUrl.clear()
}
