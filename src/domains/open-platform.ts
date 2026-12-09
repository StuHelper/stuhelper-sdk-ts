import type { Client } from 'openapi-fetch'
import type { components as OpenPlatformComponents, paths as OpenPlatformPaths } from '../generated/open-platform.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { OpenPlatformComponents, OpenPlatformPaths }

export function createOpenPlatformDomain(options: ApiClientOptions): Client<OpenPlatformPaths> {
  return createApiClient<OpenPlatformPaths>(options)
}
