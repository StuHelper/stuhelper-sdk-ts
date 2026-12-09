import type { Client } from 'openapi-fetch'
import type { components as ContributionComponents, paths as ContributionPaths } from '../generated/contribution.gen.js'
import type { components as StorageComponents, paths as StoragePaths } from '../generated/storage.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { ContributionComponents, ContributionPaths, StorageComponents, StoragePaths }

export interface StorageDomain {
  storage: Client<StoragePaths>
  contribution: Client<ContributionPaths>
}

export function createStorageDomain(options: ApiClientOptions): StorageDomain {
  return {
    storage: createApiClient<StoragePaths>(options),
    contribution: createApiClient<ContributionPaths>(options),
  }
}
