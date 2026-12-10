import { ApiError } from './errors.js'
import { createProfilesDomain, fetchCurrentProfile, putCurrentProfile } from './domains/profiles.js'
import {
  createSessionDomain,
  deleteWechatMiniProgramBinding,
  fetchAuthConsent,
  fetchAuthSession,
  postAcceptAuthConsent,
  postSignOut,
  postWechatMiniProgramExchange,
  postWechatMiniProgramLogin,
} from './domains/session.js'
import { unwrapValidated, type HttpClient } from './transport/index.js'

export type SessionState = 'loading' | 'guest' | 'consent' | 'member' | 'error'
export type LegalDocumentId = 'terms' | 'privacy'

export interface Profile {
  id: string
  nickname: string
  avatar_url?: string | null
  bio?: string
  revision: number
  [key: string]: unknown
}

export interface ProfileUpdate {
  nickname?: string
  bio?: string
  revision: number
  [key: string]: unknown
}

export interface MinimalSession {
  authenticated: true
  consent_required: true
  csrf_token?: string
  expires_at: string
}

export interface FullSession {
  authenticated: true
  consent_required?: false
  csrf_token?: string
  expires_at: string
  profile: Profile
  [key: string]: unknown
}

export type SessionResponse = MinimalSession | FullSession

export interface LegalConsentDocument {
  document_id: LegalDocumentId
  version: string
  digest: string
  url: string
  required: boolean
  accepted?: boolean
  accepted_at?: string | null
  receipt_id?: string | null
}

export interface LegalConsentStatus {
  required: boolean
  documents: {
    terms: LegalConsentDocument
    privacy: LegalConsentDocument
  }
}

export interface WechatLoginAuthenticated {
  status: 'authenticated'
  access_token: string
  expires_at: string
  consent_required: boolean
}

export interface WechatLoginBindRequired {
  status: 'bind_required'
  bind_token: string
  bind_url: string
  expires_at: string
}

export type WechatLoginResult = WechatLoginAuthenticated | WechatLoginBindRequired

export interface WechatExchangeResult {
  access_token: string
  expires_at: string
  consent_required: boolean
}

export interface SignOutResult {
  signed_out: true
  upstream_ended: boolean
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0

export function parseProfile(value: unknown): Profile {
  if (!isObj(value) || !isStr(value.id) || typeof value.nickname !== 'string' || typeof value.revision !== 'number') {
    throw new ApiError('incompatible')
  }
  return value as Profile
}

export function parseSessionResponse(value: unknown): SessionResponse {
  if (!isObj(value) || value.authenticated !== true || !isStr(value.expires_at)) {
    throw new ApiError('incompatible')
  }
  if (value.consent_required === true) {
    return value as unknown as MinimalSession
  }
  parseProfile(value.profile)
  return value as unknown as FullSession
}

function parseConsentDoc(value: unknown, expectedId: LegalDocumentId): LegalConsentDocument {
  if (
    !isObj(value)
    || !isStr(value.version)
    || !isStr(value.digest)
    || !isStr(value.url)
    || typeof value.required !== 'boolean'
  ) {
    throw new ApiError('incompatible')
  }
  return { ...(value as unknown as LegalConsentDocument), document_id: expectedId }
}

export function parseLegalConsentStatus(value: unknown): LegalConsentStatus {
  if (!isObj(value) || typeof value.required !== 'boolean' || !isObj(value.documents)) {
    throw new ApiError('incompatible')
  }
  return {
    required: value.required,
    documents: {
      terms: parseConsentDoc(value.documents.terms, 'terms'),
      privacy: parseConsentDoc(value.documents.privacy, 'privacy'),
    },
  }
}

export function parseWechatLoginResult(value: unknown): WechatLoginResult {
  if (!isObj(value) || !isStr(value.status) || !isStr(value.expires_at)) {
    throw new ApiError('incompatible')
  }
  if (value.status === 'authenticated') {
    if (!isStr(value.access_token) || typeof value.consent_required !== 'boolean') {
      throw new ApiError('incompatible')
    }
    return value as unknown as WechatLoginAuthenticated
  }
  if (value.status === 'bind_required') {
    if (!isStr(value.bind_token) || !isStr(value.bind_url)) {
      throw new ApiError('incompatible')
    }
    return value as unknown as WechatLoginBindRequired
  }
  throw new ApiError('incompatible')
}

export function parseWechatExchangeResult(value: unknown): WechatExchangeResult {
  if (!isObj(value) || !isStr(value.access_token) || !isStr(value.expires_at) || typeof value.consent_required !== 'boolean') {
    throw new ApiError('incompatible')
  }
  return value as unknown as WechatExchangeResult
}

export function parseSignOutResult(value: unknown): SignOutResult {
  if (!isObj(value) || value.signed_out !== true) throw new ApiError('incompatible')
  return { signed_out: true, upstream_ended: value.upstream_ended === true }
}

export class SessionApi {
  private readonly sessionClient: ReturnType<typeof createSessionDomain>
  private readonly authWriteClient: ReturnType<typeof createSessionDomain>
  private readonly profilesClient: ReturnType<typeof createProfilesDomain>['client']

  constructor(http: HttpClient) {
    this.sessionClient = createSessionDomain(http.apiClientOptions({ timeoutMs: 10_000 }))
    this.authWriteClient = createSessionDomain(http.apiClientOptions({ timeoutMs: 15_000 }))
    this.profilesClient = createProfilesDomain(http.apiClientOptions({ timeoutMs: 10_000 })).client
  }

  async getSession(signal?: AbortSignal) {
    return unwrapValidated(await fetchAuthSession(this.sessionClient, signal), parseSessionResponse)
  }

  async consentStatus(signal?: AbortSignal) {
    return unwrapValidated(await fetchAuthConsent(this.sessionClient, signal), parseLegalConsentStatus)
  }

  async acceptDocument(document_id: LegalDocumentId, doc: Pick<LegalConsentDocument, 'version' | 'digest'>) {
    return unwrapValidated(
      await postAcceptAuthConsent(this.authWriteClient, { document_id, accepted: true, version: doc.version, digest: doc.digest }),
      parseLegalConsentStatus,
      { write: true },
    )
  }

  async signOut(all: boolean) {
    return unwrapValidated(await postSignOut(this.sessionClient, all), parseSignOutResult, { write: true })
  }

  async currentProfile(signal?: AbortSignal) {
    return unwrapValidated(await fetchCurrentProfile(this.profilesClient, signal), parseProfile)
  }

  async saveProfile(body: ProfileUpdate, key: string) {
    return unwrapValidated(await putCurrentProfile(this.profilesClient, body as unknown as Record<string, unknown>, key), parseProfile, { write: true })
  }

  /** Step 1 of WeChat Mini Program sign-in: exchange `wx.login()` code on the backend. */
  async wechatMiniProgramLogin(code: string) {
    return unwrapValidated(await postWechatMiniProgramLogin(this.authWriteClient, code), parseWechatLoginResult, { write: true })
  }

  /** Step 2 after `<web-view>` explicit Casdoor binding: atomically exchange one-time code for Bearer session. */
  async wechatMiniProgramExchange(bind_token: string, exchange_code: string) {
    return unwrapValidated(await postWechatMiniProgramExchange(this.authWriteClient, bind_token, exchange_code), parseWechatExchangeResult, { write: true })
  }

  /** Unbind the current account's WeChat Mini Program identity with an idempotency key. */
  async unbindWechatMiniProgram(key: string) {
    return unwrapValidated(await deleteWechatMiniProgramBinding(this.authWriteClient, key), (v) => {
      if (!isObj(v)) throw new ApiError('incompatible')
      return v
    }, { write: true })
  }
}

export interface SessionSnapshot {
  state: SessionState
  unavailable: boolean
  session: FullSession | null
}

export interface SessionMachineOptions {
  onClearAccountData?: () => void
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

/**
 * Framework-neutral session state machine satisfying SESSION-AVAILABILITY-01/02:
 * - Concurrent checks share one in-flight request.
 * - Transient 503/network/timeout failures back off 1s -> 2s -> 4s -> 8s max while keeping mounted state.
 * - 401/403 clears private account state immediately.
 */
export class SessionMachine {
  private snapshot: SessionSnapshot = { state: 'loading', unavailable: false, session: null }
  private pending?: Promise<void>
  private retryAt = 0
  private failures = 0
  private generation = 0
  private readonly listeners = new Set<(snap: SessionSnapshot) => void>()
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number

  constructor(
    readonly api: SessionApi,
    private readonly options: SessionMachineOptions = {},
  ) {
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    this.now = options.now ?? (() => Date.now())
  }

  get state(): SessionSnapshot {
    return this.snapshot
  }

  subscribe(listener: (snap: SessionSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(next: SessionSnapshot) {
    this.snapshot = next
    for (const listener of this.listeners) listener(next)
  }

  private async load() {
    const current = this.generation
    const wait = this.retryAt - this.now()
    if (wait > 0) await this.sleep(wait)
    if (current !== this.generation) return
    try {
      const value = await this.api.getSession()
      if (current !== this.generation) return
      if (value.consent_required) {
        if (this.snapshot.session) this.clearAccountData()
        this.emit({ state: 'consent', unavailable: false, session: null })
      } else {
        if (this.snapshot.session && this.snapshot.session.profile.id !== value.profile.id) {
          this.clearAccountData()
        }
        this.emit({ state: 'member', unavailable: false, session: value })
      }
      this.failures = 0
      this.retryAt = 0
    } catch (error) {
      if (current !== this.generation) return
      if (error instanceof ApiError && error.code === 'cancelled') return
      if (error instanceof ApiError && error.denied) {
        this.invalidate()
      } else {
        const nextState: SessionState = this.snapshot.state === 'consent'
          ? 'consent'
          : (this.snapshot.session ? 'member' : 'error')
        this.emit({ ...this.snapshot, state: nextState, unavailable: true })
        if (error instanceof ApiError && (error.status === 503 || error.code === 'network' || error.code === 'timeout')) {
          this.failures = Math.min(this.failures + 1, 4)
          this.retryAt = this.now() + Math.min(1000 * 2 ** (this.failures - 1), 8000)
        }
      }
    }
  }

  reload(): Promise<void> {
    if (this.pending) return this.pending
    const request = this.load().finally(() => {
      if (this.pending === request) this.pending = undefined
    })
    this.pending = request
    return request
  }

  revalidate(serviceUnavailable = false) {
    if ((this.snapshot.state === 'member' || this.snapshot.state === 'consent') && (!serviceUnavailable || !this.snapshot.unavailable)) {
      void this.reload()
    }
  }

  clearAccountData() {
    this.generation++
    this.options.onClearAccountData?.()
  }

  invalidate() {
    this.clearAccountData()
    this.pending = undefined
    this.failures = 0
    this.retryAt = 0
    this.emit({ state: 'guest', unavailable: false, session: null })
  }
}
