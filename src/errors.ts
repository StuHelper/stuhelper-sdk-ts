/**
 * Client-side failure codes. Business rejections keep the server's stable code;
 * transport and parsing failures use the codes below.
 */
export const clientCodes = ['network', 'timeout', 'incompatible', 'cancelled', 'retry_required'] as const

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

export interface ProblemDetails {
  reason?: string
  conflictRef?: string
}

export class ApiError extends Error {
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
  }

  /** The current account lost access, so pages clear private data. */
  get denied() {
    return this.status === 401 || this.status === 403 || this.code === 'unauthenticated' || this.code === 'forbidden'
  }
}

const modulePrefix = /^(?:catalog|reviews|moderation|resources|media|storage|contribution|verification|profiles|groups)_(.+)$/

export function normalizeCode(code: string) {
  const accessCode = /^(?:billing|qq_binding|favorites|search|notifications|open_platform|session)_(unauthenticated|authentication_required|forbidden|permission_denied|rate_limited)$/.exec(code)?.[1]
  const bare = accessCode ?? modulePrefix.exec(code)?.[1] ?? code
  return aliases[bare] ?? bare
}

const specificSubcodes = new Set([
  'append_window_not_open',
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
])

const stableCode = /^[a-z][a-z0-9_]{0,63}$/
const conflictReference = /^QQC-[A-Z2-7]{16}$/

/** Only structured business identifiers may refine an error or be shown as a reference. */
export function problemDetails(body: unknown): ProblemDetails | undefined {
  if (typeof body !== 'object' || body === null) return undefined
  const reason = 'reason' in body && typeof body.reason === 'string' && stableCode.test(body.reason) ? body.reason : undefined
  const conflictRef = 'conflict_ref' in body && typeof body.conflict_ref === 'string' && conflictReference.test(body.conflict_ref) ? body.conflict_ref : undefined
  if (reason || conflictRef) return { reason, conflictRef }
  return undefined
}

/** Accept only short snake_case codes so server text never reaches the page. */
export function serverCode(body: unknown, status: number) {
  if (typeof body === 'object' && body !== null && 'subcode' in body && typeof body.subcode === 'string' && specificSubcodes.has(body.subcode)) return body.subcode
  if (typeof body === 'object' && body !== null && 'code' in body) {
    const code = body.code
    if (typeof code === 'string' && stableCode.test(code)) return normalizeCode(code)
  }
  return statusCodes[status] ?? 'unavailable'
}

/** The server's RFC 3339 reopening time, read only when it is a well-formed timestamp. */
export function retryAtOf(problem: unknown) {
  const value = typeof problem === 'object' && problem !== null && 'retry_at' in problem ? problem.retry_at : undefined
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return undefined
  const day = new Date(value.slice(0, 10)).getUTCDate()
  return day === Number(value.slice(8, 10)) && Number.isFinite(Date.parse(value)) ? value : undefined
}

export function errorRetryAt(error: unknown) {
  return error instanceof ApiError ? error.retryAt : undefined
}

export function errorCode(error: unknown) {
  if (error instanceof ApiError) return error.code
  if (error instanceof Error && error.name === 'AbortError') return 'cancelled'
  return 'unavailable'
}

export function isUncertain(error: unknown) {
  return error instanceof ApiError && error.uncertain
}
