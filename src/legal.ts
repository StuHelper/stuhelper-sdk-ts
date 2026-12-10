import { ApiError } from './errors.js'
import {
  createLegalDomain,
  fetchLegalDocument,
  fetchLegalReadingConfirmation,
  postLegalReadingConfirmation,
  putLegalReadingConfirmation,
} from './domains/legal.js'
import { unwrapValidated, type HttpClient } from './transport/index.js'

export const reviewFaqSlug = 'review-faq'

export interface LegalDocument {
  slug: string
  version: string
  title: string
  body: string
  digest?: string
  effective_at?: string
  locale?: string
  [key: string]: unknown
}

export interface ReadingStatus {
  required: boolean
  confirmed?: boolean
  minimum_seconds?: number
  version?: string
  [key: string]: unknown
}

export interface ReadingAttempt {
  attempt_id: string
  minimum_seconds?: number
  [key: string]: unknown
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function parseObj<T>(v: unknown): T {
  if (!isObj(v)) throw new ApiError('incompatible')
  return v as T
}

export class LegalClient {
  private readonly client: ReturnType<typeof createLegalDomain>

  constructor(http: HttpClient) {
    this.client = createLegalDomain(http.apiClientOptions())
  }

  async current(slug: string, locale?: string, signal?: AbortSignal) {
    return unwrapValidated(await fetchLegalDocument(this.client, slug, locale, signal), parseObj<LegalDocument>)
  }

  async readingStatus(slug: string, locale: string, signal?: AbortSignal) {
    return unwrapValidated(await fetchLegalReadingConfirmation(this.client, slug, locale, signal), parseObj<ReadingStatus>)
  }

  async startReading(slug: string, locale: string, signal?: AbortSignal) {
    return unwrapValidated(await postLegalReadingConfirmation(this.client, slug, locale, signal), parseObj<ReadingAttempt>, { write: true })
  }

  async confirmReading(slug: string, body: Record<string, unknown>, signal?: AbortSignal) {
    return unwrapValidated(await putLegalReadingConfirmation(this.client, slug, body, signal), parseObj<Record<string, unknown>>, { write: true })
  }
}
