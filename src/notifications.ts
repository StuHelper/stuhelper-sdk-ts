import * as v from 'valibot'
import { parseWith, rfc3339Schema } from './validators.js'
import type { components } from './generated/notifications.gen.js'
import {
  createNotificationsDomain,
  deleteNotification,
  fetchNotificationPreferences,
  putNotificationPreferences,
  fetchNotificationsList,
  fetchNotificationsUnreadSummary,
  postNotificationRead,
  postNotificationsReadAll,
} from './domains/notifications.js'
import { unwrapValidated, type HttpClient } from './transport/index.js'

export const notificationBoxes = ['interaction', 'review', 'verification', 'system'] as const
type Schemas = components['schemas']
export type NotificationBox = Schemas['Box']
export type NotificationItem = Schemas['Notification']
export type UnreadSummary = Schemas['Unread']

export type NotificationPreferences = Schemas['Preferences']
export type NotificationPreferencesUpdate = Schemas['PreferencesUpdate']

const preferences = v.object({ reply_enabled: v.boolean(), like_enabled: v.boolean() })
const parsePreferences = (value: unknown): NotificationPreferences => parseWith(preferences, value, 'incompatible')

const count = v.pipe(v.number(), v.integer(), v.minValue(0))
const unread = v.object({
  count,
  by_box: v.object({ interaction: count, review: count, verification: count, system: count }),
  by_type: v.object({ interaction: count, business: count, security: count, account: count }),
})
const notification = v.object({
  id: v.string(), type: v.picklist(['interaction', 'business', 'security', 'account']),
  source_module: v.string(), target: v.object({ kind: v.string(), id: v.string() }),
  title_key: v.string(), title_params: v.record(v.string(), v.string()),
  created_at: rfc3339Schema, updated_at: v.optional(rfc3339Schema), read_at: v.nullable(rfc3339Schema),
  target_status: v.picklist(['accessible', 'inaccessible', 'unavailable']), count: v.pipe(v.number(), v.integer(), v.minValue(1)),
})
const page = v.object({ items: v.array(notification), next_cursor: v.string() })

function parsePage(value: unknown): Schemas['Page'] {
  return parseWith(page, value, 'incompatible') as Schemas['Page']
}

function parseUnread(value: unknown): UnreadSummary {
  return parseWith(unread, value, 'incompatible')
}

export class NotificationsClient {
  private readonly client: ReturnType<typeof createNotificationsDomain>

  constructor(http: HttpClient) {
    this.client = createNotificationsDomain(http.apiClientOptions())
  }

  async list(box?: NotificationBox, cursor = '', signal?: AbortSignal) {
    const page = unwrapValidated(
      await fetchNotificationsList(this.client, { box, cursor: cursor || undefined, limit: 30 }, signal),
      parsePage,
    )
    return { items: page.items, next: page.next_cursor }
  }

  async summary(signal?: AbortSignal) {
    return unwrapValidated(await fetchNotificationsUnreadSummary(this.client, signal), parseUnread)
  }

  async read(id: string, signal?: AbortSignal) {
    return unwrapValidated(await postNotificationRead(this.client, id, signal), parseUnread, { write: true })
  }

  async readAll(box?: NotificationBox, signal?: AbortSignal) {
    return unwrapValidated(await postNotificationsReadAll(this.client, box, signal), parseUnread, { write: true })
  }

  async remove(id: string, signal?: AbortSignal) {
    return unwrapValidated(await deleteNotification(this.client, id, signal), parseUnread, { write: true })
  }

  async preferences(signal?: AbortSignal) {
    return unwrapValidated(await fetchNotificationPreferences(this.client, signal), parsePreferences)
  }

  async savePreferences(body: NotificationPreferencesUpdate, signal?: AbortSignal) {
    return unwrapValidated(await putNotificationPreferences(this.client, body, signal), parsePreferences, { write: true })
  }
}
