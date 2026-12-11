/**
 * Client-side failure codes. Business rejections keep the server's stable code;
 * transport and parsing failures use the codes below.
 */
export const clientCodes = [
  'network',
  'timeout',
  'incompatible',
  'cancelled',
  'retry_required',
  'challenge_cancelled',
  'challenge_timeout',
] as const

const aliases: Record<string, string> = {
  authentication_required: 'unauthenticated',
  permission_denied: 'forbidden',
  dependency_unavailable: 'unavailable',
  identity_unavailable: 'identity',
}

const statusCodes: Record<number, string> = {
  400: 'invalid_input',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'capacity_exceeded',
  429: 'rate_limited',
}

export interface GuardChallenge {
  nonce: string
  provider: 'tencent_captcha' | (string & {})
  level: 'L1' | 'L2' | 'L3' | (string & {})
  captcha_app_id: string
  category: string
  expires_at: string
}

export interface ProblemDetails {
  type?: string
  title?: string
  status?: number
  detail?: string
  instance?: string
  code?: string
  subcode?: string
  requestId?: string
  field?: string
  currentRevision?: number
  reason?: string
  conflictRef?: string
  caseId?: string
  challenge?: GuardChallenge
}

const stableCode = /^[a-z][a-z0-9_]{0,63}$/
const conflictReference = /^QQC-[A-Z2-7]{16}$/
const safeIdentifier = /^[A-Za-z0-9._:-]{1,128}$/
const rfc3339Pattern = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/
const modulePrefix = /^(?:catalog|reviews|moderation|resources|media|storage|contribution|verification|profiles|groups|guard|platform)_(.+)$/

const specificSubcodes = new Set([
  'append_window_not_open',
  'challenge_required',
  'origin_mismatch',
  'phone_binding_required',
  'campus_verification_required',
  'identity_verification_required',
  'content_admission_required',
  'disclosure_unauthorized',
  'teacher_not_candidate',
  'moderation_blocked',
  'target_inactive',
  'review_faq_confirmation_required',
  'stale_revision',
  'stale_preview',
  'idempotency_mismatch',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidRfc3339(value: unknown): value is string {
  if (typeof value !== 'string' || !rfc3339Pattern.test(value)) return false
  const day = new Date(value.slice(0, 10)).getUTCDate()
  return day === Number(value.slice(8, 10)) && Number.isFinite(Date.parse(value))
}

export function parseGuardChallenge(value: unknown): GuardChallenge | undefined {
  if (!isRecord(value)) return undefined
  const { nonce, provider, level, captcha_app_id: captchaAppId, category, expires_at: expiresAt } = value
  if (
    typeof nonce !== 'string' || !nonce || nonce.length > 128
    || typeof provider !== 'string' || !provider || provider.length > 64
    || typeof level !== 'string' || !level || level.length > 16
    || typeof captchaAppId !== 'string' || !captchaAppId || captchaAppId.length > 64
    || typeof category !== 'string' || !category || category.length > 64
    || !isValidRfc3339(expiresAt)
  ) {
    return undefined
  }
  return {
    nonce,
    provider,
    level,
    captcha_app_id: captchaAppId,
    category,
    expires_at: expiresAt,
  }
}

export class ApiError extends Error {
  readonly subcode?: string
  readonly requestId?: string
  readonly caseId?: string
  readonly challenge?: GuardChallenge

  constructor(
    readonly code: string,
    /** The write may have taken effect; only the original request may be retried. */
    readonly uncertain = false,
    readonly status?: number,
    readonly operationId?: string,
    /** Seconds the server asks to wait before a new attempt (HTTP 429). */
    readonly retryAfter?: number,
    /** Server time (RFC 3339) after which a rejected action opens, e.g. a follow-up window. */
    readonly retryAt?: string,
    readonly details?: ProblemDetails,
  ) {
    super(code)
    this.name = 'ApiError'
    this.subcode = details?.subcode
    this.requestId = details?.requestId
    this.caseId = details?.caseId
    this.challenge = details?.challenge
  }

  /** Whether this 403 requires interactive Guard verification rather than account sign-out. */
  get isChallengeRequired(): boolean {
    return this.status === 403
      && (this.code === 'challenge_required' || this.subcode === 'challenge_required')
      && this.challenge !== undefined
  }

  /** Whether this error is a server rate-limit response (HTTP 429). */
  get isRateLimited(): boolean {
    return this.status === 429 || this.code === 'rate_limited'
  }

  /**
   * The current account lost access, so pages clear private data.
   * Interactive Guard challenges (403 challenge_required / challenge_cancelled / challenge_timeout)
   * do not revoke the user's session.
   */
  get denied(): boolean {
    if (
      this.isChallengeRequired
      || this.code === 'cancelled'
      || this.code === 'challenge_cancelled'
      || this.code === 'challenge_timeout'
    ) {
      return false
    }
    return this.status === 401 || this.status === 403 || this.code === 'unauthenticated' || this.code === 'forbidden'
  }
}

export function normalizeCode(code: string): string {
  const accessCode = /^(?:billing|community|qq_binding|favorites|search|notifications|open_platform|session)_(unauthenticated|authentication_required|forbidden|permission_denied|rate_limited)$/.exec(code)?.[1]
  const bare = accessCode ?? modulePrefix.exec(code)?.[1] ?? code
  return aliases[bare] ?? bare
}

/** Extract RFC 9457 ProblemDetails and structured business identifiers safely. */
export function problemDetails(body: unknown): ProblemDetails | undefined {
  if (!isRecord(body)) return undefined
  const out: ProblemDetails = {}
  if (typeof body.type === 'string' && body.type.length > 0 && body.type.length <= 256) out.type = body.type
  if (typeof body.title === 'string' && body.title.length > 0 && body.title.length <= 256) out.title = body.title
  if (typeof body.status === 'number' && Number.isInteger(body.status) && body.status >= 100 && body.status <= 599) out.status = body.status
  if (typeof body.detail === 'string' && body.detail.length > 0 && body.detail.length <= 512) out.detail = body.detail
  if (typeof body.instance === 'string' && body.instance.length > 0 && body.instance.length <= 256) out.instance = body.instance
  if (typeof body.code === 'string' && stableCode.test(body.code)) out.code = normalizeCode(body.code)
  if (typeof body.subcode === 'string' && stableCode.test(body.subcode)) out.subcode = body.subcode
  if (typeof body.request_id === 'string' && safeIdentifier.test(body.request_id)) out.requestId = body.request_id
  if (typeof body.field === 'string' && body.field.length > 0 && body.field.length <= 128) out.field = body.field
  if (typeof body.current_revision === 'number' && Number.isSafeInteger(body.current_revision) && body.current_revision >= 0) {
    out.currentRevision = body.current_revision
  }
  if (typeof body.reason === 'string' && stableCode.test(body.reason)) out.reason = body.reason
  if (typeof body.conflict_ref === 'string' && conflictReference.test(body.conflict_ref)) out.conflictRef = body.conflict_ref
  if (typeof body.case_id === 'string' && safeIdentifier.test(body.case_id)) out.caseId = body.case_id
  const challenge = parseGuardChallenge(body.challenge)
  if (challenge) out.challenge = challenge

  return Object.keys(out).length > 0 ? out : undefined
}

/** Accept only short snake_case codes so untrusted server prose never becomes a code. */
export function serverCode(body: unknown, status: number): string {
  if (isRecord(body) && typeof body.subcode === 'string' && specificSubcodes.has(body.subcode)) {
    return body.subcode
  }
  if (isRecord(body) && typeof body.code === 'string' && stableCode.test(body.code)) {
    return normalizeCode(body.code)
  }
  return statusCodes[status] ?? 'unavailable'
}

/** Parse retry-after seconds from ProblemDetails body or HTTP Retry-After header. */
export function parseRetryAfter(problem: unknown, header?: string, nowMs = Date.now()): number | undefined {
  if (isRecord(problem) && typeof problem.retry_after_seconds === 'number') {
    const bodySeconds = problem.retry_after_seconds
    if (Number.isInteger(bodySeconds) && bodySeconds > 0 && bodySeconds <= 86400) return bodySeconds
  }
  if (!header) return undefined
  const trimmed = header.trim()
  if (/^\d{1,5}$/.test(trimmed)) {
    const seconds = Number(trimmed)
    return seconds > 0 && seconds <= 86400 ? seconds : undefined
  }
  const dateMs = Date.parse(trimmed)
  if (Number.isFinite(dateMs)) {
    const delta = Math.ceil((dateMs - nowMs) / 1000)
    if (delta > 0 && delta <= 86400) return delta
  }
  return undefined
}

/** The server's RFC 3339 reopening time, read only when it is a well-formed timestamp. */
export function retryAtOf(problem: unknown): string | undefined {
  if (!isRecord(problem)) return undefined
  return isValidRfc3339(problem.retry_at) ? problem.retry_at : undefined
}

export function buildApiError(
  status: number,
  problem: unknown,
  options: { write?: boolean; retryAfterHeader?: string; nowMs?: number } = {},
): ApiError {
  const operation = isRecord(problem) && typeof problem.operation_id === 'string' && /^[a-f0-9]{64}$/.test(problem.operation_id)
    ? problem.operation_id
    : undefined
  const retryAfter = status === 429 || status === 503
    ? parseRetryAfter(problem, options.retryAfterHeader, options.nowMs)
    : undefined
  const retryAt = [409, 429, 503].includes(status) ? retryAtOf(problem) : undefined
  return new ApiError(
    serverCode(problem, status),
    Boolean(options.write) && status >= 500 && !operation,
    status,
    operation,
    retryAfter,
    retryAt,
    problemDetails(problem),
  )
}

export function errorRetryAt(error: unknown): string | undefined {
  return error instanceof ApiError ? error.retryAt : undefined
}

export function errorCode(error: unknown): string {
  if (error instanceof ApiError) return error.code
  if (error instanceof Error && error.name === 'AbortError') return 'cancelled'
  return 'unavailable'
}

export function isUncertain(error: unknown): boolean {
  return error instanceof ApiError && error.uncertain
}

export function isChallengeRequiredError(error: unknown): error is ApiError & { challenge: GuardChallenge } {
  return error instanceof ApiError && error.isChallengeRequired
}
