import type { Client } from 'openapi-fetch'
import type { components as FavoritesComponents, paths as FavoritesPaths } from '../generated/favorites.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { FavoritesComponents, FavoritesPaths }

export function createFavoritesDomain(options: ApiClientOptions): Client<FavoritesPaths> {
  return createApiClient<FavoritesPaths>(options)
}
