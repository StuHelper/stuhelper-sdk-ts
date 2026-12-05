import { ApiError } from './errors.js'
import { segment, type HttpClient } from './transport/index.js'

export interface MaskedIdentity {
  document_type: string
  name: string
  document_number: string
}

export interface VerificationSummary {
  campus_eligibility: boolean
  teacher_verified: boolean
  identity_verified: boolean
  identity_masked?: MaskedIdentity
  evaluated_at: string
  revision: number
  next_evaluation_at?: string | null
}

export interface VerificationSchool {
  id: string
  name: string
  enabled: boolean
  methods: string[]
  notice_version: string
  email_domain?: string
  [key: string]: unknown
}

export interface VerificationCredential {
  id: string
  school_id: string
  method: string
  stage: string
  kind: string
  state: string
  student_display: string
  revision: number
  verified_at: string
  expires_at?: string | null
}

export interface VerificationApplication {
  id: string
  school_id: string
  method: string
  stage: string
  kind: string
  state: string
  revision: number
  created_at: string
  updated_at: string
  expires_at: string
  result_code: string
  review_note?: string
  [key: string]: unknown
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function parseSummary(v: unknown): VerificationSummary {
  if (!isObj(v) || typeof v.campus_eligibility !== 'boolean' || typeof v.identity_verified !== 'boolean') {
    throw new ApiError('incompatible')
  }
  return v as unknown as VerificationSummary
}

function parseList<T>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[]
  if (isObj(v) && Array.isArray(v.items)) return v.items as T[]
  throw new ApiError('incompatible')
}

export class VerificationClient {
  constructor(private readonly http: HttpClient) {}

  summary(signal?: AbortSignal) {
    return this.http.json('/api/v1/verification/me/summary', parseSummary, { signal })
  }

  schools(signal?: AbortSignal) {
    return this.http.json('/api/v1/verification/schools', parseList<VerificationSchool>, { signal })
  }

  credentials(signal?: AbortSignal) {
    return this.http.json('/api/v1/verification/me/credentials', parseList<VerificationCredential>, { signal })
  }

  applications(signal?: AbortSignal) {
    return this.http.json('/api/v1/verification/me/applications', parseList<VerificationApplication>, { signal })
  }

  cancelApplication(id: string, key: string) {
    return this.http.json(`/api/v1/verification/me/applications/${segment(id)}/cancel`, (v) => {
      if (!isObj(v)) throw new ApiError('incompatible')
      return v as unknown as VerificationApplication
    }, { method: 'POST', key })
  }
}
