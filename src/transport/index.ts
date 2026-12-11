import createClient, { type Client, type ClientOptions, type Middleware } from 'openapi-fetch'
import { ApiError, buildApiError } from '../errors.js'
import { guardPassHeader, type GuardChallengeCoordinator } from '../guard.js'
import { guardCategoryForRequest } from './guard-category.js'
import { decodeUtf8, encodeUtf8 } from '../utf8.js'

export const clientHeader = 'X-StuHelper-Client'
export type ClientIdentifier = 'web' | 'admin' | 'wechat_miniprogram' | (string & {})

export type Validator<T> = (value: unknown) => T
export type QueryValue = string | number | boolean | undefined | null
export type Query = Record<string, QueryValue | readonly string[]>

export interface TransportRequest {
  /** API path + query string, always starting with `/api/`. */
  url: string
  method: string
  headers: Record<string, string>
  body?: string | Uint8Array | ArrayBuffer
  timeoutMs: number
  redirect?: 'error' | 'follow'
  signal?: AbortSignal
  maxBytes?: number
  responseType?: 'text' | 'arraybuffer'
  onUploadProgress?: (loaded: number, total: number) => void
}

export interface TransportResponse {
  status: number
  headers: Record<string, string>
  text?: string
  json?: unknown
  bytes?: Uint8Array
}

export type Transport = ((request: TransportRequest) => Promise<TransportResponse>) & {
  /** Optional host-level credential/session discriminator (e.g. WeChat Bearer token) for ETag isolation. */
  getScopeKey?: () => string
}

export interface RequestOptions {
  method?: string
  query?: Query
  /** JSON request body. */
  body?: unknown
  /** Raw binary request body. */
  bytes?: Uint8Array | ArrayBuffer
  headers?: Record<string, string>
  /** Idempotency key. Retrying an unknown outcome must reuse the same key. */
  key?: string
  signal?: AbortSignal
  /** Milliseconds before the request is abandoned. */
  timeout?: number
  /** Maximum response bytes when a JSON endpoint needs more than the default. */
  jsonMaxBytes?: number
  redirect?: 'error' | 'follow'
  responseType?: 'text' | 'arraybuffer'
  onUploadProgress?: (loaded: number, total: number) => void
  /** Skip automatic Guard challenge interception (used for verifyChallenge itself). */
  bypassGuardChallenge?: boolean
}

export interface HttpOptions {
  /** Optional client identifier attached as X-StuHelper-Client on every request. */
  client?: ClientIdentifier
  /** Share a single account check after a service outage. Writes are never replayed. */
  onUnavailable?: () => void
  /** Called when the server rejects the current account (401 or non-challenge 403). */
  onDenied?: (status: number) => void
  /** Optional 403 challenge_required suspend/replay coordinator. */
  guard?: GuardChallengeCoordinator
  /** Optional in-memory ETag/304 cache for hosts without a native HTTP cache (e.g. WeChat). */
  etagCache?: EtagMemoryCache
  /** Default headers attached to every request (e.g. Accept-Language). */
  defaultHeaders?: () => Record<string, string>
}

export const defaultJsonLimit = 4 * 1024 * 1024
export const defaultErrorLimit = 64 * 1024
const readMethods = new Set(['GET', 'HEAD'])
const guardVerifyPath = '/api/v1/guard/challenges/verify'

export function queryString(values: Query = {}): string {
  const parts: string[] = []
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) {
      if (value.length) {
        parts.push(`${encodeURIComponent(key)}=${value.map((item) => encodeURIComponent(item)).join(',')}`)
      }
      continue
    }
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
  }
  return parts.length ? `?${parts.join('&')}` : ''
}

export const segment = (value: string): string => encodeURIComponent(value)

export function headerOf(headers: Record<string, string>, name: string): string | undefined {
  const target = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value
  }
  return undefined
}

function setHeaderCaseInsensitive(headers: Record<string, string>, name: string, value: string): void {
  const target = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) delete headers[key]
  }
  headers[name] = value
}

function isStrongEtag(value: string | undefined): value is string {
  return typeof value === 'string' && value.length >= 2 && value.startsWith('"') && value.endsWith('"')
}

function isNoStore(cacheControl: string | undefined): boolean {
  return typeof cacheControl === 'string' && /(?:^|,)\s*no-store(?:\s*,|$)/i.test(cacheControl)
}

export interface EtagCacheOptions {
  maxEntries?: number
  /** Optional scope discriminator (e.g. principalId + schoolId) to isolate entries. */
  scopeKey?: () => string
}

export interface EtagEntry {
  etag: string
  response: TransportResponse
}

export interface EtagSnapshot {
  key: string
  epoch: number
  scope: string
  entry?: EtagEntry
}

/**
 * Bounded in-memory ETag / If-None-Match negotiation cache for non-browser hosts
 * (such as WeChat Mini Program) that do not implement private HTTP caching natively.
 * Captures key, scope, and epoch before dispatch so delayed responses from a prior
 * account/school or revoked session can never pollute or hydrate the active scope.
 */
export class EtagMemoryCache {
  private readonly maxEntries: number
  private readonly scopeKey?: () => string
  private readonly entries = new Map<string, EtagEntry>()
  private epoch = 0

  constructor(options: number | EtagCacheOptions = 256) {
    if (typeof options === 'number') {
      this.maxEntries = options
    } else {
      this.maxEntries = options.maxEntries ?? 256
      this.scopeKey = options.scopeKey
    }
  }

  private currentScope(transportScope = ''): string {
    return `${this.scopeKey?.() ?? ''}\0${transportScope}`
  }

  private buildKey(method: string, url: string, headers: Record<string, string>, scope: string): string {
    const auth = headerOf(headers, 'authorization') ?? ''
    const cookie = headerOf(headers, 'cookie') ?? ''
    const lang = headerOf(headers, 'accept-language') ?? ''
    const encoding = headerOf(headers, 'x-review-text-encoding') ?? ''
    const resourceFiles = headerOf(headers, 'x-stuhelper-resource-files') ?? ''
    return `${scope}\0${method}\0${url}\0${auth}\0${cookie}\0${lang}\0${encoding}\0${resourceFiles}`
  }

  /** Capture cache key, epoch, scope, and any existing entry BEFORE sending a request. */
  prepare(method: string, url: string, headers: Record<string, string>, transportScope = ''): EtagSnapshot {
    const scope = this.currentScope(transportScope)
    const key = this.buildKey(method, url, headers, scope)
    const entry = this.entries.get(key)
    if (entry) {
      this.entries.delete(key)
      this.entries.set(key, entry)
    }
    return { key, epoch: this.epoch, scope, entry }
  }

  getEtag(method: string, url: string, headers: Record<string, string>, transportScope = ''): string | undefined {
    return this.prepare(method, url, headers, transportScope).entry?.etag
  }

  /**
   * Hydrate a 304 Not Modified using the exact captured pre-flight snapshot.
   * Returns undefined if the cache epoch or active scope changed while the request was in flight
   * (for example after 401/403 denial or account/school switch).
   */
  resolveNotModified(
    snapshot: EtagSnapshot,
    res304: TransportResponse,
    currentTransportScope = '',
  ): TransportResponse | undefined {
    if (!snapshot.entry) return undefined
    if (this.epoch !== snapshot.epoch || this.currentScope(currentTransportScope) !== snapshot.scope) {
      return undefined
    }
    const current = this.entries.get(snapshot.key)
    const cacheControl = headerOf(res304.headers, 'cache-control')
    const nextEtag = headerOf(res304.headers, 'etag')
    const mergedHeaders = { ...snapshot.entry.response.headers, ...res304.headers }
    const hydrated: TransportResponse = {
      ...snapshot.entry.response,
      status: 200,
      headers: mergedHeaders,
    }

    if (isNoStore(cacheControl) || (nextEtag !== undefined && !isStrongEtag(nextEtag))) {
      if (!current || current.etag === snapshot.entry.etag) {
        this.entries.delete(snapshot.key)
      }
      return hydrated
    }

    if (current && current.etag === snapshot.entry.etag) {
      this.entries.delete(snapshot.key)
      this.entries.set(snapshot.key, {
        etag: isStrongEtag(nextEtag) ? nextEtag : snapshot.entry.etag,
        response: hydrated,
      })
    }
    return hydrated
  }

  /** Store a 2xx response under its pre-flight key only if epoch and scope are still current. */
  storeSnapshot(snapshot: EtagSnapshot, response: TransportResponse, currentTransportScope = ''): void {
    if (this.epoch !== snapshot.epoch || this.currentScope(currentTransportScope) !== snapshot.scope) {
      return
    }
    const cacheControl = headerOf(response.headers, 'cache-control')
    const etag = headerOf(response.headers, 'etag')
    if (isNoStore(cacheControl) || !isStrongEtag(etag)) {
      this.entries.delete(snapshot.key)
      return
    }
    if (this.entries.has(snapshot.key)) {
      this.entries.delete(snapshot.key)
    } else if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest !== undefined) this.entries.delete(oldest)
    }
    this.entries.set(snapshot.key, { etag, response })
  }

  snapshotScope(transportScope = ''): { scope: string; epoch: number } {
    return { scope: this.currentScope(transportScope), epoch: this.epoch }
  }

  matchesScope(captured: { scope: string; epoch: number }, currentTransportScope = ''): boolean {
    return this.epoch === captured.epoch && this.currentScope(currentTransportScope) === captured.scope
  }

  isCurrentScope(snapshot: EtagSnapshot, currentTransportScope = ''): boolean {
    return this.epoch === snapshot.epoch && this.currentScope(currentTransportScope) === snapshot.scope
  }

  deleteSnapshot(snapshot: EtagSnapshot): void {
    if (this.epoch === snapshot.epoch) {
      this.entries.delete(snapshot.key)
    }
  }

  clear(): void {
    this.epoch++
    this.entries.clear()
  }

  get size(): number {
    return this.entries.size
  }
}

function parseBodyJson(response: TransportResponse): unknown {
  if (response.json !== undefined) return response.json
  if (response.text !== undefined) return JSON.parse(response.text)
  if (response.bytes !== undefined) return JSON.parse(decodeUtf8(response.bytes))
  throw new SyntaxError('empty response body')
}

function responseHasBody(response: TransportResponse): boolean {
  if (response.json !== undefined) return true
  if (response.text !== undefined) return response.text.length > 0
  if (response.bytes !== undefined) return response.bytes.byteLength > 0
  return false
}

function cloneBody(body: Uint8Array | ArrayBuffer): Uint8Array {
  if (body instanceof Uint8Array) return new Uint8Array(body)
  return new Uint8Array(body.slice(0))
}

/**
 * Platform-neutral HTTP client backed by an injected Transport (browser fetch,
 * WeChat wx.request, or test stub). Enforces path bounds, immutable request snapshots
 * across Guard replays, idempotency headers, optional ETag/304 negotiation, and RFC 9457 error normalization.
 */
export class HttpClient {
  constructor(
    private readonly transport: Transport,
    private readonly options: HttpOptions = {},
  ) {}

  /** Build ApiClientOptions sharing this HttpClient's transport, guard coordinator, and ETag cache. */
  apiClientOptions(overrides: Partial<Omit<ApiClientOptions, 'transport'>> = {}): ApiClientOptions {
    return {
      transport: this.transport,
      client: this.options.client,
      guard: this.options.guard,
      etagCache: this.options.etagCache,
      onUnavailable: this.options.onUnavailable,
      onDenied: this.options.onDenied,
      defaultHeaders: this.options.defaultHeaders,
      ...overrides,
    }
  }

  async raw(path: string, options: RequestOptions = {}): Promise<TransportResponse> {
    if (!path.startsWith('/api/')) throw new ApiError('invalid_input')
    const method = (options.method ?? 'GET').toUpperCase()
    const write = !readMethods.has(method)
    const url = path + queryString(options.query)
    const pathname = url.split('?', 1)[0] ?? url
    const bypassChallenge = options.bypassGuardChallenge === true || pathname === guardVerifyPath

    // Freeze headers and serialized body once before any Guard suspension/replay.
    const frozenHeaders: Record<string, string> = {
      Accept: 'application/json',
    }
    if (this.options.client) {
      setHeaderCaseInsensitive(frozenHeaders, clientHeader, this.options.client)
    }
    for (const [k, v] of Object.entries(this.options.defaultHeaders?.() ?? {})) {
      setHeaderCaseInsensitive(frozenHeaders, k, v)
    }
    for (const [k, v] of Object.entries(options.headers ?? {})) {
      setHeaderCaseInsensitive(frozenHeaders, k, v)
    }
    if (options.key) setHeaderCaseInsensitive(frozenHeaders, 'Idempotency-Key', options.key)
    let frozenBody: string | Uint8Array | undefined
    if (options.bytes) {
      frozenBody = cloneBody(options.bytes)
      if (!headerOf(frozenHeaders, 'content-type')) {
        setHeaderCaseInsensitive(frozenHeaders, 'Content-Type', 'application/octet-stream')
      }
    } else if (options.body !== undefined) {
      frozenBody = JSON.stringify(options.body)
      setHeaderCaseInsensitive(frozenHeaders, 'Content-Type', 'application/json')
    }

    const timeoutMs = options.timeout ?? 20_000
    const redirect = options.redirect ?? 'error'
    const maxBytes = options.jsonMaxBytes ?? defaultJsonLimit
    const responseType = options.responseType
    const onUploadProgress = options.onUploadProgress

    const sendOnce = async (passToken?: string): Promise<TransportResponse> => {
      const headers: Record<string, string> = { ...frozenHeaders }
      if (passToken) {
        // Always replace any stale X-Guard-Pass carried by the original request.
        setHeaderCaseInsensitive(headers, guardPassHeader, passToken)
      }

      const transportScopeBefore = this.transport.getScopeKey?.() ?? ''
      const cacheScopeBefore = this.options.etagCache?.snapshotScope(transportScopeBefore)
      const canUseEtag = !write && this.options.etagCache !== undefined && !headerOf(headers, 'if-none-match')
      const etagSnapshot = canUseEtag
        ? this.options.etagCache!.prepare(method, url, headers, transportScopeBefore)
        : undefined
      if (etagSnapshot?.entry) {
        headers['If-None-Match'] = etagSnapshot.entry.etag
      }

      if (options.signal?.aborted) {
        throw new ApiError('cancelled', false)
      }
      let response: TransportResponse
      try {
        response = await this.transport({
          url,
          method,
          headers,
          body: frozenBody instanceof Uint8Array ? new Uint8Array(frozenBody) : frozenBody,
          timeoutMs,
          redirect,
          signal: options.signal,
          maxBytes,
          responseType,
          onUploadProgress,
        })
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.uncertain || !write) throw error
          if (error.code === 'network' || error.code === 'timeout' || error.code === 'cancelled') {
            throw new ApiError(error.code, true, error.status, error.operationId, error.retryAfter, error.retryAt, error.details)
          }
          throw error
        }
        if (options.signal?.aborted) throw new ApiError('cancelled', write)
        throw new ApiError('network', write)
      }

      const transportScopeAfter = this.transport.getScopeKey?.() ?? ''

      if (response.status === 304 && !write && this.options.etagCache && etagSnapshot?.entry) {
        const hydrated = this.options.etagCache.resolveNotModified(etagSnapshot, response, transportScopeAfter)
        if (hydrated) return hydrated
        // Cache was invalidated or scope switched while 304 was in flight; never deliver stale body.
        throw new ApiError('cancelled', false, 304)
      }

      if (response.status >= 200 && response.status < 300) {
        if (!write && this.options.etagCache && etagSnapshot) {
          this.options.etagCache.storeSnapshot(etagSnapshot, response, transportScopeAfter)
        }
        return response
      }

      let problem: unknown = null
      try {
        problem = parseBodyJson(response)
      } catch {
        // Non-JSON error bodies fall back to HTTP status mapping.
      }
      const apiError = buildApiError(response.status, problem, {
        write,
        retryAfterHeader: headerOf(response.headers, 'retry-after'),
      })

      const scopeStillCurrent = transportScopeBefore === transportScopeAfter
        && (!cacheScopeBefore || !this.options.etagCache || this.options.etagCache.matchesScope(cacheScopeBefore, transportScopeAfter))

      if (scopeStillCurrent) {
        if (this.options.etagCache) {
          if (apiError.denied) this.options.etagCache.clear()
          else if ((response.status === 404 || response.status === 410) && etagSnapshot) {
            this.options.etagCache.deleteSnapshot(etagSnapshot)
          }
        }
        if (response.status === 503) this.options.onUnavailable?.()
        if (apiError.denied) this.options.onDenied?.(response.status)
      } else if (apiError.denied) {
        // Stale 401/403 from a prior session/school must not surface denied=true to callers like SessionMachine.
        throw new ApiError('cancelled', write)
      }
      throw apiError
    }

    if (this.options.guard && !bypassChallenge) {
      return this.options.guard.execute((passToken) => sendOnce(passToken), {
        signal: options.signal,
        category: guardCategoryForRequest(url, method) ?? null,
      })
    }
    return sendOnce(undefined)
  }

  /** Send a request and validate the JSON response against a typed parser. */
  async json<T>(path: string, validate: Validator<T>, options: RequestOptions = {}): Promise<T> {
    const write = !readMethods.has((options.method ?? 'GET').toUpperCase())
    let response: TransportResponse
    try {
      response = await this.raw(path, options)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'capacity_exceeded' && (error.status === undefined || error.status < 400)) {
        throw new ApiError(write ? 'write_response_unrecognized' : 'incompatible', write, error.status)
      }
      throw error
    }
    let value: unknown
    try {
      value = parseBodyJson(response)
    } catch {
      throw new ApiError(write ? 'write_response_unrecognized' : 'incompatible', write, response.status)
    }
    try {
      return validate(value)
    } catch {
      throw new ApiError(write ? 'write_response_unrecognized' : 'incompatible', write, response.status)
    }
  }
}

export interface ApiClientOptions {
  transport: Transport
  /** Optional client identifier attached as X-StuHelper-Client on every request. */
  client?: ClientIdentifier
  baseUrl?: string
  guard?: GuardChallengeCoordinator
  etagCache?: EtagMemoryCache
  onUnavailable?: () => void
  onDenied?: (status: number) => void
  defaultHeaders?: () => Record<string, string>
  timeoutMs?: number
  maxBytes?: number
  querySerializer?: ClientOptions['querySerializer']
}

type ParseAsMode = 'json' | 'text' | 'blob' | 'arrayBuffer' | 'stream'

function normalizeRelativeApiUrl(rawUrl: string): string {
  if (rawUrl.startsWith('/')) return rawUrl
  const schemeIdx = rawUrl.indexOf('://')
  if (schemeIdx >= 0) {
    const slashIdx = rawUrl.indexOf('/', schemeIdx + 3)
    return slashIdx >= 0 ? rawUrl.slice(slashIdx) : '/'
  }
  return rawUrl
}

const canonicalHeaderNames: Record<string, string> = {
  accept: 'Accept',
  'accept-language': 'Accept-Language',
  authorization: 'Authorization',
  'content-type': 'Content-Type',
  cookie: 'Cookie',
  'idempotency-key': 'Idempotency-Key',
  'if-none-match': 'If-None-Match',
  'x-csrf-token': 'X-CSRF-Token',
  'x-guard-pass': 'X-Guard-Pass',
  'x-review-text-encoding': 'X-Review-Text-Encoding',
  'x-stuhelper-client': 'X-StuHelper-Client',
}

function canonicalHeaderName(key: string): string {
  return canonicalHeaderNames[key.toLowerCase()] ?? key
}

class FallbackHeaders {
  private readonly map = new Map<string, string>()
  constructor(init?: HeadersInit | Record<string, string>) {
    if (!init) return
    // Check Array.isArray BEFORE forEach, because Arrays also define .forEach().
    if (Array.isArray(init)) {
      for (const pair of init) {
        if (Array.isArray(pair) && pair.length === 2) {
          this.append(String(pair[0]), String(pair[1]))
        }
      }
    } else if (init instanceof FallbackHeaders || typeof (init as Headers).forEach === 'function') {
      (init as Headers).forEach((v, k) => this.set(k, v))
    } else {
      for (const [k, v] of Object.entries(init)) this.set(k, v)
    }
  }
  get(name: string): string | null { return this.map.get(name.toLowerCase()) ?? null }
  has(name: string): boolean { return this.map.has(name.toLowerCase()) }
  set(name: string, value: string): void { this.map.set(name.toLowerCase(), String(value)) }
  append(name: string, value: string): void {
    const key = name.toLowerCase()
    const existing = this.map.get(key)
    this.map.set(key, existing !== undefined ? `${existing}, ${String(value)}` : String(value))
  }
  delete(name: string): void { this.map.delete(name.toLowerCase()) }
  entries() { return this.map.entries() }
  forEach(cb: (value: string, key: string) => void): void { this.map.forEach((v, k) => cb(v, k)) }
  [Symbol.iterator]() { return this.map.entries() }
}

function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return value instanceof ArrayBuffer || Object.prototype.toString.call(value) === '[object ArrayBuffer]'
}

function isBlobLike(value: unknown): value is Blob {
  if (!value || typeof value !== 'object') return false
  const BlobCtor = (globalThis as { Blob?: typeof Blob }).Blob
  if (typeof BlobCtor === 'function' && value instanceof BlobCtor) return true
  const tag = Object.prototype.toString.call(value)
  return (
    (tag === '[object Blob]' || tag === '[object File]') &&
    typeof (value as Blob).slice === 'function' &&
    typeof (value as Blob).arrayBuffer === 'function'
  )
}

function normalizeFormValue(value: unknown, filename?: string): unknown {
  if (filename === undefined) return value
  const FileCtor = (globalThis as { File?: typeof File }).File
  if (isBlobLike(value)) {
    if (typeof FileCtor === 'function') {
      return new FileCtor([value], filename, { type: value.type })
    }
    // Create a genuine native Blob clone (including cross-realm iframe Blobs) so WebIDL BodyInit (native Request) preserves binary bytes without mutating input.
    const clone = value.slice(0, value.size, value.type)
    Object.defineProperty(clone, 'name', { value: filename, enumerable: true, configurable: true })
    return clone
  }
  if (value && typeof value === 'object') {
    return new Proxy(value, {
      get(target, prop) {
        if (prop === 'name') return filename
        const member = Reflect.get(target, prop, target)
        return typeof member === 'function' ? member.bind(target) : member
      },
    })
  }
  return String(value)
}

class FallbackFormData {
  private readonly list: Array<[string, unknown]> = []
  append(name: string, value: unknown, filename?: string): void {
    this.list.push([String(name), normalizeFormValue(value, filename)])
  }
  set(name: string, value: unknown, filename?: string): void {
    const key = String(name)
    const normalized = normalizeFormValue(value, filename)
    let replaced = false
    for (let i = 0; i < this.list.length; ) {
      if (this.list[i]![0] === key) {
        if (!replaced) {
          this.list[i] = [key, normalized]
          replaced = true
          i++
        } else {
          this.list.splice(i, 1)
        }
      } else {
        i++
      }
    }
    if (!replaced) this.list.push([key, normalized])
  }
  get(name: string): unknown {
    const key = String(name)
    return this.list.find(([k]) => k === key)?.[1] ?? null
  }
  getAll(name: string): unknown[] {
    const key = String(name)
    return this.list.filter(([k]) => k === key).map(([, v]) => v)
  }
  has(name: string): boolean {
    const key = String(name)
    return this.list.some(([k]) => k === key)
  }
  delete(name: string): void {
    const key = String(name)
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i]![0] === key) this.list.splice(i, 1)
    }
  }
  *entries(): IterableIterator<[string, unknown]> {
    for (const entry of this.list) yield [entry[0], entry[1]]
  }
  forEach(cb: (value: unknown, key: string) => void): void {
    for (const [key, value] of this.list) cb(value, key)
  }
  [Symbol.iterator]() { return this.entries() }
}

class FallbackRequest {
  readonly url: string
  readonly method: string
  readonly headers: Headers
  readonly body: unknown
  readonly signal: AbortSignal
  constructor(input: string | FallbackRequest, init: RequestInit = {}) {
    if (typeof input === 'string') {
      this.url = input
      this.method = (init.method ?? 'GET').toUpperCase()
      this.headers = new FallbackHeaders(init.headers) as unknown as Headers
      this.body = init.body ?? null
      this.signal = init.signal ?? new AbortController().signal
    } else {
      this.url = input.url
      this.method = (init.method ?? input.method).toUpperCase()
      this.headers = new FallbackHeaders(init.headers ?? input.headers) as unknown as Headers
      this.body = init.body !== undefined ? init.body : input.body
      this.signal = init.signal ?? input.signal
    }
  }
  async text(): Promise<string> {
    if (this.body === null || this.body === undefined) return ''
    if (typeof this.body === 'string') return this.body
    if (isArrayBuffer(this.body)) return decodeUtf8(new Uint8Array(this.body))
    if (ArrayBuffer.isView(this.body)) {
      return decodeUtf8(new Uint8Array(this.body.buffer, this.body.byteOffset, this.body.byteLength))
    }
    if (typeof (this.body as Blob).text === 'function') {
      return (this.body as Blob).text()
    }
    throw new ApiError('invalid_input')
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    if (this.body === null || this.body === undefined) return new ArrayBuffer(0)
    if (isArrayBuffer(this.body)) return this.body.slice(0)
    if (ArrayBuffer.isView(this.body)) {
      const view = new Uint8Array(this.body.buffer, this.body.byteOffset, this.body.byteLength)
      return new Uint8Array(view).buffer
    }
    if (typeof this.body === 'string') return encodeUtf8(this.body).buffer
    if (typeof (this.body as Blob).arrayBuffer === 'function') {
      return (this.body as Blob).arrayBuffer()
    }
    throw new ApiError('invalid_input')
  }
}

class FallbackResponse {
  readonly status: number
  readonly ok: boolean
  readonly headers: Headers
  private readonly rawBody: Uint8Array | string | null
  constructor(body: Uint8Array | string | null, init: { status: number; headers: Record<string, string> }) {
    this.status = init.status
    this.ok = init.status >= 200 && init.status < 300
    this.headers = new FallbackHeaders(init.headers) as unknown as Headers
    this.rawBody = body
  }
  private toBytes(): Uint8Array<ArrayBuffer> {
    if (this.rawBody === null) return new Uint8Array(0)
    if (this.rawBody instanceof Uint8Array) return new Uint8Array(this.rawBody)
    return encodeUtf8(this.rawBody)
  }
  get body(): ReadableStream<Uint8Array> | null {
    const StreamCtor = (globalThis as { ReadableStream?: typeof ReadableStream }).ReadableStream
    if (typeof StreamCtor !== 'function') return null
    const bytes = this.toBytes()
    return new StreamCtor<Uint8Array>({
      start(controller) {
        if (bytes.byteLength > 0) controller.enqueue(bytes)
        controller.close()
      },
    })
  }
  async text(): Promise<string> {
    if (this.rawBody === null) return ''
    return typeof this.rawBody === 'string' ? this.rawBody : decodeUtf8(this.rawBody)
  }
  async json(): Promise<unknown> {
    return JSON.parse(await this.text())
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    return this.toBytes().buffer
  }
  async blob(): Promise<Blob> {
    const BlobCtor = (globalThis as { Blob?: typeof Blob }).Blob
    if (typeof BlobCtor !== 'function') {
      throw new ApiError('incompatible')
    }
    return new BlobCtor([this.toBytes()], { type: this.headers.get('content-type') ?? '' })
  }
}

function ensureOpenApiFetchGlobals(): void {
  const g = globalThis as Record<string, unknown>
  if (typeof g.Headers !== 'function') g.Headers = FallbackHeaders
  if (typeof g.FormData !== 'function') g.FormData = FallbackFormData
}

function resolveRequestCtor(): typeof Request {
  const ctor = (globalThis as { Request?: typeof Request }).Request
  return typeof ctor === 'function' ? ctor : (FallbackRequest as unknown as typeof Request)
}

const emptyBodyOkResponses = /* @__PURE__ */ new WeakSet<Response>()

function responseFromTransport(res: TransportResponse, allowEmptyBody = false): Response {
  const emptyBody = allowEmptyBody || res.status === 204 || res.status === 205 || res.status === 304
  const headersObj: Record<string, string> = { ...res.headers }
  const ResponseCtor = (globalThis as { Response?: typeof Response }).Response
  const HeadersCtor = (globalThis as { Headers?: typeof Headers }).Headers

  let rawBody: Uint8Array<ArrayBuffer> | string | null = null
  if (!emptyBody) {
    // Prefer exact raw bytes first so binary payloads are never corrupted by UTF-8 decoding.
    if (res.bytes !== undefined) {
      rawBody = new Uint8Array(res.bytes)
    } else if (res.text !== undefined) {
      rawBody = res.text
    } else if (res.json !== undefined) {
      rawBody = JSON.stringify(res.json)
      if (!headerOf(headersObj, 'content-type')) headersObj['content-type'] = 'application/json'
    }
  }

  const response = (typeof ResponseCtor === 'function' && typeof HeadersCtor === 'function')
    ? new ResponseCtor(rawBody, { status: res.status, headers: new HeadersCtor(headersObj) })
    : (new FallbackResponse(rawBody, { status: res.status, headers: headersObj }) as unknown as Response)
  if (allowEmptyBody && res.status >= 200 && res.status < 300) {
    emptyBodyOkResponses.add(response)
  }
  return response
}

/**
 * Create a Fetch-compatible function backed by a StuHelper Transport, wiring
 * immutable request snapshots, Guard 403 challenge_required suspend/replay,
 * scope-safe ETag/304 negotiation, binary preservation, and uncertain-write normalization.
 */
export function createTransportFetch(
  options: ApiClientOptions,
  parseAsByRequest?: WeakMap<Request, ParseAsMode>,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const url = normalizeRelativeApiUrl(request.url)
    const pathname = url.split('?', 1)[0] ?? url
    if (!pathname.startsWith('/api/')) throw new ApiError('invalid_input')
    const method = request.method.toUpperCase()
    const write = !readMethods.has(method)
    const bypassChallenge = pathname === guardVerifyPath

    // Freeze request headers and body once before any Guard suspension/replay.
    const frozenHeaders: Record<string, string> = {}
    if (options.client) {
      setHeaderCaseInsensitive(frozenHeaders, clientHeader, options.client)
    }
    for (const [k, v] of Object.entries(options.defaultHeaders?.() ?? {})) {
      setHeaderCaseInsensitive(frozenHeaders, k, v)
    }
    request.headers.forEach((value, key) => {
      setHeaderCaseInsensitive(frozenHeaders, canonicalHeaderName(key), value)
    })

    let frozenBody: string | Uint8Array | undefined
    if (write && request.body !== null) {
      const contentType = headerOf(frozenHeaders, 'content-type') ?? ''
      if (contentType.includes('application/json') || contentType.startsWith('text/')) {
        frozenBody = await request.text()
      } else {
        frozenBody = new Uint8Array(await request.arrayBuffer())
      }
    }

    const parseAs = parseAsByRequest?.get(request) ?? 'json'
    const accept = headerOf(frozenHeaders, 'accept') ?? ''
    const wantsBinary = parseAs === 'arrayBuffer'
      || parseAs === 'blob'
      || parseAs === 'stream'
      || (accept !== '' && !accept.includes('json') && !accept.includes('text/') && !accept.includes('*/*'))

    const executeAttempt = async (passToken?: string): Promise<Response> => {
      const headers: Record<string, string> = { ...frozenHeaders }
      if (passToken) {
        // Always override any stale X-Guard-Pass carried by the original request.
        setHeaderCaseInsensitive(headers, guardPassHeader, passToken)
      }
      const transportScopeBefore = options.transport.getScopeKey?.() ?? ''
      const cacheScopeBefore = options.etagCache?.snapshotScope(transportScopeBefore)
      const canUseEtag = !write && options.etagCache !== undefined && !headerOf(headers, 'if-none-match')
      const etagSnapshot = canUseEtag
        ? options.etagCache!.prepare(method, url, headers, transportScopeBefore)
        : undefined
      if (etagSnapshot?.entry) {
        headers['If-None-Match'] = etagSnapshot.entry.etag
      }

      if (request.signal.aborted) {
        throw new ApiError('cancelled', false)
      }
      let raw: TransportResponse
      try {
        raw = await options.transport({
          url,
          method,
          headers,
          body: frozenBody instanceof Uint8Array ? new Uint8Array(frozenBody) : frozenBody,
          timeoutMs: options.timeoutMs ?? 20_000,
          redirect: 'error',
          signal: request.signal,
          maxBytes: options.maxBytes ?? defaultJsonLimit,
          responseType: wantsBinary ? 'arraybuffer' : 'text',
        })
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.code === 'capacity_exceeded' && (error.status === undefined || error.status < 400)) {
            throw new ApiError(write ? 'write_response_unrecognized' : 'incompatible', write, error.status)
          }
          if (error.uncertain || !write) throw error
          if (error.code === 'network' || error.code === 'timeout' || error.code === 'cancelled') {
            throw new ApiError(error.code, true, error.status, error.operationId, error.retryAfter, error.retryAt, error.details)
          }
          throw error
        }
        if (request.signal.aborted) throw new ApiError('cancelled', write)
        throw new ApiError('network', write)
      }

      const transportScopeAfter = options.transport.getScopeKey?.() ?? ''

      if (raw.status === 304 && !write && options.etagCache && etagSnapshot?.entry) {
        const hydrated = options.etagCache.resolveNotModified(etagSnapshot, raw, transportScopeAfter)
        if (hydrated) return responseFromTransport(hydrated, method === 'HEAD')
        throw new ApiError('cancelled', false, 304)
      }

      if (raw.status >= 200 && raw.status < 300) {
        const contentLength = headerOf(raw.headers, 'content-length')
        const emptyNoBody = method === 'HEAD' || raw.status === 204 || raw.status === 205 || contentLength === '0'
        if (!emptyNoBody && parseAs === 'json' && responseHasBody(raw)) {
          // Validate JSON syntax for every response openapi-fetch will parse as JSON (regardless of MIME),
          // so malformed/HTML 2xx write responses surface ApiError(..., uncertain: true) instead of raw SyntaxError.
          try {
            parseBodyJson(raw)
          } catch {
            throw new ApiError(write ? 'write_response_unrecognized' : 'incompatible', write, raw.status)
          }
        }
        if (!write && options.etagCache && etagSnapshot) {
          options.etagCache.storeSnapshot(etagSnapshot, raw, transportScopeAfter)
        }
        return responseFromTransport(raw, method === 'HEAD')
      }

      let problem: unknown = null
      try {
        problem = parseBodyJson(raw)
      } catch {
        // Non-JSON problem payload.
      }
      const apiError = buildApiError(raw.status, problem, {
        write,
        retryAfterHeader: headerOf(raw.headers, 'retry-after'),
      })

      if (apiError.isChallengeRequired && options.guard && !bypassChallenge) {
        throw apiError
      }

      const scopeStillCurrent = transportScopeBefore === transportScopeAfter
        && (!cacheScopeBefore || !options.etagCache || options.etagCache.matchesScope(cacheScopeBefore, transportScopeAfter))

      if (scopeStillCurrent) {
        if (options.etagCache) {
          if (apiError.denied) options.etagCache.clear()
          else if ((raw.status === 404 || raw.status === 410) && etagSnapshot) {
            options.etagCache.deleteSnapshot(etagSnapshot)
          }
        }
        if (raw.status === 503) options.onUnavailable?.()
        if (apiError.denied) options.onDenied?.(raw.status)
      } else if (apiError.denied) {
        throw new ApiError('cancelled', write)
      }
      return responseFromTransport(raw)
    }

    if (options.guard && !bypassChallenge) {
      return options.guard.execute((passToken) => executeAttempt(passToken), {
        signal: request.signal,
        category: guardCategoryForRequest(url, method) ?? null,
      })
    }
    return executeAttempt(undefined)
  }
}

/**
 * Create a strongly typed openapi-fetch client over a StuHelper Transport.
 * Works identically across browser, Node, and Vitest/MSW environments without
 * coupling to browser globals.
 */
export function createApiClient<Paths extends object>(options: ApiClientOptions): Client<Paths> {
  ensureOpenApiFetchGlobals()
  const parseAsByRequest = new WeakMap<Request, ParseAsMode>()
  const client = createClient<Paths>({
    baseUrl: options.baseUrl ?? 'https://stuhelper.invalid',
    Request: resolveRequestCtor(),
    fetch: createTransportFetch(options, parseAsByRequest),
    querySerializer: options.querySerializer,
  })
  const parseAsTracker: Middleware = {
    onRequest({ request, options: reqOptions }) {
      const mode = (reqOptions as { parseAs?: ParseAsMode } | undefined)?.parseAs ?? 'json'
      parseAsByRequest.set(request, mode)
      return request
    },
  }
  const origUse = client.use.bind(client)
  origUse(parseAsTracker)

  // Keep parseAsTracker last even when callers add client-level or per-call onRequest middlewares
  // that return a replacement Request instance.
  client.use = (...middlewares: Middleware[]) => {
    client.eject(parseAsTracker)
    origUse(...middlewares, parseAsTracker)
  }

  const tagHeadResult = async (promise: Promise<unknown>, isHead: boolean): Promise<unknown> => {
    const result = await promise
    if (isHead && result && typeof result === 'object') {
      const response = (result as { response?: Response }).response
      if (response?.ok) emptyBodyOkResponses.add(response)
    }
    return result
  }

  const mutableClient = client as unknown as Record<string, unknown>
  for (const methodName of ['GET', 'PUT', 'POST', 'DELETE', 'OPTIONS', 'HEAD', 'PATCH', 'TRACE'] as const) {
    const original = mutableClient[methodName] as ((url: unknown, init?: Record<string, unknown>) => Promise<unknown>) | undefined
    if (typeof original !== 'function') continue
    const isHead = methodName === 'HEAD'
    mutableClient[methodName] = (url: unknown, init?: Record<string, unknown>) => {
      const nextInit = init && Array.isArray(init.middleware) && init.middleware.length > 0
        ? { ...init, middleware: [...init.middleware, parseAsTracker] }
        : init
      const promise = original(url, nextInit)
      return isHead ? tagHeadResult(promise, true) : promise
    }
  }
  const origRequest = mutableClient.request as ((method: unknown, url: unknown, init?: Record<string, unknown>) => Promise<unknown>) | undefined
  if (typeof origRequest === 'function') {
    mutableClient.request = (method: unknown, url: unknown, init?: Record<string, unknown>) => {
      const nextInit = init && Array.isArray(init.middleware) && init.middleware.length > 0
        ? { ...init, middleware: [...init.middleware, parseAsTracker] }
        : init
      const promise = origRequest(method, url, nextInit)
      return typeof method === 'string' && method.toUpperCase() === 'HEAD'
        ? tagHeadResult(promise, true)
        : promise
    }
  }
  return client
}

/**
 * Unwrap an openapi-fetch response, throwing a normalized RFC 9457 ApiError on failure.
 */
export function unwrapApiResponse<TData>(
  result: { data?: TData; error?: unknown; response: Response },
  options: { write?: boolean } = {},
): TData {
  if (result.response.ok && result.data !== undefined) {
    return result.data
  }
  if (
    result.response.ok
    && (result.response.status === 204 || result.response.status === 205 || emptyBodyOkResponses.has(result.response))
  ) {
    return undefined as TData
  }
  let errBody: unknown = result.error
  if (typeof errBody === 'string' && errBody.trim().startsWith('{')) {
    try {
      errBody = JSON.parse(errBody)
    } catch {
      // Leave raw string if not JSON.
    }
  }
  throw buildApiError(result.response.status, errBody, {
    write: options.write,
    retryAfterHeader: result.response.headers.get('retry-after') ?? undefined,
  })
}

/**
 * Unwrap an openapi-fetch response and validate its decoded JSON payload.
 */
export function unwrapValidated<T>(
  result: { data?: unknown; error?: unknown; response: Response },
  validate: Validator<T>,
  options: { write?: boolean } = {},
): T {
  const data = unwrapApiResponse(result, options)
  try {
    return validate(data)
  } catch {
    throw new ApiError(options.write ? 'write_response_unrecognized' : 'incompatible', options.write === true, result.response.status)
  }
}
