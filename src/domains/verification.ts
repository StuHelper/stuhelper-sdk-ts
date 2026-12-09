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
