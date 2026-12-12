import * as v from 'valibot'
import { ApiError } from './errors.js'
import { parseWith, rfc3339Schema } from './validators.js'
import type { components, operations } from './generated/favorites.gen.js'
import {
  createFavoritesDomain,
  fetchFavoriteFolders,
  fetchFavoriteItems,
  postFavoriteFolder,
  postFavoriteFolderDelete,
  postFavoriteFolderRename,
  postFavoriteItem,
  postFavoriteItemMove,
  postFavoriteItemRemove,
} from './domains/favorites.js'
import { unwrapValidated, type HttpClient } from './transport/index.js'

type Schemas = components['schemas']
export type Favorite = Schemas['Item']
export type FavoriteKind = Favorite['kind']
export type Folder = Schemas['Folder']
export type FavoriteQuery = Omit<NonNullable<operations['listFavorites']['parameters']['query']>, 'target_ids'>
export type FavoriteSort = NonNullable<FavoriteQuery['sort']>

const id = v.pipe(v.string(), v.minLength(1))
const count = v.pipe(v.number(), v.integer(), v.minValue(0))
const revision = v.pipe(v.number(), v.integer(), v.minValue(1))
const folder = v.object({
  id, name: v.string(), is_default: v.boolean(), revision, item_count: count,
  kind_counts: v.object({ course: count, teacher: count, resource: count }),
})
const item = v.object({
  id, kind: v.picklist(['course', 'teacher', 'resource']), title: v.string(),
  target_id: id, folder_id: id, revision, created_at: rfc3339Schema,
})
const folders = v.object({ items: v.array(folder), next: v.optional(v.string()) })
const items = v.object({ items: v.array(item), next: v.optional(v.string()) })
const removed = v.object({ id: v.string(), removed: v.boolean() })

const parseFolder = (value: unknown): Folder => parseWith(folder, value, 'incompatible')
const parseItem = (value: unknown): Favorite => parseWith(item, value, 'incompatible')
const parseFolders = (value: unknown): Schemas['Folders'] => parseWith(folders, value, 'incompatible')
const parseItems = (value: unknown): Schemas['Items'] => parseWith(items, value, 'incompatible')
const parseRemoved = (value: unknown): Schemas['Removed'] => parseWith(removed, value, 'incompatible')

export const favoritePageSize = 100

// Counts and per-target lookup results are only meaningful after the final page.
async function collectPages<T>(fetch: (after: string) => Promise<{ items: T[]; next?: string }>): Promise<T[]> {
  const seen = new Set<string>()
  const rows: T[] = []
  let after = ''
  do {
    if (seen.has(after)) throw new ApiError('incompatible')
    seen.add(after)
    const page = await fetch(after)
    rows.push(...page.items)
    after = page.next ?? ''
  } while (after)
  return rows
}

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

  allFolders(signal?: AbortSignal): Promise<Folder[]> {
    return collectPages(after => this.folders(after, signal))
  }

  async items(query: FavoriteQuery = {}, signal?: AbortSignal) {
    return unwrapValidated(await fetchFavoriteItems(this.client, { limit: 30, ...query }, signal), parseItems)
  }

  async lookup(kind: FavoriteKind, targets: string[], signal?: AbortSignal): Promise<Map<string, Favorite>> {
    const found = new Map<string, Favorite>()
    const unique = [...new Set(targets.filter(id => id.trim()))]
    for (let start = 0; start < unique.length; start += favoritePageSize) {
      const ids = unique.slice(start, start + favoritePageSize)
      const items = await collectPages(async after => unwrapValidated(
        await fetchFavoriteItems(this.client, { kind, target_ids: ids, limit: favoritePageSize, after: after || undefined }, signal),
        parseItems,
      ))
      for (const item of items) found.set(item.target_id, item)
    }
    return found
  }

  async createFolder(body: { name: string }, key: string) {
    return unwrapValidated(await postFavoriteFolder(this.client, body, key), parseFolder, { write: true })
  }

  async renameFolder(id: string, body: Schemas['Rename'], key: string) {
    return unwrapValidated(await postFavoriteFolderRename(this.client, id, body, key), parseFolder, { write: true })
  }

  async deleteFolder(id: string, body: Schemas['Revision'], key: string) {
    return unwrapValidated(await postFavoriteFolderDelete(this.client, id, body, key), parseRemoved, { write: true })
  }

  async add(body: Schemas['Add'], key: string) {
    return unwrapValidated(await postFavoriteItem(this.client, body, key), parseItem, { write: true })
  }

  async move(id: string, body: { folder_id: string; revision: number }, key: string) {
    return unwrapValidated(await postFavoriteItemMove(this.client, id, body, key), parseItem, { write: true })
  }

  async remove(id: string, body: { revision: number }, key: string) {
    return unwrapValidated(await postFavoriteItemRemove(this.client, id, body, key), parseRemoved, { write: true })
  }
}
