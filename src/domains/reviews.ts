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
