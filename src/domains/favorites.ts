import type { Client } from 'openapi-fetch'
import type { components as FavoritesComponents, paths as FavoritesPaths } from '../generated/favorites.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { FavoritesComponents, FavoritesPaths }

export function createFavoritesDomain(options: ApiClientOptions): Client<FavoritesPaths> {
  return createApiClient<FavoritesPaths>(options)
}

export function fetchFavoriteFolders(client: Client<FavoritesPaths>, query: { after?: string; limit?: number }, signal?: AbortSignal) {
  return client.GET('/api/v1/favorites/folders', { params: { query }, signal })
}

export function fetchFavoriteItems(client: Client<FavoritesPaths>, query: Record<string, unknown>, signal?: AbortSignal) {
  return client.GET('/api/v1/favorites/items', { params: { query: query as never }, signal })
}

export function postFavoriteFolder(client: Client<FavoritesPaths>, body: { name: string }, key: string) {
  return client.POST('/api/v1/favorites/folders', {
    params: { header: { 'Idempotency-Key': key } },
    body,
  })
}

export function postFavoriteItem(client: Client<FavoritesPaths>, body: { kind: string; target_id: string; folder_id?: string }, key: string) {
  return client.POST('/api/v1/favorites/items', {
    params: { header: { 'Idempotency-Key': key } },
    body: body as never,
  })
}

export function postFavoriteItemMove(client: Client<FavoritesPaths>, id: string, body: { folder_id: string; revision: number }, key: string) {
  return client.POST('/api/v1/favorites/items/{id}/move', {
    params: { path: { id }, header: { 'Idempotency-Key': key } },
    body,
  })
}

export function postFavoriteItemRemove(client: Client<FavoritesPaths>, id: string, body: { revision: number }, key: string) {
  return client.POST('/api/v1/favorites/items/{id}/remove', {
    params: { path: { id }, header: { 'Idempotency-Key': key } },
    body,
  })
}
