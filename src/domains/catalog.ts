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

export function fetchCatalogDirectory(client: Client<CatalogPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/catalog/directory', { params: { query: query as never }, signal })
}

export function fetchCatalogFilterOptions(client: Client<CatalogPaths>, query: { kind: 'course' | 'teacher'; school_id?: string }, signal?: AbortSignal) {
  return client.GET('/api/v1/catalog/filter-options', { params: { query: query as never }, signal })
}

export function fetchCatalogObject(client: Client<CatalogPaths>, id: string, signal?: AbortSignal) {
  return client.GET('/api/v1/catalog/objects/{id}', { params: { path: { id } }, signal })
}

export function fetchCatalogObjectSummary(client: Client<CatalogPaths>, id: string, signal?: AbortSignal) {
  return client.GET('/api/v1/catalog/objects/{id}/summary', { params: { path: { id } }, signal })
}

export function fetchRecentCourses(client: Client<CatalogPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/catalog/me/recent-courses', { signal })
}

export function putRecentCourse(client: Client<CatalogPaths>, id: string) {
  return client.PUT('/api/v1/catalog/me/recent-courses/{id}', {
    params: { path: { id } },
    body: {} as never,
  })
}

export function fetchNextClassDay(client: Client<CatalogPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/catalog/me/next-class-day', { signal })
}

export function fetchMyEnrollments(client: Client<CatalogPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/catalog/me/enrollments', { params: { query: query as never }, signal })
}

export function fetchMySchedule(client: Client<CatalogPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/catalog/me/schedule', { params: { query: query as never }, signal })
}
