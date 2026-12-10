import type { Client } from 'openapi-fetch'
import type { components as ContributionComponents, paths as ContributionPaths } from '../generated/contribution.gen.js'
import type { components as StorageComponents, paths as StoragePaths } from '../generated/storage.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'
import {
  createContributionClient,
  createCustodyClient,
  type ContributionClient,
  type CustodyClient,
} from './storage-utils.js'

export type { ContributionComponents, ContributionPaths, StorageComponents, StoragePaths }
export {
  defaultQuotaUnit,
  formatBytes,
  formatQuotaInput,
  parseQuotaBytes,
  type QuotaUnit,
} from './capacity.js'
export {
  ContributionError,
  createContributionClient,
  createCustodyClient,
  CustodyError,
  parseCandidates,
  parseContribution,
  parseCustodyBinding,
  parseCustodyPage,
  parseCustodyPolicy,
  parseMetricsSnapshot,
  parseOwnerContribution,
  parseOwnerPage,
  parsePage,
  parsePolicy,
  parseStatistics,
  type Candidates,
  type Command,
  type Conditions,
  type Contribution,
  type ContributionClient,
  type ContributionErrorCode,
  type ContributionMetricsSnapshot,
  type ContributionOperationReason,
  type ContributionPage,
  type ContributionPolicy,
  type ContributionStatistics,
  type Create,
  type CustodyBinding,
  type CustodyClient,
  type CustodyErrorCode,
  type CustodyPage,
  type CustodyPolicy,
  type CustodyRequest,
  type ErrorDetailCode,
  type MetricsSnapshot,
  type Operation,
  type OperationsFilter,
  type OwnerContribution,
  type OwnerPage,
  type Page,
  type Policy,
  type ProviderCapacity,
  type Statistics,
} from './storage-utils.js'

export interface StorageDomain {
  storage: Client<StoragePaths>
  contribution: Client<ContributionPaths>
  contributions: ContributionClient
  custody: CustodyClient
}

export function createStorageDomain(options: ApiClientOptions): StorageDomain {
  const storage = createApiClient<StoragePaths>(options)
  const contribution = createApiClient<ContributionPaths>(options)
  return {
    storage,
    contribution,
    contributions: createContributionClient(contribution),
    custody: createCustodyClient(storage),
  }
}
