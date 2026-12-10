import { ApiError } from './errors.js'
import {
  createVerificationDomain,
  fetchVerificationApplications,
  fetchVerificationCredentials,
  fetchVerificationSchools,
  fetchVerificationSummary,
  postCancelVerificationApplication,
} from './domains/verification.js'
import { unwrapValidated, type HttpClient } from './transport/index.js'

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
  private readonly client: ReturnType<typeof createVerificationDomain>['verification']

  constructor(http: HttpClient) {
    this.client = createVerificationDomain(http.apiClientOptions()).verification
  }

  async summary(signal?: AbortSignal) {
    return unwrapValidated(await fetchVerificationSummary(this.client, signal), parseSummary)
  }

  async schools(signal?: AbortSignal) {
    return unwrapValidated(await fetchVerificationSchools(this.client, signal), parseList<VerificationSchool>)
  }

  async credentials(signal?: AbortSignal) {
    return unwrapValidated(await fetchVerificationCredentials(this.client, signal), parseList<VerificationCredential>)
  }

  async applications(signal?: AbortSignal) {
    return unwrapValidated(await fetchVerificationApplications(this.client, signal), parseList<VerificationApplication>)
  }

  async cancelApplication(id: string, key: string) {
    return unwrapValidated(await postCancelVerificationApplication(this.client, id, key), (v) => {
      if (!isObj(v)) throw new ApiError('incompatible')
      return v as unknown as VerificationApplication
    }, { write: true })
  }
}
