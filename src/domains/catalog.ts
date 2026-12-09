import type { Client } from 'openapi-fetch'
import { createCatalogObjectBatcher, type BatcherOptions } from '../batch.js'
import type { components as CatalogComponents, paths as CatalogPaths } from '../generated/catalog.gen.js'
import { createApiClient, unwrapApiResponse, type ApiClientOptions } from '../transport/index.js'

export type { CatalogComponents, CatalogPaths }

export interface CatalogDomain {
  client: Client<CatalogPaths>
  createObjectBatcher: (batchOptions?: BatcherOptions) => ReturnType<typeof createCatalogObjectBatcher>
}

export function createCatalogDomain(options: ApiClientOptions): CatalogDomain {
  const client = createApiClient<CatalogPaths>(options)
  return {
    client,
    createObjectBatcher(batchOptions) {
      return createCatalogObjectBatcher(async (ids, signal) => {
        const result = await client.GET('/api/v1/catalog/objects/lookup', {
          params: { query: { ids: ids.join(',') } },
          signal,
        })
        return unwrapApiResponse(result)
      }, batchOptions)
    },
  }
}
