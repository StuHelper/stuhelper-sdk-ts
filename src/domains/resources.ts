import type { Client } from 'openapi-fetch'
import type { components as ResourcesComponents, paths as ResourcesPaths } from '../generated/resources.gen.js'
import { createApiClient, segment, type ApiClientOptions } from '../transport/index.js'

export type { ResourcesComponents, ResourcesPaths }

export function createResourcesDomain(options: ApiClientOptions): Client<ResourcesPaths> {
  return createApiClient<ResourcesPaths>(options)
}

export function fetchResourceCategories(client: Client<ResourcesPaths>, limit = 100, signal?: AbortSignal) {
  return client.GET('/api/v1/resources/categories', { params: { query: { limit: String(limit) } }, signal })
}

export function fetchResourcesList(client: Client<ResourcesPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/resources', { params: { query: query as never }, signal })
}

export function fetchOwnResourcesList(client: Client<ResourcesPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/resources/me', { params: { query: query as never }, signal })
}

export function fetchOwnResourcesSummary(client: Client<ResourcesPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/resources/me/summary', { signal })
}

export function fetchResourceItem(client: Client<ResourcesPaths>, id: string, signal?: AbortSignal) {
  return client.GET('/api/v1/resources/items/{id}', { params: { path: { id } }, signal })
}

export function fetchResourceDirectories(client: Client<ResourcesPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/resources/directories', { params: { query: query as never }, signal })
}

export function resourceDownloadPath(id: string): string {
  return `/api/v1/resources/items/${segment(id)}/download`
}

export function resourcePreviewPath(id: string): string {
  return `/api/v1/resources/items/${segment(id)}/preview`
}
