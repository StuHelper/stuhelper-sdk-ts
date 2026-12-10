import type { Client } from 'openapi-fetch'
import type { components as PlatformAdminComponents, paths as PlatformAdminPaths } from '../generated/platform-admin.gen.js'
import type { components as PlatformEligibilityComponents, paths as PlatformEligibilityPaths } from '../generated/platform-eligibility.gen.js'
import type { components as PlatformPolicyComponents, paths as PlatformPolicyPaths } from '../generated/platform-policy.gen.js'
import type { components as PlatformComponents, paths as PlatformPaths } from '../generated/platform.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type {
  PlatformAdminComponents,
  PlatformAdminPaths,
  PlatformComponents,
  PlatformEligibilityComponents,
  PlatformEligibilityPaths,
  PlatformPaths,
  PlatformPolicyComponents,
  PlatformPolicyPaths,
}

export interface PlatformDomain {
  public: Client<PlatformPaths>
  admin: Client<PlatformAdminPaths>
  eligibility: Client<PlatformEligibilityPaths>
  policies: Client<PlatformPolicyPaths>
}

export function createPlatformDomain(options: ApiClientOptions): PlatformDomain {
  return {
    public: createApiClient<PlatformPaths>(options),
    admin: createApiClient<PlatformAdminPaths>(options),
    eligibility: createApiClient<PlatformEligibilityPaths>(options),
    policies: createApiClient<PlatformPolicyPaths>(options),
  }
}

export function fetchSystemCapabilities(client: Client<PlatformPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/system/capabilities', { signal })
}

export function fetchAdminModules(client: Client<PlatformPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/admin/modules', { signal })
}
