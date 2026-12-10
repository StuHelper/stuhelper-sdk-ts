import { ApiError, isChallengeRequiredError, type GuardChallenge } from './errors.js'
import { guardPassReceiptSchema, guardVerifyRequestSchema, parseWith, type GuardPassReceipt, type GuardVerifyInput } from './validators.js'

export type ChallengeClientType = 'web' | 'wechat_miniprogram'

export interface ChallengeProof {
  ticket: string
  randstr?: string
  clientType?: ChallengeClientType
}

/**
 * Host-supplied challenge UI handler (e.g. Web Tencent Captcha widget or WeChat Mini Program
 * captcha component). Return null or throw to signal cancellation.
 */
export type ChallengeHandler = (
  challenge: GuardChallenge,
  signal?: AbortSignal,
) => Promise<ChallengeProof | null>

export type ChallengeVerifier = (
  input: GuardVerifyInput,
  signal?: AbortSignal,
) => Promise<GuardPassReceipt>

export interface GuardCoordinatorOptions {
  /** Opens a single interactive verification prompt for the host. */
  onChallenge: ChallengeHandler
  /** Calls POST /api/v1/guard/challenges/verify to exchange captcha proof for a guard pass. */
  verifyChallenge: ChallengeVerifier
  /** Optional callback whenever a fresh pass is issued (e.g. persist or audit metrics). */
  onPassIssued?: (receipt: GuardPassReceipt) => void
  /** Maximum concurrent suspended requests queued behind active challenges (default 32). */
  maxQueueSize?: number
  /** Maximum total wait duration (including modal queue wait) before timing out (default 120s). */
  maxWaitMs?: number
  /** Maximum automatic replays when the server rejects the same pass token (default 1). */
  maxReplayAttempts?: number
  /** Maximum total challenge cycles allowed for a single logical request (default 4). */
  maxChallengesPerCall?: number
  /** Custom clock for deterministic tests. */
  now?: () => number
}

interface PassSlot {
  token: string
  category: string
  levelRank: number
  expiresAtMs: number
  remainingQuota: number
}

interface ActiveChallenge {
  generation: number
  category: string
  levelRank: number
  promise: Promise<PassSlot>
  waiters: Set<symbol>
  controller: AbortController
  cancel: (reason: ApiError) => void
}

interface ModalWaiter {
  grant: () => void
  reject: (error: ApiError) => void
}

export const defaultGuardQueueLimit = 32
export const defaultGuardMaxWaitMs = 120_000
export const guardPassHeader = 'X-Guard-Pass'

export type GuardQueryValue = string | number | boolean | undefined | null | readonly string[]
export type GuardQuery = Record<string, GuardQueryValue>

function extractQueryParam(path: string, key: string): string {
  const qIndex = path.indexOf('?')
  if (qIndex < 0) return ''
  const raw = path.slice(qIndex + 1).split('#', 1)[0] ?? ''
  if (!raw) return ''
  for (const part of raw.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const rawKey = eq >= 0 ? part.slice(0, eq) : part
    let decodedKey: string
    try {
      decodedKey = decodeURIComponent(rawKey.replace(/\+/g, ' '))
    } catch {
      continue
    }
    if (decodedKey !== key) continue
    const rawVal = eq >= 0 ? part.slice(eq + 1) : ''
    try {
      return decodeURIComponent(rawVal.replace(/\+/g, ' '))
    } catch {
      return rawVal
    }
  }
  return ''
}

function queryKind(path: string, query?: GuardQuery): string {
  if (query && typeof query.kind === 'string') return query.kind
  return extractQueryParam(path, 'kind')
}

/**
 * Resolve the backend Guard reading category from route, HTTP method, and query/path variants
 * (aligned with backend contractroutes/providers.json).
 * Returns `undefined` for endpoints not subject to Guard reading challenges (auth, notifications,
 * verification, favorites, profiles, system, legal, guard verify, and business writes).
 */
export function guardCategoryForRequest(path: string, method = 'GET', query?: GuardQuery): string | undefined {
  const pathname = path.split('?', 1)[0]?.split('#', 1)[0] ?? path
  const upper = method.toUpperCase()
  const isRead = upper === 'GET' || upper === 'HEAD'

  if (upper === 'POST') {
    if (pathname === '/api/v1/media/archives/manifest') return 'resource.meta'
    if (pathname === '/api/v1/media/archives/content') return 'resource.download'
    return undefined
  }
  if (!isRead) return undefined

  // Catalog & Teacher routes
  if (
    pathname === '/api/v1/catalog/directory'
    || pathname === '/api/v1/catalog/filter-options'
    || pathname === '/api/v1/catalog/objects'
  ) {
    if (upper === 'GET') {
      return queryKind(path, query) === 'teacher' ? 'teacher.list' : 'catalog.list'
    }
    return undefined
  }
  if (pathname.startsWith('/api/v1/catalog/addresses/')) {
    if (upper !== 'GET') return undefined
    const segments = pathname.slice('/api/v1/catalog/addresses/'.length).split('/').filter(Boolean)
    if (segments.length === 2) {
      return segments[0] === 'teacher' ? 'teacher.detail' : 'catalog.detail'
    }
    return undefined
  }
  if (pathname.startsWith('/api/v1/catalog/objects/')) {
    const rest = pathname.slice('/api/v1/catalog/objects/'.length)
    if (rest === 'lookup') return upper === 'GET' ? 'catalog.detail' : undefined
    const parts = rest.split('/').filter(Boolean)
    if (parts[1] === 'teacher-homepage') {
      if (upper === 'HEAD') {
        return parts.length === 4 && parts[2] === 'images' ? 'teacher.detail' : undefined
      }
      if (
        parts.length === 2
        || (parts.length === 3 && parts[2] === 'media')
        || (parts.length === 4 && (parts[2] === 'images' || parts[2] === 'photos'))
        || (parts.length === 5 && parts[2] === 'photos' && parts[4] === 'thumbnail')
      ) {
        return 'teacher.detail'
      }
      return undefined
    }
    if (upper === 'GET' && (parts.length === 1 || (parts.length === 2 && (parts[1] === 'summary' || parts[1] === 'resolution')))) {
      return 'catalog.detail'
    }
    return undefined
  }

  // Reviews routes
  if (pathname === '/api/v1/reviews' || pathname === '/api/v1/reviews/statistics' || pathname === '/api/v1/reviews/summaries') {
    return 'review.read'
  }
  if (pathname.startsWith('/api/v1/reviews/')) {
    const rest = pathname.slice('/api/v1/reviews/'.length)
    if (rest === 'compose' || rest === 'presentation') return upper === 'GET' ? 'review.read' : undefined
    if (/^courses\/[^/]+\/teacher-notes$/.test(rest)) return upper === 'GET' ? 'review.read' : undefined
    if (!rest.includes('/')) return 'review.read'
    return undefined
  }

  // Resources routes
  if (
    pathname === '/api/v1/resources'
    || pathname === '/api/v1/resources/counts'
    || pathname === '/api/v1/resources/directories'
    || pathname === '/api/v1/resources/duplicates'
  ) {
    return upper === 'GET' ? 'resource.meta' : undefined
  }
  if (pathname.startsWith('/api/v1/resources/')) {
    if (upper !== 'GET') return undefined
    const rest = pathname.slice('/api/v1/resources/'.length)
    if (/^items\/[^/]+$/.test(rest) || /^packages\/[^/]+$/.test(rest)) return 'resource.meta'
    if (
      /^items\/[^/]+\/(download|preview)$/.test(rest)
      || /^packages\/[^/]+\/parts\/[^/]+$/.test(rest)
      || /^review\/[^/]+\/file$/.test(rest)
    ) {
      return 'resource.download'
    }
    return undefined
  }

  // Storage & Media routes
  if (upper === 'GET' && /^\/api\/v1\/storage\/objects\/[^/]+\/(content|review-content)$/.test(pathname)) {
    return 'resource.download'
  }
  if (/^\/api\/v1\/media\/references\/[^/]+$/.test(pathname)) {
    return upper === 'GET' ? 'resource.meta' : undefined
  }
  if (/^\/api\/v1\/media\/references\/[^/]+\/content$/.test(pathname)) {
    return 'resource.download'
  }
  if (upper === 'GET' && /^\/api\/v1\/media\/versions\/[^/]+\/review-content$/.test(pathname)) {
    return 'resource.download'
  }

  // Search routes
  if (upper === 'GET' && (pathname === '/api/v1/search' || pathname === '/api/v1/search/popular')) {
    return 'search'
  }

  // Open Platform delegated reads (/api/v1/open-platform/data/*) use independent delegated
  // authorization and never participate in interactive user-session Guard challenges/passes.
  return undefined
}

function challengeLevelRank(level: string): number {
  if (level === 'L1') return 1
  if (level === 'L2') return 2
  if (level === 'L3') return 3
  return 1
}

function abortSignalPromise(signal: AbortSignal, error: ApiError): Promise<never> {
  return new Promise<never>((_, reject) => {
    if (signal.aborted) {
      reject(error)
      return
    }
    signal.addEventListener('abort', () => reject(error), { once: true })
  })
}

/**
 * Coordinates 403 challenge_required across concurrent protected requests:
 * - Launches at most one host ChallengeHandler UI at a time via a strict FIFO mutex.
 * - Tracks all active challenges across categories and levels without orphaning lower-level waiters.
 * - Enforces queue capacity BEFORE creating any new challenge or modal entry.
 * - Starts maxWaitMs immediately when a challenge is created (counting queue wait + UI + verify).
 * - Reserves pass quota before dispatching each replay so concurrent bursts never oversubscribe a pass.
 * - Invalidates all in-flight challenges and queued waiters synchronously on clearPass().
 */
export class GuardChallengeCoordinator {
  private readonly maxQueueSize: number
  private readonly maxWaitMs: number
  private readonly maxReplayAttempts: number
  private readonly maxChallengesPerCall: number
  private readonly now: () => number
  private generation = 0
  private readonly activeChallenges = new Set<ActiveChallenge>()
  private readonly passesByCategory = new Map<string, PassSlot>()
  private lastCategory?: string
  private modalHeld = false
  private readonly modalWaiters: ModalWaiter[] = []

  constructor(private readonly options: GuardCoordinatorOptions) {
    this.maxQueueSize = options.maxQueueSize ?? defaultGuardQueueLimit
    this.maxWaitMs = options.maxWaitMs ?? defaultGuardMaxWaitMs
    this.maxReplayAttempts = options.maxReplayAttempts ?? 1
    this.maxChallengesPerCall = options.maxChallengesPerCall ?? 4
    this.now = options.now ?? (() => Date.now())
  }

  /**
   * Peek an unexpired pass token (optionally for a specific category).
   * Used by non-cookie transport layers; does not consume quota.
   */
  getPassToken(category?: string): string | undefined {
    const slot = this.findPassSlot(category ?? this.lastCategory)
    return slot?.token
  }

  /**
   * Synchronously invalidate all cached passes and cancel every in-flight challenge & queued waiter.
   * Must be called on sign-out, account switch, or school switch so stale requests never replay
   * under a different session or install a stale pass.
   */
  clearPass(): void {
    this.generation++
    this.passesByCategory.clear()
    this.lastCategory = undefined
    const cancelError = new ApiError('cancelled')
    for (const active of [...this.activeChallenges]) {
      this.activeChallenges.delete(active)
      active.cancel(cancelError)
    }
  }

  /** Whether any challenge is currently in flight. */
  get inFlight(): boolean {
    return this.activeChallenges.size > 0
  }

  /** Current total number of suspended requests awaiting all active challenges. */
  get queueSize(): number {
    let total = 0
    for (const active of this.activeChallenges) {
      total += active.waiters.size
    }
    return total
  }

  private findCompatibleActive(category: string, requiredRank: number, generation: number): ActiveChallenge | undefined {
    let best: ActiveChallenge | undefined
    for (const active of this.activeChallenges) {
      if (active.generation === generation && active.category === category && active.levelRank >= requiredRank) {
        if (!best || active.levelRank > best.levelRank) best = active
      }
    }
    return best
  }

  private findPassSlot(category?: string, minLevelRank = 1): PassSlot | undefined {
    if (!category) return undefined
    const slot = this.passesByCategory.get(category)
    if (!slot) return undefined
    if (slot.expiresAtMs <= this.now() || slot.remainingQuota <= 0) {
      this.passesByCategory.delete(category)
      return undefined
    }
    if (slot.levelRank < minLevelRank) return undefined
    return slot
  }

  private reservePass(category?: string, minLevelRank = 1): string | undefined {
    const slot = this.findPassSlot(category, minLevelRank)
    if (!slot) return undefined
    slot.remainingQuota--
    const token = slot.token
    if (slot.remainingQuota <= 0) {
      this.passesByCategory.delete(slot.category)
    }
    return token
  }

  private acquireModalLock(signal: AbortSignal, cancelError: () => ApiError): Promise<() => void> {
    if (signal.aborted) {
      return Promise.reject(cancelError())
    }
    if (!this.modalHeld) {
      this.modalHeld = true
      return Promise.resolve(() => this.releaseModalLock())
    }
    return new Promise<() => void>((resolve, reject) => {
      let settled = false
      const waiter: ModalWaiter = {
        grant: () => {
          if (settled) return
          settled = true
          signal.removeEventListener('abort', onAbort)
          if (signal.aborted) {
            this.releaseModalLock()
            reject(cancelError())
            return
          }
          resolve(() => this.releaseModalLock())
        },
        reject: (err: ApiError) => {
          if (settled) return
          settled = true
          signal.removeEventListener('abort', onAbort)
          reject(err)
        },
      }
      const onAbort = () => {
        if (settled) return
        settled = true
        const idx = this.modalWaiters.indexOf(waiter)
        if (idx >= 0) this.modalWaiters.splice(idx, 1)
        reject(cancelError())
      }
      signal.addEventListener('abort', onAbort, { once: true })
      this.modalWaiters.push(waiter)
    })
  }

  private releaseModalLock(): void {
    const next = this.modalWaiters.shift()
    if (next) {
      next.grant()
      return
    }
    this.modalHeld = false
  }

  /**
   * Execute an operation with automatic 403 challenge_required suspension and replay.
   * Pass `category: null` for endpoints known not to belong to a Guard reading category so
   * they never pre-wait on an unrelated reading challenge or burn a reading pass quota, while
   * still handling any unexpected server-issued 403 challenge_required.
   */
  async execute<T>(
    operation: (passToken: string | undefined) => Promise<T>,
    options: { signal?: AbortSignal; bypassChallenge?: boolean; category?: string | null } = {},
  ): Promise<T> {
    if (options.bypassChallenge) {
      return operation(undefined)
    }

    const callGeneration = this.generation
    let currentCategory: string | null | undefined = options.category
    let sameTokenFailures = 0
    let challengeCycles = 0
    let callDeadlineMs: number | undefined

    const remainingWaitMs = (): number => {
      callDeadlineMs ??= this.now() + this.maxWaitMs
      return callDeadlineMs - this.now()
    }

    // If a challenge is already active for a known category (or the single active challenge when
    // category is unspecified), wait first. Explicitly non-guard routes (`null`) do not pre-wait.
    const initialActive = typeof currentCategory === 'string'
      ? this.findCompatibleActive(currentCategory, 1, callGeneration)
      : (currentCategory === undefined && this.activeChallenges.size === 1
          ? this.activeChallenges.values().next().value
          : undefined)
    if (initialActive) {
      await this.waitForActiveChallenge(initialActive, options.signal, callGeneration, remainingWaitMs())
    }

    for (;;) {
      if (options.signal?.aborted || this.generation !== callGeneration) {
        throw new ApiError('cancelled')
      }
      const sentToken = currentCategory === null
        ? undefined
        : this.reservePass(currentCategory ?? this.lastCategory)
      try {
        return await operation(sentToken)
      } catch (error) {
        if (!isChallengeRequiredError(error)) {
          throw error
        }
        if (this.generation !== callGeneration) {
          throw new ApiError('cancelled')
        }
        const challenge = error.challenge
        currentCategory = challenge.category
        const requiredRank = challengeLevelRank(challenge.level)

        // If the exact token we sent was rejected for this category/level, remove it.
        const stored = this.passesByCategory.get(challenge.category)
        if (sentToken && stored?.token === sentToken && stored.levelRank >= requiredRank) {
          this.passesByCategory.delete(challenge.category)
          sameTokenFailures++
          if (sameTokenFailures > this.maxReplayAttempts) {
            throw error
          }
        }

        // Another concurrent request may already have installed a matching pass with spare quota.
        const freshSlot = this.findPassSlot(challenge.category, requiredRank)
        if (freshSlot && freshSlot.token !== sentToken) {
          continue
        }

        challengeCycles++
        if (challengeCycles > this.maxChallengesPerCall) {
          throw error
        }

        // Check caller abort, cumulative deadline, and queue capacity BEFORE creating any new challenge/modal entry.
        if (options.signal?.aborted || this.generation !== callGeneration) {
          throw new ApiError('cancelled')
        }
        const remaining = remainingWaitMs()
        if (remaining <= 0) {
          throw new ApiError('challenge_timeout', false, 403)
        }
        if (this.queueSize >= this.maxQueueSize) {
          throw new ApiError('rate_limited', false, 429)
        }

        const active = this.ensureActiveChallenge(challenge, callGeneration)
        await this.waitForActiveChallenge(active, options.signal, callGeneration, remaining)
      }
    }
  }

  private ensureActiveChallenge(challenge: GuardChallenge, generation: number): ActiveChallenge {
    const requiredRank = challengeLevelRank(challenge.level)
    const existing = this.findCompatibleActive(challenge.category, requiredRank, generation)
    if (existing) return existing

    const controller = new AbortController()
    const waiters = new Set<symbol>()
    let timedOut = false
    let cancelReason: ApiError | undefined
    let rejectExternal!: (reason: ApiError) => void
    const externalCancel = new Promise<never>((_, reject) => {
      rejectExternal = reject
    })
    externalCancel.catch(() => {})

    // Start the total suspension deadline immediately (covering queue wait + host modal + verify).
    const timer = setTimeout(() => {
      timedOut = true
      cancelReason = new ApiError('challenge_timeout', false, 403)
      controller.abort()
      rejectExternal(cancelReason)
    }, this.maxWaitMs)

    const currentCancelError = () => cancelReason ?? new ApiError(timedOut ? 'challenge_timeout' : 'cancelled', false, timedOut ? 403 : undefined)

    const entry: ActiveChallenge = {
      generation,
      category: challenge.category,
      levelRank: requiredRank,
      promise: Promise.resolve().then(() => run()),
      waiters,
      controller,
      cancel(reason: ApiError) {
        clearTimeout(timer)
        cancelReason = reason
        controller.abort()
        rejectExternal(reason)
      },
    }

    const run = async (): Promise<PassSlot> => {
      let releaseModal: (() => void) | undefined
      try {
        releaseModal = await this.acquireModalLock(controller.signal, currentCancelError)
        if (controller.signal.aborted || this.generation !== generation) {
          throw currentCancelError()
        }

        // Re-check whether a compatible pass was installed while waiting in modal queue.
        const already = this.findPassSlot(challenge.category, requiredRank)
        if (already) return already

        const abortPromise = abortSignalPromise(controller.signal, currentCancelError())
        const proof = await Promise.race([
          this.options.onChallenge(challenge, controller.signal),
          abortPromise,
          externalCancel,
        ])
        if (this.generation !== generation || controller.signal.aborted) {
          throw currentCancelError()
        }
        if (!proof) {
          throw new ApiError('challenge_cancelled', false, 403)
        }
        const rawVerifyPayload: Record<string, unknown> = {
          nonce: challenge.nonce,
          ticket: proof.ticket,
        }
        if (typeof proof.randstr === 'string' && proof.randstr.length > 0) {
          rawVerifyPayload.randstr = proof.randstr
        }
        if (proof.clientType !== undefined) {
          rawVerifyPayload.client_type = proof.clientType
        }
        const verifiedInput = parseWith(
          guardVerifyRequestSchema,
          rawVerifyPayload,
          'invalid_input',
        )
        const rawReceipt = await Promise.race([
          this.options.verifyChallenge(verifiedInput, controller.signal),
          abortPromise,
          externalCancel,
        ])
        if (this.generation !== generation || controller.signal.aborted) {
          throw currentCancelError()
        }
        const receipt = parseWith(guardPassReceiptSchema, rawReceipt, 'incompatible')
        const slot: PassSlot = {
          token: receipt.pass_token,
          category: challenge.category,
          levelRank: requiredRank,
          expiresAtMs: Date.parse(receipt.expires_at),
          remainingQuota: receipt.remaining_quota,
        }
        const prev = this.passesByCategory.get(challenge.category)
        if (!prev || prev.levelRank <= requiredRank || prev.expiresAtMs <= this.now() || prev.remainingQuota <= 0) {
          this.passesByCategory.set(challenge.category, slot)
        }
        this.lastCategory = challenge.category
        this.options.onPassIssued?.(receipt)
        return slot
      } catch (error) {
        if (timedOut) {
          throw new ApiError('challenge_timeout', false, 403)
        }
        if (error instanceof ApiError) {
          throw error
        }
        throw new ApiError('challenge_cancelled', false, 403)
      } finally {
        clearTimeout(timer)
        this.activeChallenges.delete(entry)
        releaseModal?.()
      }
    }

    entry.promise.catch(() => {})
    this.activeChallenges.add(entry)
    return entry
  }

  private async waitForActiveChallenge(
    active: ActiveChallenge,
    signal: AbortSignal | undefined,
    callGeneration: number,
    remainingMs: number,
  ): Promise<PassSlot> {
    if (signal?.aborted || this.generation !== callGeneration) {
      throw new ApiError('cancelled')
    }
    if (remainingMs <= 0) {
      throw new ApiError('challenge_timeout', false, 403)
    }
    if (this.queueSize >= this.maxQueueSize) {
      throw new ApiError('rate_limited', false, 429)
    }

    const waiter = Symbol('guard_waiter')
    active.waiters.add(waiter)

    const detach = () => {
      active.waiters.delete(waiter)
      if (active.waiters.size === 0 && this.activeChallenges.has(active)) {
        this.activeChallenges.delete(active)
        active.cancel(new ApiError('cancelled'))
      }
    }

    return new Promise<PassSlot>((resolve, reject) => {
      let settled = false
      const cleanup = () => {
        clearTimeout(waitTimer)
        signal?.removeEventListener('abort', onAbort)
      }
      const onAbort = () => {
        if (settled) return
        settled = true
        cleanup()
        detach()
        reject(new ApiError('cancelled'))
      }
      const waitTimer = setTimeout(() => {
        if (settled) return
        settled = true
        cleanup()
        detach()
        reject(new ApiError('challenge_timeout', false, 403))
      }, remainingMs)

      if (signal?.aborted) {
        onAbort()
        return
      }
      signal?.addEventListener('abort', onAbort, { once: true })

      active.promise.then(
        (slot) => {
          if (settled) return
          settled = true
          cleanup()
          active.waiters.delete(waiter)
          if (this.generation !== callGeneration) {
            reject(new ApiError('cancelled'))
            return
          }
          resolve(slot)
        },
        (error) => {
          if (settled) return
          settled = true
          cleanup()
          active.waiters.delete(waiter)
          reject(error)
        },
      )
    })
  }
}

export function createGuardCoordinator(options: GuardCoordinatorOptions): GuardChallengeCoordinator {
  return new GuardChallengeCoordinator(options)
}
