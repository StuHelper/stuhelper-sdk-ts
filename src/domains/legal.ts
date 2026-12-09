import type { Client } from 'openapi-fetch'
import type { components as LegalComponents, paths as LegalPaths } from '../generated/legal.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { LegalComponents, LegalPaths }

export function createLegalDomain(options: ApiClientOptions): Client<LegalPaths> {
  return createApiClient<LegalPaths>(options)
}
