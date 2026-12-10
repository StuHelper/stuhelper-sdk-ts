import type { Client } from 'openapi-fetch'
import { createReviewSummaryBatcher, type BatcherOptions } from '../batch.js'
import type { components as ReviewsComponents, paths as ReviewsPaths } from '../generated/reviews.gen.js'
import { textEncodingHeader, textEncodingVersion } from '../text-encoding.js'
import { createApiClient, unwrapApiResponse, type ApiClientOptions } from '../transport/index.js'

export type { ReviewsComponents, ReviewsPaths }

export interface ReviewsDomain {
  client: Client<ReviewsPaths>
  createSummaryBatcher: (
    kind: 'course' | 'teacher',
    options?: BatcherOptions & { includeCharts?: boolean },
  ) => ReturnType<typeof createReviewSummaryBatcher>
}

export function createReviewsDomain(options: ApiClientOptions): ReviewsDomain {
  const client = createApiClient<ReviewsPaths>({
    ...options,
    defaultHeaders: () => ({
      [textEncodingHeader]: textEncodingVersion,
      ...options.defaultHeaders?.(),
    }),
  })
  return {
    client,
    createSummaryBatcher(kind, batchOptions) {
      return createReviewSummaryBatcher(async (ids, signal) => {
        const result = await client.GET('/api/v1/reviews/summaries', {
          params: {
            query: {
              kind,
              ids: ids.join(','),
              ...(batchOptions?.includeCharts !== undefined ? { include_charts: batchOptions.includeCharts } : {}),
            },
          },
          signal,
        })
        return unwrapApiResponse(result)
      }, batchOptions)
    },
  }
}

export function fetchReviewsList(client: Client<ReviewsPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/reviews', { params: { query: query as never }, signal })
}

export function fetchReviewDetail(client: Client<ReviewsPaths>, id: string, signal?: AbortSignal) {
  return client.GET('/api/v1/reviews/{id}', {
    params: { path: { id }, query: { include_appends: true } as never },
    signal,
  })
}

export function fetchReviewStatistics(client: Client<ReviewsPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/reviews/statistics', { params: { query: query as never }, signal })
}

export function fetchReviewComposer(client: Client<ReviewsPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/reviews/compose', { params: { query: query as never }, signal })
}

export function fetchReviewOverview(client: Client<ReviewsPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/reviews/me/overview', { signal })
}

export function fetchMyReviewEntries(client: Client<ReviewsPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/reviews/me/entries', { params: { query: query as never }, signal })
}

export function postPublishReview(client: Client<ReviewsPaths>, body: Record<string, unknown>, key: string) {
  return client.POST('/api/v1/reviews', {
    params: { header: { 'Idempotency-Key': key } },
    body: body as never,
  })
}

export function postReplyReview(client: Client<ReviewsPaths>, id: string, body: Record<string, unknown>, key: string) {
  return client.POST('/api/v1/reviews/{id}/replies', {
    params: { path: { id }, header: { 'Idempotency-Key': key } },
    body: body as never,
  })
}

export function postVoteReview(client: Client<ReviewsPaths>, id: string, vote: -1 | 0 | 1, key: string) {
  return client.POST('/api/v1/reviews/{id}/actions', {
    params: { path: { id }, header: { 'Idempotency-Key': key } },
    body: { action: 'vote', vote } as never,
  })
}
