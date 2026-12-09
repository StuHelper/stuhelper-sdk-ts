import { ApiError } from '../errors.js'
import { defaultErrorLimit, defaultJsonLimit, type Transport, type TransportRequest, type TransportResponse } from './index.js'

export function readCsrfToken(cookieSource?: string): string | undefined {
  const source = cookieSource ?? (typeof document !== 'undefined' ? document.cookie : '')
  if (!source) return undefined
  return source
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('stuhelper_csrf='))
    ?.slice('stuhelper_csrf='.length)
}

/**
 * Same-origin browser transport for cookie-backed application sessions.
 * OIDC tokens stay in the backend and HttpOnly cookie; JavaScript only
 * attaches the session-bound CSRF token on writes.
 */
export const sessionFetch: typeof fetch = (input, init) => {
  if (typeof window !== 'undefined') {
    const target = new URL(input instanceof Request ? input.url : String(input), window.location.href)
    if (target.origin !== window.location.origin) throw new TypeError('session_origin_mismatch')
  }
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  headers.delete('X-CSRF-Token')
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const value = readCsrfToken()
    if (value) headers.set('X-CSRF-Token', value)
  }
  return fetch(input, { ...init, mode: 'same-origin', credentials: 'same-origin', headers })
}

async function readLimited(
  response: Response,
  limit: number,
  signal: AbortSignal | undefined,
  truncateOnLimit: boolean,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; truncated: boolean }> {
  if (!response.body) return { bytes: new Uint8Array(0), truncated: false }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  let onAbort = () => {}
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new DOMException('Aborted', 'AbortError'))
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
  })
  aborted.catch(() => {})
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted])
      if (done) break
      length += value.length
      if (length > limit) {
        await reader.cancel()
        if (truncateOnLimit) {
          return { bytes: new Uint8Array(0), truncated: true }
        }
        throw new ApiError('capacity_exceeded', false, response.status)
      }
      chunks.push(value)
    }
  } catch (failure) {
    if (signal?.aborted) void reader.cancel().catch(() => {})
    throw failure
  } finally {
    signal?.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
  const result = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return { bytes: result, truncated: false }
}

function isTextualContentType(contentType: string | undefined): boolean {
  if (!contentType) return true
  const lower = contentType.toLowerCase()
  return lower.includes('json') || lower.startsWith('text/') || lower.includes('xml') || lower.includes('javascript')
}

export function createBrowserTransport(fetcher: typeof fetch = sessionFetch): Transport {
  return async (req: TransportRequest): Promise<TransportResponse> => {
    const timer = new AbortController()
    const timeout = setTimeout(() => timer.abort(), req.timeoutMs)
    const signal = req.signal ? AbortSignal.any([req.signal, timer.signal]) : timer.signal
    let response: Response
    try {
      const body = req.body instanceof Uint8Array
        ? new Uint8Array(req.body)
        : req.body
      response = await fetcher(req.url, {
        method: req.method,
        headers: req.headers,
        body,
        signal,
        credentials: 'same-origin',
        redirect: req.redirect ?? 'error',
      })
    } catch {
      clearTimeout(timeout)
      if (req.signal?.aborted) throw new ApiError('cancelled')
      throw new ApiError(timer.signal.aborted ? 'timeout' : 'network')
    }

    const headers: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value
    })

    const limit = response.ok ? (req.maxBytes ?? defaultJsonLimit) : defaultErrorLimit
    let readResult: { bytes: Uint8Array<ArrayBuffer>; truncated: boolean }
    try {
      // Oversized error bodies are truncated instead of throwing so HTTP 401/403/429/503 status handling still executes.
      readResult = await readLimited(response, limit, signal, !response.ok)
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (req.signal?.aborted) throw new ApiError('cancelled')
      throw new ApiError(timer.signal.aborted ? 'timeout' : 'network')
    } finally {
      clearTimeout(timeout)
    }

    const text = req.responseType !== 'arraybuffer' && !readResult.truncated && isTextualContentType(headers['content-type'])
      ? new TextDecoder().decode(readResult.bytes)
      : undefined
    return {
      status: response.status,
      headers,
      bytes: readResult.bytes,
      ...(text !== undefined ? { text } : {}),
    }
  }
}
