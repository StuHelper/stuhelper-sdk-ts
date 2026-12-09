import type { Client } from 'openapi-fetch'
import type { components as SessionComponents, paths as SessionPaths } from '../generated/session.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { SessionComponents, SessionPaths }

export function createSessionDomain(options: ApiClientOptions): Client<SessionPaths> {
  return createApiClient<SessionPaths>(options)
}
