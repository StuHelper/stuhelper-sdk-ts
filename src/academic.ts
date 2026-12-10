import { ApiError } from './errors.js'
import {
  createCatalogDomain,
  fetchCatalogDirectory,
  fetchCatalogFilterOptions,
  fetchCatalogObject,
  fetchCatalogObjectSummary,
  fetchMyEnrollments,
  fetchMySchedule,
  fetchNextClassDay,
  fetchRecentCourses,
  putRecentCourse,
} from './domains/catalog.js'
import {
  createReviewsDomain,
  fetchMyReviewEntries,
  fetchReviewComposer,
  fetchReviewDetail,
  fetchReviewOverview,
  fetchReviewsList,
  fetchReviewStatistics,
  postPublishReview,
  postReplyReview,
  postVoteReview,
} from './domains/reviews.js'
import { decodeReviewResponse } from './text-encoding.js'
import { unwrapValidated, type HttpClient, type Query } from './transport/index.js'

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
  private readonly catalogClient: ReturnType<typeof createCatalogDomain>['client']
  private readonly reviewsClient: ReturnType<typeof createReviewsDomain>['client']

  constructor(http: HttpClient) {
    this.catalogClient = createCatalogDomain(http.apiClientOptions()).client
    this.reviewsClient = createReviewsDomain(http.apiClientOptions({ maxBytes: reviewPageBytes })).client
  }

  async directory(query: Query & { kind: DirectoryKind; sort?: DirectorySort }, signal?: AbortSignal) {
    return unwrapValidated(await fetchCatalogDirectory(this.catalogClient, query, signal), parseDirectoryPage)
  }

  async filterOptions(kind: DirectoryKind, schoolId?: string, signal?: AbortSignal) {
    return unwrapValidated(
      await fetchCatalogFilterOptions(this.catalogClient, { kind, school_id: schoolId }, signal),
      parseGenericObj,
    )
  }

  async object(id: string, signal?: AbortSignal) {
    return unwrapValidated(await fetchCatalogObject(this.catalogClient, id, signal), parseObject)
  }

  async summary(id: string, signal?: AbortSignal) {
    return unwrapValidated(await fetchCatalogObjectSummary(this.catalogClient, id, signal), parseGenericObj)
  }

  async recentCourses(signal?: AbortSignal) {
    return unwrapValidated(await fetchRecentCourses(this.catalogClient, signal), parseGenericObj)
  }

  async recordRecentCourse(id: string) {
    return unwrapValidated(await putRecentCourse(this.catalogClient, id), parseGenericObj, { write: true })
  }

  async nextClassDay(signal?: AbortSignal) {
    return unwrapValidated(await fetchNextClassDay(this.catalogClient, signal), parseGenericObj)
  }

  async myEnrollments(signal?: AbortSignal, projectSports = false): Promise<Enrollment[]> {
    const items: Enrollment[] = []
    let after = ''
    for (let page = 0; page < 10; page++) {
      const rows = unwrapValidated(
        await fetchMyEnrollments(this.catalogClient, {
          after: after || undefined,
          limit: 100,
          include_term_order: 'true',
          project_sports: projectSports ? 'true' : undefined,
        }, signal),
        parseEnrollments,
      )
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
      const result = unwrapValidated(
        await fetchMySchedule(this.catalogClient, { term_id: termId, after: after || undefined, limit: 100 }, signal),
        parseSchedulePage,
      )
      items.push(...result.items)
      if (!result.next) return items
      if (result.next === after) throw new ApiError('incompatible')
      after = result.next
    }
    throw new ApiError('capacity_exceeded')
  }

  async reviews(query: Query, signal?: AbortSignal) {
    return unwrapValidated(await fetchReviewsList(this.reviewsClient, query, signal), parseReviewPage)
  }

  async review(id: string, signal?: AbortSignal) {
    return unwrapValidated(await fetchReviewDetail(this.reviewsClient, id, signal), parseReview)
  }

  async statistics(query: Query, signal?: AbortSignal) {
    return unwrapValidated(await fetchReviewStatistics(this.reviewsClient, query, signal), parseGenericObj)
  }

  async composer(query: Query, signal?: AbortSignal) {
    return unwrapValidated(await fetchReviewComposer(this.reviewsClient, query, signal), parseGenericObj)
  }

  async overview(signal?: AbortSignal) {
    return unwrapValidated(await fetchReviewOverview(this.reviewsClient, signal), parseGenericObj)
  }

  async myEntries(query: Query, signal?: AbortSignal) {
    return unwrapValidated(await fetchMyReviewEntries(this.reviewsClient, query, signal), parseReviewPage)
  }

  async publish(input: ReviewInput, key: string) {
    return unwrapValidated(await postPublishReview(this.reviewsClient, input, key), parseResult, { write: true })
  }

  async reply(parentId: string, input: ReviewInput, key: string) {
    return unwrapValidated(await postReplyReview(this.reviewsClient, parentId, input, key), parseResult, { write: true })
  }

  async vote(reviewId: string, vote: -1 | 0 | 1, key: string) {
    return unwrapValidated(await postVoteReview(this.reviewsClient, reviewId, vote, key), parseGenericObj, { write: true })
  }
}
