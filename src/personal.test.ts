import { ResourcesClient } from './resources.js'
import { AcademicClient } from './academic.js'
import { describe, expect, it } from 'vitest'
import type { components as Notifications } from './generated/notifications.gen.js'
import type { components as Favorites } from './generated/favorites.gen.js'
import { HttpClient } from './transport/index.js'
import { FavoritesClient } from './favorites.js'
import { NotificationsClient } from './notifications.js'

const unread = {
  count: 4,
  by_box: { interaction: 1, review: 2, verification: 1, system: 0 },
  by_type: { interaction: 1, business: 2, security: 0, account: 1 },
} satisfies Notifications['schemas']['Unread']
const item = {
  id: 'fav-1', kind: 'course', title: 'Linear Algebra', target_id: 'course-1',
  folder_id: 'folder-1', revision: 1, created_at: '2026-12-01T10:00:00Z',
} satisfies Favorites['schemas']['Item']

function response(json: unknown) {
  return new HttpClient(async () => ({ status: 200, headers: {}, json }))
}

describe('Personal data contracts', () => {
  it('accepts the server unread receipt for summary and both read actions', async () => {
    const api = new NotificationsClient(response(unread))
    await expect(api.summary()).resolves.toEqual(unread)
    await expect(api.read('notice')).resolves.toEqual(unread)
    await expect(api.readAll('review')).resolves.toEqual(unread)
  })

  it('rejects receipts with missing counts or invalid breakdowns', async () => {
    for (const json of [{ total: 4 }, { ...unread, by_box: {} }, { ...unread, count: -1 }]) {
      await expect(new NotificationsClient(response(json)).summary()).rejects.toMatchObject({ code: 'incompatible' })
    }
    await expect(new NotificationsClient(response({ total: 3 })).read('notice')).rejects.toMatchObject({ code: 'write_response_unrecognized' })
  })

  it('preserves favorite titles, detects invalid list rows and keeps the actual removal receipt', async () => {
    const page = { items: [item], next: 'a' }
    await expect(new FavoritesClient(response(page)).items()).resolves.toEqual(page)
    await expect(new FavoritesClient(response({ items: [{ ...item, title: undefined }] })).items())
      .rejects.toMatchObject({ code: 'incompatible' })
    const receipt = { removed: false, id: '' }
    await expect(new FavoritesClient(response(receipt)).remove('fav-1', { revision: 1 }, 'test')).resolves.toEqual(receipt)
    await expect(new FavoritesClient(response({})).remove('fav-1', { revision: 1 }, 'test'))
      .rejects.toMatchObject({ code: 'write_response_unrecognized' })
  })
})

it('encodes a single favorite target list with escaped commas inside ids', async () => {
  let query = ''
  const api = new FavoritesClient(new HttpClient(async request => {
    query = request.url
    return { status: 200, headers: {}, json: { items: [] } }
  }))
  await api.lookup('resource', ['a', ' ', 'b,c'])
  expect(query).toContain('target_ids=a,b%2Cc')
})

it('keeps notification read state and the server cursor and rejects invalid timestamps', async () => {
  const notice = {
    id: 'notice', type: 'interaction', source_module: 'reviews',
    title_key: 'notifications.interaction.reply',
    title_params: { content_id: 'review', content_name: 'Algebra', content_name_state: 'available' },
    count: 2, read_at: null, created_at: '2026-12-03T00:00:00Z',
    target: { kind: 'review', id: 'review' }, target_status: 'accessible',
  } satisfies Notifications['schemas']['Notification']
  await expect(new NotificationsClient(response({ items: [{...notice, count: 0}], next_cursor: '' })).list()).rejects.toMatchObject({code:'incompatible'})
  const page = { items: [notice], next_cursor: 'next' }
  await expect(new NotificationsClient(response(page)).list()).resolves.toEqual({ items: [notice], next: 'next' })
  await expect(new NotificationsClient(response({ ...page, items: [{ ...notice, read_at: true }] })).list())
    .rejects.toMatchObject({ code: 'incompatible' })
})

const folder = {
  id: 'main', name: 'Main', is_default: true, revision: 1, item_count: 1,
  kind_counts: { course: 1, teacher: 0, resource: 0 },
} satisfies Favorites['schemas']['Folder']

it('loads every folder past twenty pages and never returns a partial total on cursor cycles', async () => {
  let cycle = false
  const api = new FavoritesClient(new HttpClient(async req => {
    const n = Number(new URL(req.url, 'https://example.test').searchParams.get('after'))
    const next = n === 26 ? (cycle ? '2' : '') : String(n + 1)
    return { status: 200, headers: {}, json: { items: [{ ...folder, id: String(n) }], next } }
  }))
  const all = await api.allFolders()
  expect(all.map(f => f.id)).toEqual(Array.from({ length: 27 }, (_, index) => String(index)))
  cycle = true
  await expect(api.allFolders()).rejects.toMatchObject({ code: 'incompatible' })
})

it('partitions unique targets and drains each batch including short or empty intermediate pages', async () => {
  const targets = Array.from({ length: 203 }, (_, i) => 'id-' + i)
  const batches: number[] = []
  const api = new FavoritesClient(new HttpClient(async req => {
    const query = new URL(req.url, 'https://example.test').searchParams
    const ids = query.get('target_ids')!.split(',')
    const offset = Number(query.get('after'))
    if (!offset) batches.push(ids.length)
    const items = ids.slice(offset, offset + 10).map(id => ({ ...item, id, target_id: id }))
    const next = offset + 10 < ids.length ? String(offset + 10) : ''
    return { status: 200, headers: {}, json: { items: offset === 10 ? [] : items, next } }
  }))
  const found = await api.lookup('course', [...targets, '', 'id-14', 'id-202'])
  expect(batches).toEqual([100, 100, 3])
  expect(found.size).toBe(183)
  expect(found.has('id-99')).toBe(true)
  expect(found.has('id-202')).toBe(true)
  const looping = new FavoritesClient(response({ items: [], next: 'again' }))
  await expect(looping.lookup('teacher', ['x'])).rejects.toMatchObject({ code: 'incompatible' })
})

it('validates folder changes, notification deletion and preferences using server receipts', async () => {
  const prefs = { reply_enabled: true, like_enabled: false }
  const api = new FavoritesClient(response(folder))
  await expect(api.renameFolder('main', { name: 'Main', revision: 1 }, 'key')).resolves.toEqual(folder)
  await expect(new FavoritesClient(response({ id: 'main', removed: true })).deleteFolder('main', { revision: 1 }, 'key'))
    .resolves.toEqual({ id: 'main', removed: true })
  await expect(new NotificationsClient(response(unread)).remove('n')).resolves.toEqual(unread)
  await expect(new NotificationsClient(response(prefs)).preferences()).resolves.toEqual(prefs)
  await expect(new NotificationsClient(response(prefs)).savePreferences({ reply_enabled: true })).resolves.toEqual(prefs)
  await expect(new NotificationsClient(response({})).savePreferences({ reply_enabled: true }))
    .rejects.toMatchObject({ code: 'write_response_unrecognized' })
})

it('reads the provider resource counters and rejects missing fields', async () => {
  await expect(new ResourcesClient(response({resource_count: 7, published_count: 4})).mySummary())
    .resolves.toEqual({total: 7, published: 4})
  await expect(new ResourcesClient(response({})).mySummary()).rejects.toMatchObject({code:'incompatible'})
})

it('continues academic pagination past ten pages and detects cursor cycles', async () => {
  let n = 0
  const academic = new AcademicClient(new HttpClient(async () => ({
    status: 200, headers: {}, json: {items: [], next: ++n < 12 ? String(n) : ''},
  })))
  await expect(academic.mySchedule('term')).resolves.toEqual([])
  expect(n).toBe(12)
  n = 0
  const cyclic = new AcademicClient(new HttpClient(async () => ({
    status: 200, headers: {}, json: {items: [], next: String(++n % 2)},
  })))
  await expect(cyclic.mySchedule('term')).rejects.toMatchObject({ code: 'incompatible' })
  expect(n).toBe(3)
})

it('recognizes reserved closed-account labels without classifying ordinary names', async () => {
  const { closedAccountNumber } = await import('./validators.js')
  expect(closedAccountNumber('已注销用户#000123456789')).toBe('000123456789')
  expect(closedAccountNumber('已注销用户')).toBe('')
  expect(closedAccountNumber('Other#001')).toBeUndefined()
  expect(closedAccountNumber('已注销用户#')).toBeUndefined()
})
