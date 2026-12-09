import type { Client } from 'openapi-fetch'
import type { components as ResourcesComponents, paths as ResourcesPaths } from '../generated/resources.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { ResourcesComponents, ResourcesPaths }

export function createResourcesDomain(options: ApiClientOptions): Client<ResourcesPaths> {
  return createApiClient<ResourcesPaths>(options)
}
