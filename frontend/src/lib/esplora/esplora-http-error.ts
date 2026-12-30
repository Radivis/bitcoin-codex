/** Default wait after HTTP 429 when the explorer did not send Retry-After. */
export const ESPLORA_RATE_LIMIT_BACKOFF_MS = 60_000

/** Default wait after HTTP 5xx when the explorer did not send Retry-After. */
export const ESPLORA_SERVER_ERROR_BACKOFF_MS = 20_000

export const ESPLORA_RATE_LIMIT_UI_MESSAGE =
  'The block explorer is rate-limiting requests.'

export const ESPLORA_UNAVAILABLE_UI_MESSAGE =
  'The block explorer is temporarily unavailable.'

const MAX_RETRY_AFTER_MS = 15 * 60_000

export class EsploraHttpError extends Error {
  readonly status: number
  readonly retryAfterMs: number | null

  constructor(message: string, status: number, retryAfterMs: number | null) {
    super(message)
    this.name = 'EsploraHttpError'
    this.status = status
    this.retryAfterMs = retryAfterMs
  }
}

function isAsciiDigit(character: string): boolean {
  return character >= '0' && character <= '9'
}

function boundedStatusToken(message: string, token: string): number | null {
  let searchFrom = 0
  while (searchFrom <= message.length) {
    const start = message.indexOf(token, searchFrom)
    if (start < 0) return null
    const digitsStart = start + token.length
    let digitsEnd = digitsStart
    while (digitsEnd < message.length && isAsciiDigit(message[digitsEnd] ?? '')) {
      digitsEnd += 1
    }
    if (digitsEnd > digitsStart) {
      const status = Number(message.slice(digitsStart, digitsEnd))
      if (Number.isInteger(status) && status >= 100 && status <= 599) return status
    }
    searchFrom = digitsStart
  }
  return null
}

/** HTTP status from a structured error or from Esplora / WASM error text. */
export function esploraHttpStatusFromError(error: unknown): number | null {
  if (typeof error === 'object' && error != null && 'status' in error) {
    const status = error.status
    if (typeof status === 'number' && Number.isInteger(status)) return status
  }
  const message = error instanceof Error ? error.message : String(error)
  return (
    boundedStatusToken(message, 'status: ') ??
    boundedStatusToken(message, 'status:') ??
    boundedStatusToken(message, 'HTTP status ') ??
    boundedStatusToken(message, 'HTTP ')
  )
}

export function retryAfterMsFromError(error: unknown): number | null {
  if (typeof error === 'object' && error != null && 'retryAfterMs' in error) {
    const retryAfterMs = error.retryAfterMs
    if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
      return Math.min(retryAfterMs, MAX_RETRY_AFTER_MS)
    }
  }
  return null
}

/**
 * Parses a Retry-After header: delay-seconds or an HTTP date.
 * Caps the wait so a mistaken header cannot pin the wallet for hours.
 */
export function parseRetryAfterMs(
  headerValue: string | null,
  nowMs: number = Date.now(),
): number | null {
  if (headerValue == null) return null
  const trimmed = headerValue.trim()
  if (trimmed === '') return null
  if (/^\d+$/.test(trimmed)) {
    const delayMs = Number(trimmed) * 1000
    if (!Number.isFinite(delayMs) || delayMs <= 0) return null
    return Math.min(delayMs, MAX_RETRY_AFTER_MS)
  }
  const retryAtMs = Date.parse(trimmed)
  if (!Number.isFinite(retryAtMs)) return null
  const delayMs = retryAtMs - nowMs
  if (delayMs <= 0) return null
  return Math.min(delayMs, MAX_RETRY_AFTER_MS)
}

export function esploraBackoffMsForError(error: unknown): number | null {
  const status = esploraHttpStatusFromError(error)
  if (status == null) return null
  const retryAfterMs = retryAfterMsFromError(error)
  if (status === 429) return retryAfterMs ?? ESPLORA_RATE_LIMIT_BACKOFF_MS
  if (status >= 500 && status <= 599) return retryAfterMs ?? ESPLORA_SERVER_ERROR_BACKOFF_MS
  return null
}

export function esploraBackoffUiMessage(error: unknown): string {
  const status = esploraHttpStatusFromError(error)
  if (status === 429) return ESPLORA_RATE_LIMIT_UI_MESSAGE
  return ESPLORA_UNAVAILABLE_UI_MESSAGE
}

function messageLooksLikeHtml(message: string): boolean {
  const lower = message.toLowerCase()
  return lower.includes('<!doctype html') || lower.includes('<html')
}

function stripHtmlTags(message: string): string {
  return message.replace(/<[^>]+>/g, '')
}

/**
 * Turns WASM HttpResponse dumps and HTML error pages into short explorer copy.
 * Other messages lose leftover tags so a toast never renders markup.
 */
export function replaceRawEsploraHttpErrorMessage(message: string): string {
  if (!message) return message
  const status = esploraHttpStatusFromError(new Error(message))
  if (status === 429) return ESPLORA_RATE_LIMIT_UI_MESSAGE
  if (status != null && status >= 500 && status <= 599) {
    return ESPLORA_UNAVAILABLE_UI_MESSAGE
  }
  if (messageLooksLikeHtml(message)) return ESPLORA_UNAVAILABLE_UI_MESSAGE
  if (message.includes('<') && message.includes('>')) return stripHtmlTags(message)
  return message
}
