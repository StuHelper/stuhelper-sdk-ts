import type { Client } from 'openapi-fetch'
import type { components as BillingComponents, paths as BillingPaths } from '../generated/billing.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { BillingComponents, BillingPaths }

export function createBillingDomain(options: ApiClientOptions): Client<BillingPaths> {
  return createApiClient<BillingPaths>(options)
}
