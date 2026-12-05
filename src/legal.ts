import { ApiError } from './errors.js'
import { segment, type HttpClient } from './transport/index.js'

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
  constructor(private readonly http: HttpClient) {}

  current(slug: string, locale?: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/legal/documents/${segment(slug)}`, parseObj<LegalDocument>, { query: { locale }, signal })
  }

  readingStatus(slug: string, locale: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/legal/documents/${segment(slug)}/reading-confirmation`, parseObj<ReadingStatus>, {
      query: { locale },
      signal,
    })
  }

  startReading(slug: string, locale: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/legal/documents/${segment(slug)}/reading-confirmation`, parseObj<ReadingAttempt>, {
      method: 'POST',
      query: { locale },
      signal,
    })
  }

  confirmReading(slug: string, body: Record<string, unknown>, signal?: AbortSignal) {
    return this.http.json(`/api/v1/legal/documents/${segment(slug)}/reading-confirmation`, parseObj<Record<string, unknown>>, {
      method: 'PUT',
      body,
      signal,
    })
  }
}
