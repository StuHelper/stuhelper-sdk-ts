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
  await api.lookup('resource', ['a', 'b,c'])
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
  const page = { items: [notice], next_cursor: 'next' }
  await expect(new NotificationsClient(response(page)).list()).resolves.toEqual({ items: [notice], next: 'next' })
  await expect(new NotificationsClient(response({ ...page, items: [{ ...notice, read_at: true }] })).list())
    .rejects.toMatchObject({ code: 'incompatible' })
})
