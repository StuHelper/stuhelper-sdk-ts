import { ApiError } from './errors.js'
import { segment, type HttpClient } from './transport/index.js'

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
  constructor(private readonly http: HttpClient) {}

  async list(box?: NotificationBox, cursor = '', signal?: AbortSignal) {
    const page = await this.http.json('/api/v1/notifications', parsePage, {
      query: { box, cursor: cursor || undefined, limit: 30 },
      signal,
    })
    return { items: page.items, next: page.next_cursor ?? '' }
  }

  summary(signal?: AbortSignal) {
    return this.http.json('/api/v1/notifications/unread-count', parseUnread, { signal })
  }

  read(id: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/notifications/${segment(id)}/read`, parseUnread, { method: 'POST', signal })
  }

  readAll(box?: NotificationBox, signal?: AbortSignal) {
    return this.http.json('/api/v1/notifications/read-all', parseUnread, {
      method: 'POST',
      query: box ? { box } : undefined,
      signal,
    })
  }
}
