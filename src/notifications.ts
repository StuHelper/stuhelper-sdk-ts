import { ApiError } from './errors.js'
import {
  createNotificationsDomain,
  fetchNotificationsList,
  fetchNotificationsUnreadSummary,
  postNotificationRead,
  postNotificationsReadAll,
} from './domains/notifications.js'
import { unwrapValidated, type HttpClient } from './transport/index.js'

export const notificationBoxes = ['interaction', 'review', 'verification', 'system'] as const
export type NotificationBox = (typeof notificationBoxes)[number]

export interface NotificationItem {
  id: string
  box: NotificationBox
  title_key: string
  title_params?: Record<string, unknown>
  read: boolean
  created_at: string
  target?: { kind: string; id: string }
  [key: string]: unknown
}

export interface UnreadSummary {
  total: number
  boxes?: Record<string, number>
  [key: string]: unknown
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function parsePage(v: unknown): { items: NotificationItem[]; next_cursor?: string } {
  if (!isObj(v) || !Array.isArray(v.items)) throw new ApiError('incompatible')
  return v as { items: NotificationItem[]; next_cursor?: string }
}

function parseUnread(v: unknown): UnreadSummary {
  if (!isObj(v) || typeof v.total !== 'number') throw new ApiError('incompatible')
  return v as UnreadSummary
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
    return { items: page.items, next: page.next_cursor ?? '' }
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
}
