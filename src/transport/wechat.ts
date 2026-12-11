import { ApiError } from '../errors.js'
import { guardCategoryForRequest, guardPassHeader } from '../guard.js'
import { utf8ByteLength } from '../utf8.js'
import { defaultErrorLimit, type Transport, type TransportRequest, type TransportResponse } from './index.js'

export interface WechatRequestTask {
  abort?: () => void
}

export interface WechatRequestResult {
  statusCode: number
  header?: Record<string, string>
  data: unknown
}

export interface WechatRequestFail {
  errMsg?: string
}

export interface WechatRequestOptions {
  url: string
  method: string
  header: Record<string, string>
  data?: string | ArrayBuffer
  timeout?: number
  dataType?: 'json' | '其他'
  responseType?: 'text' | 'arraybuffer'
  success: (res: WechatRequestResult) => void
  fail: (err: WechatRequestFail) => void
}

export type WechatRequestFn = (options: WechatRequestOptions) => WechatRequestTask | void

export interface WechatTokenStore {
  getToken(): string | null | undefined
  setToken?(token: string): void
  clearToken?(): void
}

export interface WechatGuardPassStore {
  getPassToken(category?: string): string | null | undefined
  clearPass?(): void
}

export interface WechatTransportConfig {
  /** Base HTTPS origin of the StuHelper API, e.g. `https://stuhelper.example.edu.cn` (no trailing slash). */
  baseUrl: string
  tokenStore?: WechatTokenStore
  /** Optional Guard pass token source (or pass GuardChallengeCoordinator directly) for X-Guard-Pass. */
  guardPassStore?: WechatGuardPassStore
  /** Pass `wx.request` in WeChat Mini Program or a stub in unit tests. */
  request: WechatRequestFn
  defaultHeaders?: Record<string, string>
}

function normalizeHeaders(raw?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw) return out
  for (const [key, value] of Object.entries(raw)) {
    out[key.toLowerCase()] = String(value)
  }
  return out
}

function classifyFailure(errMsg?: string): 'cancelled' | 'timeout' | 'network' {
  const msg = (errMsg ?? '').toLowerCase()
  if (msg.includes('abort')) return 'cancelled'
  if (msg.includes('timeout')) return 'timeout'
  return 'network'
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const target = name.toLowerCase()
  return Object.keys(headers).some((key) => key.toLowerCase() === target)
}

function setHeaderCaseInsensitive(headers: Record<string, string>, name: string, value: string): void {
  const target = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) delete headers[key]
  }
  headers[name] = value
}

/**
 * WeChat Mini Program transport using `wx.request`, opaque Bearer session tokens,
 * and optional X-Guard-Pass headers. Never sends browser cookies or CSRF headers,
 * and requires no global TextEncoder/TextDecoder.
 */
export function createWechatTransport(config: WechatTransportConfig): Transport {
  const base = config.baseUrl.replace(/\/+$/, '')
  if (!/^https?:\/\/[^/\s]+$/.test(base)) {
    throw new ApiError('invalid_input')
  }

  const transport: Transport = (req: TransportRequest): Promise<TransportResponse> => {
    if (req.signal?.aborted) {
      return Promise.reject(new ApiError('cancelled'))
    }
    const header: Record<string, string> = {}
    for (const [key, value] of Object.entries(config.defaultHeaders ?? {})) {
      setHeaderCaseInsensitive(header, key, value)
    }
    for (const [key, value] of Object.entries(req.headers)) {
      setHeaderCaseInsensitive(header, key, value)
    }
    for (const key of Object.keys(header)) {
      const lower = key.toLowerCase()
      if (lower === 'cookie' || lower === 'x-csrf-token') {
        delete header[key]
      }
    }
    const token = config.tokenStore?.getToken()
    if (token && !hasHeader(header, 'authorization')) {
      setHeaderCaseInsensitive(header, 'Authorization', `Bearer ${token}`)
    }
    const guardCategory = guardCategoryForRequest(req.url, req.method)
    if (guardCategory && !hasHeader(header, guardPassHeader)) {
      const guardPass = config.guardPassStore?.getPassToken(guardCategory)
      if (guardPass) {
        setHeaderCaseInsensitive(header, guardPassHeader, guardPass)
      }
    }

    let data: string | ArrayBuffer | undefined
    if (typeof req.body === 'string') {
      data = req.body
    } else if (req.body instanceof ArrayBuffer) {
      data = req.body
    } else if (req.body instanceof Uint8Array) {
      const copy = new ArrayBuffer(req.body.byteLength)
      new Uint8Array(copy).set(req.body)
      data = copy
    }

    return new Promise<TransportResponse>((resolve, reject) => {
      let settled = false
      const handle: { task?: WechatRequestTask } = {}

      const onAbort = () => {
        if (settled) return
        settled = true
        try { handle.task?.abort?.() } catch { /* ignore abort errors */ }
        reject(new ApiError('cancelled'))
      }
      const cleanup = () => {
        req.signal?.removeEventListener('abort', onAbort)
      }
      req.signal?.addEventListener('abort', onAbort, { once: true })

      const task = config.request({
        url: `${base}${req.url}`,
        method: req.method,
        header,
        data,
        timeout: req.timeoutMs,
        dataType: '其他',
        responseType: req.responseType ?? 'text',
        success(res) {
          if (settled) return
          settled = true
          cleanup()
          const headers = normalizeHeaders(res.header)
          const isErrorStatus = res.statusCode < 200 || res.statusCode >= 300
          const limit = isErrorStatus ? defaultErrorLimit : req.maxBytes

          if (res.data instanceof ArrayBuffer) {
            if (limit !== undefined && res.data.byteLength > limit) {
              if (isErrorStatus) {
                resolve({ status: res.statusCode, headers, bytes: new Uint8Array(0), text: '' })
              } else {
                reject(new ApiError('capacity_exceeded', false, res.statusCode))
              }
              return
            }
            resolve({ status: res.statusCode, headers, bytes: new Uint8Array(res.data) })
            return
          }

          if (typeof res.data === 'string') {
            if (limit !== undefined && utf8ByteLength(res.data) > limit) {
              if (isErrorStatus) {
                resolve({ status: res.statusCode, headers, text: '' })
              } else {
                reject(new ApiError('capacity_exceeded', false, res.statusCode))
              }
              return
            }
            resolve({ status: res.statusCode, headers, text: res.data })
            return
          }

          resolve({ status: res.statusCode, headers, json: res.data })
        },
        fail(err) {
          if (settled) return
          settled = true
          cleanup()
          reject(new ApiError(classifyFailure(err?.errMsg)))
        },
      })
      if (task) handle.task = task
    })
  }

  let lastToken = ''
  let tokenEpoch = 0
  transport.getScopeKey = () => {
    const token = config.tokenStore?.getToken() ?? ''
    if (!token) {
      lastToken = ''
      return 'wechat:anon'
    }
    if (token !== lastToken) {
      lastToken = token
      tokenEpoch += 1
    }
    return `wechat:s${tokenEpoch}`
  }
  return transport
}
