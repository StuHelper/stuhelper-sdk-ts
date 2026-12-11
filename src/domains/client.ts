import type { Client } from 'openapi-fetch'
import {
  GuardChallengeCoordinator,
  type ChallengeHandler,
  type GuardCoordinatorOptions,
} from '../guard.js'
import type { paths as BillingPaths } from '../generated/billing.gen.js'
import type { paths as CommunityPaths } from '../generated/community.gen.js'
import type { paths as FavoritesPaths } from '../generated/favorites.gen.js'
import type { paths as GroupsPaths } from '../generated/groups.gen.js'
import type { paths as LegalPaths } from '../generated/legal.gen.js'
import type { paths as MediaPaths } from '../generated/media.gen.js'
import type { paths as ModerationPaths } from '../generated/moderation.gen.js'
import type { paths as NotificationsPaths } from '../generated/notifications.gen.js'
import type { paths as OpenPlatformPaths } from '../generated/open-platform.gen.js'
import type { paths as PlatformPolicyPaths } from '../generated/platform-policy.gen.js'
import type { paths as ResourcesPaths } from '../generated/resources.gen.js'
import type { paths as SearchPaths } from '../generated/search.gen.js'
import type { paths as SessionPaths } from '../generated/session.gen.js'
import {
  HttpClient,
  unwrapApiResponse,
  type ApiClientOptions,
  type EtagMemoryCache,
  type Transport,
} from '../transport/index.js'
import { createAdminDomain, type AdminDomain } from './admin.js'
import { createBillingDomain } from './billing.js'
import { createCatalogDomain, type CatalogDomain } from './catalog.js'
import { createCommunityDomain } from './community.js'
import { createFavoritesDomain } from './favorites.js'
import { createGroupsDomain } from './groups.js'
import { createGuardDomain, type GuardDomain } from './guard.js'
import { createLegalDomain } from './legal.js'
import { createMediaDomain } from './media.js'
import { createModerationDomain } from './moderation.js'
import { createNotificationsDomain } from './notifications.js'
import { createOpenPlatformDomain } from './open-platform.js'
import { createPlatformDomain, type PlatformDomain } from './platform.js'
import { createProfilesDomain, type ProfilesDomain } from './profiles.js'
import { createResourcesDomain } from './resources.js'
import { createReviewsDomain, type ReviewsDomain } from './reviews.js'
import { createSearchDomain } from './search.js'
import { createSessionDomain } from './session.js'
import { createStorageDomain, type StorageDomain } from './storage.js'
import { createVerificationDomain, type VerificationDomain } from './verification.js'

export interface SdkClientOptions extends ApiClientOptions {
  /**
   * Optional interactive Guard challenge handler. When provided and `guard` is not explicitly
   * passed, createSdkClient wires a shared GuardChallengeCoordinator backed by `sdk.guard.verifyChallenge`.
   */
  onChallenge?: ChallengeHandler
  /** Optional GuardChallengeCoordinator settings used when auto-wiring via `onChallenge`. */
  guardOptions?: Omit<GuardCoordinatorOptions, 'onChallenge' | 'verifyChallenge'>
}

export interface SdkClient {
  readonly transport: Transport
  readonly http: HttpClient
  readonly guardCoordinator?: GuardChallengeCoordinator
  readonly etagCache?: EtagMemoryCache
  /** Unwrap a typed openapi-fetch result or throw a normalized RFC 9457 ApiError (with 429 retryAfter). */
  readonly unwrap: typeof unwrapApiResponse
  /** Await a typed domain client request and return its data, throwing normalized RFC 9457 ApiError on failure. */
  readonly call: <TData>(
    request: Promise<{ data?: TData; error?: unknown; response: Response }>,
    options?: { write?: boolean },
  ) => Promise<TData>
  readonly catalog: CatalogDomain
  readonly reviews: ReviewsDomain
  readonly resources: Client<ResourcesPaths>
  readonly media: Client<MediaPaths>
  readonly storage: StorageDomain
  readonly verification: VerificationDomain
  readonly profiles: ProfilesDomain
  readonly community: Client<CommunityPaths>
  readonly favorites: Client<FavoritesPaths>
  readonly notifications: Client<NotificationsPaths>
  readonly search: Client<SearchPaths>
  readonly groups: Client<GroupsPaths>
  readonly billing: Client<BillingPaths>
  readonly openPlatform: Client<OpenPlatformPaths>
  readonly legal: Client<LegalPaths>
  readonly session: Client<SessionPaths>
  readonly guard: GuardDomain
  readonly moderation: Client<ModerationPaths>
  readonly platform: PlatformDomain
  readonly policies: Client<PlatformPolicyPaths>
  readonly admin: AdminDomain
}

/**
 * Unified SDK factory composing host transport, standard client/auth/guard/encoding headers,
 * GuardChallengeCoordinator (403 challenge_required suspend/replay), ETag/304 cache,
 * RFC 9457 ProblemDetails error normalization, and all typed OpenAPI domain clients.
 */
export function createSdkClient(options: SdkClientOptions): SdkClient {
  const { onChallenge, guardOptions, ...baseApiOptions } = options

  // Guard challenge verification itself never goes through GuardChallengeCoordinator.
  const guardDomain = createGuardDomain({ ...baseApiOptions, guard: undefined })
  const wrappedOnChallenge: ChallengeHandler | undefined = onChallenge
    ? async (challenge, signal) => {
        const proof = await onChallenge(challenge, signal)
        if (!proof) return null
        if (proof.clientType === undefined && baseApiOptions.client === 'wechat_miniprogram') {
          return { ...proof, clientType: 'wechat_miniprogram' }
        }
        return proof
      }
    : undefined
  const guardCoordinator = baseApiOptions.guard ?? (
    wrappedOnChallenge
      ? new GuardChallengeCoordinator({
          ...guardOptions,
          onChallenge: wrappedOnChallenge,
          verifyChallenge: (input, signal) => guardDomain.verifyChallenge(input, signal),
        })
      : undefined
  )

  const sharedOptions: ApiClientOptions = {
    ...baseApiOptions,
    guard: guardCoordinator,
  }

  const http = new HttpClient(sharedOptions.transport, {
    client: sharedOptions.client,
    guard: guardCoordinator,
    etagCache: sharedOptions.etagCache,
    onUnavailable: sharedOptions.onUnavailable,
    onDenied: sharedOptions.onDenied,
    defaultHeaders: sharedOptions.defaultHeaders,
  })

  const platform = createPlatformDomain(sharedOptions)

  return {
    transport: sharedOptions.transport,
    http,
    guardCoordinator,
    etagCache: sharedOptions.etagCache,
    unwrap: unwrapApiResponse,
    async call<TData>(
      request: Promise<{ data?: TData; error?: unknown; response: Response }>,
      callOptions?: { write?: boolean },
    ): Promise<TData> {
      return unwrapApiResponse(await request, callOptions)
    },
    catalog: createCatalogDomain(sharedOptions),
    reviews: createReviewsDomain(sharedOptions),
    resources: createResourcesDomain(sharedOptions),
    media: createMediaDomain(sharedOptions),
    storage: createStorageDomain(sharedOptions),
    verification: createVerificationDomain(sharedOptions),
    profiles: createProfilesDomain(sharedOptions),
    community: createCommunityDomain(sharedOptions),
    favorites: createFavoritesDomain(sharedOptions),
    notifications: createNotificationsDomain(sharedOptions),
    search: createSearchDomain(sharedOptions),
    groups: createGroupsDomain(sharedOptions),
    billing: createBillingDomain(sharedOptions),
    openPlatform: createOpenPlatformDomain(sharedOptions),
    legal: createLegalDomain(sharedOptions),
    session: createSessionDomain(sharedOptions),
    guard: guardDomain,
    moderation: createModerationDomain(sharedOptions),
    platform,
    policies: platform.policies,
    admin: createAdminDomain(sharedOptions),
  }
}
