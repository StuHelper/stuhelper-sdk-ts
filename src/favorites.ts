import { ApiError } from './errors.js'
import {
  createFavoritesDomain,
  fetchFavoriteFolders,
  fetchFavoriteItems,
  postFavoriteFolder,
  postFavoriteItem,
  postFavoriteItemMove,
  postFavoriteItemRemove,
} from './domains/favorites.js'
import { unwrapValidated, type HttpClient } from './transport/index.js'

export type FavoriteKind = 'course' | 'teacher' | 'resource' | 'review'
export type FavoriteSort = 'newest' | 'name'

export interface Folder {
  id: string
  name: string
  revision: number
  is_default?: boolean
  [key: string]: unknown
}

export interface Favorite {
  id: string
  kind: FavoriteKind
  target_id: string
  target_name?: string
  folder_id?: string
  revision: number
  created_at?: string
  [key: string]: unknown
}

export interface FavoriteQuery {
  kind?: FavoriteKind
  folder_id?: string
  q?: string
  sort?: FavoriteSort
  after?: string
  limit?: number
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0

function parseFolder(v: unknown): Folder {
  if (!isObj(v) || !isStr(v.id) || typeof v.name !== 'string' || typeof v.revision !== 'number') throw new ApiError('incompatible')
  return v as Folder
}

function parseFolders(v: unknown): { items: Folder[]; next?: string } {
  if (!isObj(v) || !Array.isArray(v.items)) throw new ApiError('incompatible')
  return v as { items: Folder[]; next?: string }
}

function parseItem(v: unknown): Favorite {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.target_id) || typeof v.revision !== 'number') throw new ApiError('incompatible')
  return v as Favorite
}

function parseItems(v: unknown): { items: Favorite[]; next?: string } {
  if (!isObj(v) || !Array.isArray(v.items)) throw new ApiError('incompatible')
  return v as { items: Favorite[]; next?: string }
}

function parseRemoved(v: unknown): { removed: boolean } {
  if (!isObj(v)) throw new ApiError('incompatible')
  return { removed: true }
}

export const favoritePageSize = 100

export class FavoritesClient {
  private readonly client: ReturnType<typeof createFavoritesDomain>

  constructor(http: HttpClient) {
    this.client = createFavoritesDomain(http.apiClientOptions())
  }

  async folders(after = '', signal?: AbortSignal) {
    return unwrapValidated(
      await fetchFavoriteFolders(this.client, { after: after || undefined, limit: favoritePageSize }, signal),
      parseFolders,
    )
  }

  async allFolders(signal?: AbortSignal): Promise<Folder[]> {
    const rows: Folder[] = []
    let after = ''
    for (let page = 0; page < 20; page++) {
      const result = await this.folders(after, signal)
      rows.push(...result.items)
      if (!result.next || result.next === after) return rows
      after = result.next
    }
    return rows
  }

  async items(query: FavoriteQuery = {}, signal?: AbortSignal) {
    return unwrapValidated(await fetchFavoriteItems(this.client, { limit: 30, ...query }, signal), parseItems)
  }

  async lookup(kind: FavoriteKind, targets: string[], signal?: AbortSignal): Promise<Map<string, Favorite>> {
    const found = new Map<string, Favorite>()
    const unique = [...new Set(targets.filter(Boolean))]
    for (let start = 0; start < unique.length; start += favoritePageSize) {
      const ids = unique.slice(start, start + favoritePageSize)
      let after = ''
      for (let page = 0; page < 5; page++) {
        const result = unwrapValidated(
          await fetchFavoriteItems(this.client, {
            kind,
            target_ids: ids.join(','),
            limit: favoritePageSize,
            after: after || undefined,
          }, signal),
          parseItems,
        )
        for (const item of result.items) found.set(item.target_id, item)
        if (!result.next || result.next === after) break
        after = result.next
      }
    }
    return found
  }

  async createFolder(body: { name: string }, key: string) {
    return unwrapValidated(await postFavoriteFolder(this.client, body, key), parseFolder, { write: true })
  }

  async add(body: { kind: FavoriteKind; target_id: string; folder_id?: string }, key: string) {
    return unwrapValidated(await postFavoriteItem(this.client, body, key), parseItem, { write: true })
  }

  async move(id: string, body: { folder_id: string; revision: number }, key: string) {
    return unwrapValidated(await postFavoriteItemMove(this.client, id, body, key), parseItem, { write: true })
  }

  async remove(id: string, body: { revision: number }, key: string) {
    return unwrapValidated(await postFavoriteItemRemove(this.client, id, body, key), parseRemoved, { write: true })
  }
}
