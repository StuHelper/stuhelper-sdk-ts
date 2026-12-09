import type { Client } from 'openapi-fetch'
import { createPublicProfileBatcher, type BatcherOptions } from '../batch.js'
import type { components as ProfilesComponents, paths as ProfilesPaths } from '../generated/profiles.gen.js'
import { createApiClient, unwrapApiResponse, type ApiClientOptions } from '../transport/index.js'

export type { ProfilesComponents, ProfilesPaths }

export interface ProfilesDomain {
  client: Client<ProfilesPaths>
  createProfileBatcher: (batchOptions?: BatcherOptions) => ReturnType<typeof createPublicProfileBatcher>
}

export function createProfilesDomain(options: ApiClientOptions): ProfilesDomain {
  const client = createApiClient<ProfilesPaths>(options)
  return {
    client,
    createProfileBatcher(batchOptions) {
      return createPublicProfileBatcher(async (ids, signal) => {
        const result = await client.GET('/api/v1/profiles/lookup', {
          params: { query: { ids: ids.join(',') } },
          signal,
        })
        return unwrapApiResponse(result)
      }, batchOptions)
    },
  }
}
