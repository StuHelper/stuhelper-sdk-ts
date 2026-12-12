import * as v from 'valibot'
import { parseWith, rfc3339Schema } from './validators.js'
import type { components, operations } from './generated/favorites.gen.js'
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
            target_ids: ids,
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
