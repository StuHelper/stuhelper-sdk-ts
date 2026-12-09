import type { Client } from 'openapi-fetch'
import type { components as SearchComponents, paths as SearchPaths } from '../generated/search.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { SearchComponents, SearchPaths }

export function createSearchDomain(options: ApiClientOptions): Client<SearchPaths> {
  return createApiClient<SearchPaths>(options)
}
