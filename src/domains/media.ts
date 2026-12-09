import type { Client } from 'openapi-fetch'
import type { components as MediaComponents, paths as MediaPaths } from '../generated/media.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { MediaComponents, MediaPaths }

export function createMediaDomain(options: ApiClientOptions): Client<MediaPaths> {
  return createApiClient<MediaPaths>(options)
}
