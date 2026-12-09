import type { Client } from 'openapi-fetch'
import type { components as ModerationComponents, paths as ModerationPaths } from '../generated/moderation.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { ModerationComponents, ModerationPaths }

export function createModerationDomain(options: ApiClientOptions): Client<ModerationPaths> {
  return createApiClient<ModerationPaths>(options)
}
