import type { Client } from 'openapi-fetch'
import type { components as QQBindingComponents, paths as QQBindingPaths } from '../generated/qq-binding.gen.js'
import type { components as VerificationComponents, paths as VerificationPaths } from '../generated/verification.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { QQBindingComponents, QQBindingPaths, VerificationComponents, VerificationPaths }

export interface VerificationDomain {
  verification: Client<VerificationPaths>
  qqBinding: Client<QQBindingPaths>
}

export function createVerificationDomain(options: ApiClientOptions): VerificationDomain {
  return {
    verification: createApiClient<VerificationPaths>(options),
    qqBinding: createApiClient<QQBindingPaths>(options),
  }
}

export function fetchVerificationSummary(client: Client<VerificationPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/verification/summary', { signal })
}

export function fetchVerificationSchools(client: Client<VerificationPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/verification/schools', { signal })
}

export function fetchVerificationCredentials(client: Client<VerificationPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/verification/credentials', { signal })
}

export function fetchVerificationApplications(client: Client<VerificationPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/verification/applications', { signal })
}

export function postCancelVerificationApplication(client: Client<VerificationPaths>, id: string, key: string) {
  return client.POST('/api/v1/verification/applications/{id}/cancel', {
    params: { path: { id }, header: { 'Idempotency-Key': key } },
  })
}
