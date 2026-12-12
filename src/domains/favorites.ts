import type { Client } from 'openapi-fetch'
import type { components as FavoritesComponents, operations, paths as FavoritesPaths } from '../generated/favorites.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { FavoritesComponents, FavoritesPaths }

export function createFavoritesDomain(options: ApiClientOptions): Client<FavoritesPaths> {
  return createApiClient<FavoritesPaths>(options)
}

export function fetchFavoriteFolders(client: Client<FavoritesPaths>, query: { after?: string; limit?: number }, signal?: AbortSignal) {
  return client.GET('/api/v1/favorites/folders', { params: { query }, signal })
}

export function fetchFavoriteItems(client: Client<FavoritesPaths>, query: NonNullable<operations['listFavorites']['parameters']['query']>, signal?: AbortSignal) {
  return client.GET('/api/v1/favorites/items', {
    params: { query }, signal,
    querySerializer: { array: { style: 'form', explode: false } },
  })
}

export function postFavoriteFolder(client: Client<FavoritesPaths>, body: { name: string }, key: string) {
  return client.POST('/api/v1/favorites/folders', {
    params: { header: { 'Idempotency-Key': key } },
    body,
  })
}

export function postFavoriteItem(client: Client<FavoritesPaths>, body: FavoritesComponents['schemas']['Add'], key: string) {
  return client.POST('/api/v1/favorites/items', {
    params: { header: { 'Idempotency-Key': key } },
    body,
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

export function postFavoriteFolderRename(client: Client<FavoritesPaths>, id: string, body: FavoritesComponents['schemas']['Rename'], key: string) {
  return client.POST('/api/v1/favorites/folders/{id}/rename', {
    params: { path: { id }, header: { 'Idempotency-Key': key } }, body,
  })
}

export function postFavoriteFolderDelete(client: Client<FavoritesPaths>, id: string, body: FavoritesComponents['schemas']['Revision'], key: string) {
  return client.POST('/api/v1/favorites/folders/{id}/delete', {
    params: { path: { id }, header: { 'Idempotency-Key': key } }, body,
  })
}
