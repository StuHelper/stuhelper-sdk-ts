import type { Client } from 'openapi-fetch'
import type { components as NotificationsComponents, paths as NotificationsPaths } from '../generated/notifications.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { NotificationsComponents, NotificationsPaths }

export function createNotificationsDomain(options: ApiClientOptions): Client<NotificationsPaths> {
  return createApiClient<NotificationsPaths>(options)
}

export function fetchNotificationsList(
  client: Client<NotificationsPaths>,
  query: { box?: 'interaction' | 'review' | 'verification' | 'system'; cursor?: string; limit?: number },
  signal?: AbortSignal,
) {
  return client.GET('/api/v1/notifications', { params: { query }, signal })
}

export function fetchNotificationsUnreadSummary(client: Client<NotificationsPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/notifications/unread-count', { signal })
}

export function postNotificationRead(client: Client<NotificationsPaths>, id: string, signal?: AbortSignal) {
  return client.POST('/api/v1/notifications/{id}/read', { params: { path: { id } }, signal })
}

export function postNotificationsReadAll(
  client: Client<NotificationsPaths>,
  box?: 'interaction' | 'review' | 'verification' | 'system',
  signal?: AbortSignal,
) {
  return client.POST('/api/v1/notifications/read-all', { params: { query: box ? { box } : undefined }, signal })
}

export function fetchNotificationPreferences(client: Client<NotificationsPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/notifications/preferences', { signal })
}

export function putNotificationPreferences(
  client: Client<NotificationsPaths>,
  body: { reply_enabled?: boolean; like_enabled?: boolean },
  signal?: AbortSignal,
) {
  return client.PUT('/api/v1/notifications/preferences', { body, signal })
}

export function deleteNotification(client: Client<NotificationsPaths>, id: string, signal?: AbortSignal) {
  return client.DELETE('/api/v1/notifications/{id}', { params: { path: { id } }, signal })
}
