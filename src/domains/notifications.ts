import type { Client } from 'openapi-fetch'
import type { components as NotificationsComponents, paths as NotificationsPaths } from '../generated/notifications.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { NotificationsComponents, NotificationsPaths }

export function createNotificationsDomain(options: ApiClientOptions): Client<NotificationsPaths> {
  return createApiClient<NotificationsPaths>(options)
}
