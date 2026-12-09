import type { Client } from 'openapi-fetch'
import type { components as GroupsComponents, paths as GroupsPaths } from '../generated/groups.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { GroupsComponents, GroupsPaths }

export function createGroupsDomain(options: ApiClientOptions): Client<GroupsPaths> {
  return createApiClient<GroupsPaths>(options)
}
