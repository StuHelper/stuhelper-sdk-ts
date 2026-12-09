import type { Client } from 'openapi-fetch'
import type { components as GuardComponents, paths as GuardPaths } from '../generated/guard.gen.js'
import type { components as InformationQueryComponents, paths as InformationQueryPaths } from '../generated/information-query.gen.js'
import type { components as MediaComponents, paths as MediaPaths } from '../generated/media.gen.js'
import type { components as ModerationComponents, paths as ModerationPaths } from '../generated/moderation.gen.js'
import type { components as PlatformAdminComponents, paths as PlatformAdminPaths } from '../generated/platform-admin.gen.js'
import type { components as PlatformEligibilityComponents, paths as PlatformEligibilityPaths } from '../generated/platform-eligibility.gen.js'
import type { components as PlatformPolicyComponents, paths as PlatformPolicyPaths } from '../generated/platform-policy.gen.js'
import type { components as SessionComponents, paths as SessionPaths } from '../generated/session.gen.js'
import { createApiClient, unwrapApiResponse, type ApiClientOptions } from '../transport/index.js'

export type {
  GuardComponents,
  GuardPaths,
  InformationQueryComponents,
  InformationQueryPaths,
  MediaComponents,
  MediaPaths,
  ModerationComponents,
  ModerationPaths,
  PlatformAdminComponents,
  PlatformAdminPaths,
  PlatformEligibilityComponents,
  PlatformEligibilityPaths,
  PlatformPolicyComponents,
  PlatformPolicyPaths,
  SessionComponents,
  SessionPaths,
}

export type AdminOverview = SessionComponents['schemas']['AdminOverview']
export type AdminUserOverview = SessionComponents['schemas']['AdminUserOverview']

export interface AdminDomain {
  session: Client<SessionPaths>
  platform: Client<PlatformAdminPaths>
  eligibility: Client<PlatformEligibilityPaths>
  policies: Client<PlatformPolicyPaths>
  moderation: Client<ModerationPaths>
  informationQuery: Client<InformationQueryPaths>
  guard: Client<GuardPaths>
  media: Client<MediaPaths>
  getOverview: (schoolId?: string, signal?: AbortSignal) => Promise<AdminOverview>
  getUserOverview: (principal: string, schoolId?: string, signal?: AbortSignal) => Promise<AdminUserOverview>
}

export function createAdminDomain(options: ApiClientOptions): AdminDomain {
  const session = createApiClient<SessionPaths>(options)
  return {
    session,
    platform: createApiClient<PlatformAdminPaths>(options),
    eligibility: createApiClient<PlatformEligibilityPaths>(options),
    policies: createApiClient<PlatformPolicyPaths>(options),
    moderation: createApiClient<ModerationPaths>(options),
    informationQuery: createApiClient<InformationQueryPaths>(options),
    guard: createApiClient<GuardPaths>(options),
    media: createApiClient<MediaPaths>(options),
    async getOverview(schoolId, signal) {
      const result = await session.GET('/api/v1/admin/overview', {
        params: { query: schoolId ? { school_id: schoolId } : undefined },
        signal,
      })
      return unwrapApiResponse(result)
    },
    async getUserOverview(principal, schoolId, signal) {
      const result = await session.GET('/api/v1/admin/users/{principal}/overview', {
        params: {
          path: { principal },
          query: schoolId ? { school_id: schoolId } : undefined,
        },
        signal,
      })
      return unwrapApiResponse(result)
    },
  }
}
