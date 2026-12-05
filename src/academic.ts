import { ApiError } from './errors.js'
import { decodeReviewResponse, textEncodingHeader, textEncodingVersion } from './text-encoding.js'
import { segment, type HttpClient, type Query } from './transport/index.js'

export const dimensions = ['recommendation', 'quality', 'difficulty', 'workload', 'grading'] as const
export type RatingDimension = (typeof dimensions)[number]
export type DirectoryKind = 'course' | 'teacher'
export type DirectorySort = 'hot' | 'recommend' | 'reviews' | 'name'

export interface CatalogObject {
  id: string
  kind: string
  name: string
  code?: string
  address_id?: string | null
  school_id?: string
  department_id?: string
  department_name?: string
  [key: string]: unknown
}

export interface DirectoryItem {
  id: string
  kind: DirectoryKind
  name: string
  code?: string
  address_id?: string | null
  department_name?: string
  category?: string
  review_count?: number
  recommend_percent?: number | null
  heat?: number
  [key: string]: unknown
}

export interface DirectoryPage {
  items: DirectoryItem[]
  next?: string
  total?: number
  facets?: Record<string, unknown>
  [key: string]: unknown
}

export interface Enrollment {
  id: string
  course_id?: string
  course_name?: string
  term_id?: string
  term_name?: string
  [key: string]: unknown
}

export interface ScheduleMeeting {
  weekday: number
  start_section?: number
  end_section?: number
  start_time?: string
  end_time?: string
  location?: string
  weeks?: number[]
  [key: string]: unknown
}

export interface OwnSchedule {
  id: string
  course_id?: string
  course_name: string
  teacher_names?: string[]
  meetings: ScheduleMeeting[]
  [key: string]: unknown
}

export interface ReviewView {
  id: string
  kind: string
  title?: string
  body: string
  created_at?: string
  updated_at?: string
  ratings?: Record<string, number>
  upvotes?: number
  downvotes?: number
  appends?: Array<{ id: string; body: string; created_at?: string }>
  reply_preview?: ReviewView[]
  [key: string]: unknown
}

export interface ReviewPage {
  items: ReviewView[]
  next?: string
  [key: string]: unknown
}

export interface ReviewInput {
  kind: string
  target_id: string
  title?: string
  body: string
  ratings?: Record<string, number>
  term_id?: string
  teacher_ids?: string[]
  disclosure?: string
  grade?: Record<string, unknown>
  [key: string]: unknown
}

export interface ReviewResult {
  id: string
  revision?: number
  state?: string
  [key: string]: unknown
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0

const reviewTextHeaders = { [textEncodingHeader]: textEncodingVersion }
const reviewPageBytes = 10 * 1024 * 1024

function parseObject(value: unknown): CatalogObject {
  if (!isObj(value) || !isStr(value.id) || !isStr(value.name)) throw new ApiError('incompatible')
  return value as CatalogObject
}

function parseDirectoryPage(value: unknown): DirectoryPage {
  if (!isObj(value) || !Array.isArray(value.items)) throw new ApiError('incompatible')
  return value as unknown as DirectoryPage
}

function parseEnrollments(value: unknown): Enrollment[] {
  if (!Array.isArray(value)) throw new ApiError('incompatible')
  return value as Enrollment[]
}

function parseSchedulePage(value: unknown): { items: OwnSchedule[]; next?: string } {
  if (!isObj(value) || !Array.isArray(value.items)) throw new ApiError('incompatible')
  return value as { items: OwnSchedule[]; next?: string }
}

function parseReview(value: unknown): ReviewView {
  const decoded = decodeReviewResponse(value)
  if (!isObj(decoded) || !isStr(decoded.id) || typeof decoded.body !== 'string') throw new ApiError('incompatible')
  return decoded as ReviewView
}

function parseReviewPage(value: unknown): ReviewPage {
  const decoded = decodeReviewResponse(value)
  if (!isObj(decoded) || !Array.isArray(decoded.items)) throw new ApiError('incompatible')
  return decoded as unknown as ReviewPage
}

function parseResult(value: unknown): ReviewResult {
  if (!isObj(value) || !isStr(value.id)) throw new ApiError('incompatible')
  return value as ReviewResult
}

function parseGenericObj(value: unknown): Record<string, unknown> {
  if (!isObj(value)) throw new ApiError('incompatible')
  return value
}

/**
 * Platform-neutral academic API client (catalog, timetable, reviews, drafts, votes).
 * Automatically negotiates and decodes review text encoding v1.
 */
export class AcademicClient {
  constructor(private readonly http: HttpClient) {}

  directory(query: Query & { kind: DirectoryKind; sort?: DirectorySort }, signal?: AbortSignal) {
    return this.http.json('/api/v1/catalog/directory', parseDirectoryPage, { query, signal })
  }

  filterOptions(kind: DirectoryKind, schoolId?: string, signal?: AbortSignal) {
    return this.http.json('/api/v1/catalog/filter-options', parseGenericObj, { query: { kind, school_id: schoolId }, signal })
  }

  object(id: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/catalog/objects/${segment(id)}`, parseObject, { signal })
  }

  summary(id: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/catalog/objects/${segment(id)}/summary`, parseGenericObj, { signal })
  }

  recentCourses(signal?: AbortSignal) {
    return this.http.json('/api/v1/catalog/me/recent-courses', parseGenericObj, { signal })
  }

  recordRecentCourse(id: string) {
    return this.http.json(`/api/v1/catalog/me/recent-courses/${segment(id)}`, parseGenericObj, { method: 'PUT', body: {} })
  }

  nextClassDay(signal?: AbortSignal) {
    return this.http.json('/api/v1/catalog/me/next-class-day', parseGenericObj, { signal })
  }

  async myEnrollments(signal?: AbortSignal, projectSports = false): Promise<Enrollment[]> {
    const items: Enrollment[] = []
    let after = ''
    for (let page = 0; page < 10; page++) {
      const rows = await this.http.json('/api/v1/catalog/me/enrollments', parseEnrollments, {
        query: { after: after || undefined, limit: 100, include_term_order: 'true', project_sports: projectSports ? 'true' : undefined },
        signal,
      })
      items.push(...rows)
      if (rows.length < 100) return items
      const last = rows.at(-1)?.id ?? ''
      if (!last || last === after) throw new ApiError('incompatible')
      after = last
    }
    throw new ApiError('capacity_exceeded')
  }

  async mySchedule(termId: string, signal?: AbortSignal): Promise<OwnSchedule[]> {
    const items: OwnSchedule[] = []
    let after = ''
    for (let page = 0; page < 10; page++) {
      const result = await this.http.json('/api/v1/catalog/me/schedule', parseSchedulePage, {
        query: { term_id: termId, after: after || undefined, limit: 100 },
        signal,
      })
      items.push(...result.items)
      if (!result.next) return items
      if (result.next === after) throw new ApiError('incompatible')
      after = result.next
    }
    throw new ApiError('capacity_exceeded')
  }

  reviews(query: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/reviews', parseReviewPage, {
      query,
      signal,
      headers: reviewTextHeaders,
      jsonMaxBytes: reviewPageBytes,
    })
  }

  review(id: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/reviews/${segment(id)}`, parseReview, {
      query: { include_appends: true },
      signal,
      headers: reviewTextHeaders,
    })
  }

  statistics(query: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/reviews/statistics', parseGenericObj, { query, signal })
  }

  composer(query: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/reviews/compose', parseGenericObj, { query, signal })
  }

  overview(signal?: AbortSignal) {
    return this.http.json('/api/v1/reviews/me/overview', parseGenericObj, { signal })
  }

  myEntries(query: Query, signal?: AbortSignal) {
    return this.http.json('/api/v1/reviews/me/entries', parseReviewPage, {
      query,
      signal,
      headers: reviewTextHeaders,
      jsonMaxBytes: reviewPageBytes,
    })
  }

  publish(input: ReviewInput, key: string) {
    return this.http.json('/api/v1/reviews', parseResult, { method: 'POST', body: input, key })
  }

  reply(parentId: string, input: ReviewInput, key: string) {
    return this.http.json(`/api/v1/reviews/${segment(parentId)}/replies`, parseResult, { method: 'POST', body: input, key })
  }

  vote(reviewId: string, vote: -1 | 0 | 1, key: string) {
    return this.http.json(`/api/v1/reviews/${segment(reviewId)}/actions`, parseGenericObj, {
      method: 'POST',
      body: { action: 'vote', vote },
      key,
    })
  }
}
