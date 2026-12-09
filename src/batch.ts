import { create, indexedResolver, windowedFiniteBatchScheduler, type Batcher } from '@yornaath/batshit'
import type { components as CatalogComponents } from './generated/catalog.gen.js'
import type { components as ProfilesComponents } from './generated/profiles.gen.js'
import type { components as ReviewsComponents } from './generated/reviews.gen.js'

export type CatalogBatchObject = CatalogComponents['schemas']['Object']
export type ReviewBatchSummary = ReviewsComponents['schemas']['ReviewSummary']
export type PublicProfileBatchSummary = ProfilesComponents['schemas']['PublicProfileSummary']

export interface BatcherOptions {
  /** Micro-batch aggregation window in milliseconds (default 10 ms). */
  windowMs?: number
  /** Maximum unique IDs per HTTP batch request (default 100). */
  maxBatchSize?: number
}

export const defaultBatchWindowMs = 10
export const defaultMaxBatchSize = 100

function normalizeBatchOptions(options: BatcherOptions = {}) {
  const windowMs = Math.max(0, options.windowMs ?? defaultBatchWindowMs)
  const maxBatchSize = Math.min(defaultMaxBatchSize, Math.max(1, options.maxBatchSize ?? defaultMaxBatchSize))
  return { windowMs, maxBatchSize }
}

/**
 * Micro-batcher for GET /api/v1/catalog/objects/lookup?ids=...
 * Coalesces concurrent course/teacher/department/school summary reads within 10ms (up to 100 IDs).
 */
export function createCatalogObjectBatcher(
  fetchBatch: (ids: readonly string[], signal: AbortSignal) => Promise<{ items: CatalogBatchObject[]; missing_ids?: string[] }>,
  options?: BatcherOptions,
): Batcher<Record<string, CatalogBatchObject>, string, CatalogBatchObject | null> {
  const { windowMs, maxBatchSize } = normalizeBatchOptions(options)
  return create({
    name: 'stuhelper.catalog.objects.lookup',
    scheduler: windowedFiniteBatchScheduler({ windowMs, maxBatchSize }),
    fetcher: async (ids: string[], signal: AbortSignal) => {
      const index: Record<string, CatalogBatchObject> = Object.create(null)
      if (ids.length === 0 || signal.aborted) return index
      const response = await fetchBatch(ids, signal)
      for (const item of response.items) {
        index[item.id] = item
      }
      return index
    },
    resolver: indexedResolver<Record<string, CatalogBatchObject>, string>(),
  })
}

/**
 * Micro-batcher for GET /api/v1/reviews/summaries?kind=course|teacher&ids=...
 * Coalesces concurrent 5-dimension rating summary reads within 10ms (up to 100 IDs).
 */
export function createReviewSummaryBatcher(
  fetchBatch: (
    ids: readonly string[],
    signal: AbortSignal,
  ) => Promise<{ items: ReviewBatchSummary[] }>,
  options?: BatcherOptions,
): Batcher<Record<string, ReviewBatchSummary>, string, ReviewBatchSummary | null> {
  const { windowMs, maxBatchSize } = normalizeBatchOptions(options)
  return create({
    name: 'stuhelper.reviews.summaries',
    scheduler: windowedFiniteBatchScheduler({ windowMs, maxBatchSize }),
    fetcher: async (ids: string[], signal: AbortSignal) => {
      const index: Record<string, ReviewBatchSummary> = Object.create(null)
      if (ids.length === 0 || signal.aborted) return index
      const response = await fetchBatch(ids, signal)
      for (const item of response.items) {
        index[item.target_id] = item
      }
      return index
    },
    resolver: indexedResolver<Record<string, ReviewBatchSummary>, string>(),
  })
}

/**
 * Micro-batcher for GET /api/v1/profiles/lookup?ids=...
 * Coalesces concurrent public nickname/avatar summary reads within 10ms (up to 100 IDs).
 */
export function createPublicProfileBatcher(
  fetchBatch: (
    ids: readonly string[],
    signal: AbortSignal,
  ) => Promise<{ items: PublicProfileBatchSummary[]; missing_ids?: string[] }>,
  options?: BatcherOptions,
): Batcher<Record<string, PublicProfileBatchSummary>, string, PublicProfileBatchSummary | null> {
  const { windowMs, maxBatchSize } = normalizeBatchOptions(options)
  return create({
    name: 'stuhelper.profiles.lookup',
    scheduler: windowedFiniteBatchScheduler({ windowMs, maxBatchSize }),
    fetcher: async (ids: string[], signal: AbortSignal) => {
      const index: Record<string, PublicProfileBatchSummary> = Object.create(null)
      if (ids.length === 0 || signal.aborted) return index
      const response = await fetchBatch(ids, signal)
      for (const item of response.items) {
        index[item.id] = item
      }
      return index
    },
    resolver: indexedResolver<Record<string, PublicProfileBatchSummary>, string>(),
  })
}
