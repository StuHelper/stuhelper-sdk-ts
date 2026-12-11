import { QueryClient, type QueryClientConfig, type QueryKey } from '@tanstack/query-core'

export interface QueryScope {
  principalId?: string | null
  schoolId?: string | null
}

export type NormalizedScope = readonly [principalId: string, schoolId: string]

export const anonymousPrincipal = 'anon'
export const globalSchool = 'global'

/** Tiered L1 cache stale durations aligned with ADR-03. */
export const staleTimes = {
  /** Schools, departments, categories, active legal documents (30 min). */
  dictionaries: 30 * 60_000,
  /** Course/teacher directories and filter facets (5 min). */
  directory: 5 * 60_000,
  /** Course/teacher detail pages and 5-dimension rating summaries (60 s). */
  detail: 60_000,
  /** Review feeds, resource directories, and file listings (30 s). */
  feed: 30_000,
  /** Unread notification counters and admin overview metrics (15 s). */
  realtime: 15_000,
  /** Credentials, verification, billing, and guard state (always revalidate). */
  sensitive: 0,
} as const

export function normalizeScope(scope?: QueryScope): NormalizedScope {
  const principal = scope?.principalId?.trim() || anonymousPrincipal
  const school = scope?.schoolId?.trim() || globalSchool
  return [principal, school] as const
}

/**
 * Produce a canonical key-sorted parameter object with empty/undefined values removed
 * so equivalent queries always share one TanStack Query cache entry.
 */
export function normalizeQueryParams<T extends Record<string, unknown> | undefined>(
  params: T,
): Record<string, unknown> {
  if (!params) return {}
  const normalized: Record<string, unknown> = {}
  for (const key of Object.keys(params).sort()) {
    const value = params[key]
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) {
      const cleaned = value.filter((item) => item !== undefined && item !== null && item !== '')
      if (cleaned.length > 0) normalized[key] = cleaned
      continue
    }
    if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      const nested = normalizeQueryParams(value as Record<string, unknown>)
      if (Object.keys(nested).length > 0) normalized[key] = nested
      continue
    }
    normalized[key] = value
  }
  return normalized
}

export function scopedKey(
  scope: QueryScope | undefined,
  domain: string,
  operation?: string,
  params?: Record<string, unknown>,
): QueryKey {
  const [principalId, schoolId] = normalizeScope(scope)
  if (operation === undefined) return [principalId, schoolId, domain] as const
  if (params === undefined) return [principalId, schoolId, domain, operation] as const
  return [principalId, schoolId, domain, operation, normalizeQueryParams(params)] as const
}

/**
 * Unified QueryKey factories enforcing top-level [principalId, schoolId, domain, ...]
 * isolation across Web, Admin, and Mini Program clients.
 */
export const queryKeys = {
  scopePrefix: (scope?: QueryScope) => normalizeScope(scope),
  principalPrefix: (principalId?: string | null) => [principalId?.trim() || anonymousPrincipal] as const,

  platform: {
    all: (scope?: QueryScope) => scopedKey(scope, 'platform'),
    capabilities: (scope?: QueryScope) => scopedKey(scope, 'platform', 'capabilities'),
    modules: (scope?: QueryScope) => scopedKey(scope, 'platform', 'modules'),
    eligibility: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'platform', 'eligibility', params),
  },

  policies: {
    all: (scope?: QueryScope) => scopedKey(scope, 'policies'),
    schema: (scope?: QueryScope) => scopedKey(scope, 'policies', 'schema'),
    list: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'policies', 'list', params),
    revisions: (scope: QueryScope | undefined, key: string, params?: Record<string, unknown>) =>
      scopedKey(scope, 'policies', 'revisions', { key, ...params }),
  },

  session: {
    all: (scope?: QueryScope) => scopedKey(scope, 'session'),
    current: (scope?: QueryScope) => scopedKey(scope, 'session', 'current'),
    consent: (scope?: QueryScope) => scopedKey(scope, 'session', 'consent'),
    navigation: (scope?: QueryScope) => scopedKey(scope, 'session', 'navigation'),
  },

  legal: {
    all: (scope?: QueryScope) => scopedKey(scope, 'legal'),
    document: (scope: QueryScope | undefined, slug: string, locale?: string) =>
      scopedKey(scope, 'legal', 'document', { slug, locale }),
    readingStatus: (scope: QueryScope | undefined, slug: string, locale: string) =>
      scopedKey(scope, 'legal', 'reading-status', { slug, locale }),
  },

  catalog: {
    all: (scope?: QueryScope) => scopedKey(scope, 'catalog'),
    directory: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'catalog', 'directory', params),
    filterOptions: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'catalog', 'filter-options', params),
    object: (scope: QueryScope | undefined, id: string) => scopedKey(scope, 'catalog', 'object', { id }),
    summary: (scope: QueryScope | undefined, id: string) => scopedKey(scope, 'catalog', 'summary', { id }),
    enrollments: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'catalog', 'enrollments', params),
    schedule: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'catalog', 'schedule', params),
  },

  reviews: {
    all: (scope?: QueryScope) => scopedKey(scope, 'reviews'),
    list: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'reviews', 'list', params),
    detail: (scope: QueryScope | undefined, id: string) => scopedKey(scope, 'reviews', 'detail', { id }),
    summary: (scope: QueryScope | undefined, kind: 'course' | 'teacher', id: string) =>
      scopedKey(scope, 'reviews', 'summary', { kind, id }),
    statistics: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'reviews', 'statistics', params),
    composer: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'reviews', 'composer', params),
    mine: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'reviews', 'mine', params),
  },

  resources: {
    all: (scope?: QueryScope) => scopedKey(scope, 'resources'),
    categories: (scope?: QueryScope) => scopedKey(scope, 'resources', 'categories'),
    list: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'resources', 'list', params),
    detail: (scope: QueryScope | undefined, id: string) => scopedKey(scope, 'resources', 'detail', { id }),
    directories: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'resources', 'directories', params),
    mine: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'resources', 'mine', params),
  },

  profiles: {
    all: (scope?: QueryScope) => scopedKey(scope, 'profiles'),
    me: (scope?: QueryScope) => scopedKey(scope, 'profiles', 'me'),
    public: (scope: QueryScope | undefined, id: string) => scopedKey(scope, 'profiles', 'public', { id }),
  },

  favorites: {
    all: (scope?: QueryScope) => scopedKey(scope, 'favorites'),
    folders: (scope?: QueryScope) => scopedKey(scope, 'favorites', 'folders'),
    items: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'favorites', 'items', params),
  },

  notifications: {
    all: (scope?: QueryScope) => scopedKey(scope, 'notifications'),
    list: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'notifications', 'list', params),
    unread: (scope?: QueryScope) => scopedKey(scope, 'notifications', 'unread'),
  },

  verification: {
    all: (scope?: QueryScope) => scopedKey(scope, 'verification'),
    summary: (scope?: QueryScope) => scopedKey(scope, 'verification', 'summary'),
    schools: (scope?: QueryScope) => scopedKey(scope, 'verification', 'schools'),
    credentials: (scope?: QueryScope) => scopedKey(scope, 'verification', 'credentials'),
    applications: (scope?: QueryScope) => scopedKey(scope, 'verification', 'applications'),
  },

  search: {
    all: (scope?: QueryScope) => scopedKey(scope, 'search'),
    query: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'search', 'query', params),
    popular: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'search', 'popular', params),
  },

  groups: {
    all: (scope?: QueryScope) => scopedKey(scope, 'groups'),
    list: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'groups', 'list', params),
  },

  billing: {
    all: (scope?: QueryScope) => scopedKey(scope, 'billing'),
    wallet: (scope?: QueryScope) => scopedKey(scope, 'billing', 'wallet'),
    ledger: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'billing', 'ledger', params),
    orders: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'billing', 'orders', params),
  },

  storage: {
    all: (scope?: QueryScope) => scopedKey(scope, 'storage'),
    custody: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'storage', 'custody', params),
    contributions: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'storage', 'contributions', params),
    lifecyclePolicy: (scope?: QueryScope) => scopedKey(scope, 'storage', 'media-lifecycle-policy'),
  },

  openPlatform: {
    all: (scope?: QueryScope) => scopedKey(scope, 'open-platform'),
    apps: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'open-platform', 'apps', params),
  },

  guard: {
    all: (scope?: QueryScope) => scopedKey(scope, 'guard'),
    readingState: (scope?: QueryScope) => scopedKey(scope, 'guard', 'reading-state'),
    dashboard: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'guard', 'dashboard', params),
    cases: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'guard', 'cases', params),
  },

  moderation: {
    all: (scope?: QueryScope) => scopedKey(scope, 'moderation'),
    queue: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'moderation', 'queue', params),
    task: (scope: QueryScope | undefined, id: string) => scopedKey(scope, 'moderation', 'task', { id }),
  },

  community: {
    all: (scope?: QueryScope) => scopedKey(scope, 'community'),
    posts: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'community', 'posts', params),
    post: (scope: QueryScope | undefined, id: string) => scopedKey(scope, 'community', 'post', { id }),
    comments: (scope: QueryScope | undefined, postId: string, params?: Record<string, unknown>) =>
      scopedKey(scope, 'community', 'comments', { postId, ...params }),
    boyaCourses: (scope?: QueryScope, params?: Record<string, unknown>) =>
      scopedKey(scope, 'community', 'boya-courses', params),
    boyaCourse: (scope: QueryScope | undefined, id: string) =>
      scopedKey(scope, 'community', 'boya-course', { id }),
    boyaMaterials: (scope: QueryScope | undefined, courseId: string, params?: Record<string, unknown>) =>
      scopedKey(scope, 'community', 'boya-materials', { courseId, ...params }),
    adminEntry: (scope: QueryScope | undefined, id: string) =>
      scopedKey(scope, 'community', 'admin-entry', { id }),
    media: (scope: QueryScope | undefined, refId: string) =>
      scopedKey(scope, 'community', 'media', { refId }),
  },

  admin: {
    all: (scope?: QueryScope) => scopedKey(scope, 'admin'),
    overview: (scope?: QueryScope, params?: Record<string, unknown>) => scopedKey(scope, 'admin', 'overview', params),
    userOverview: (scope: QueryScope | undefined, principal: string, params?: Record<string, unknown>) =>
      scopedKey(scope, 'admin', 'user-overview', { principal, ...params }),
  },
} as const

/** Create a host-agnostic TanStack QueryClient with StuHelper defaults. */
export function createScopedQueryClient(config: QueryClientConfig = {}): QueryClient {
  return new QueryClient({
    ...config,
    defaultOptions: {
      ...config.defaultOptions,
      queries: {
        staleTime: staleTimes.feed,
        gcTime: 10 * 60_000,
        retry: false,
        refetchOnWindowFocus: false,
        ...config.defaultOptions?.queries,
      },
      mutations: {
        retry: false,
        ...config.defaultOptions?.mutations,
      },
    },
  })
}

/**
 * Synchronously remove every cached entry for a previous (principalId, schoolId) scope
 * and cancel any in-flight queries — e.g. when switching ?school= without signing out.
 * Removal happens once synchronously so same-tick reads see empty state while new scope writes
 * started after this call are never wiped.
 */
export async function clearScopeQueries(queryClient: QueryClient, scope: QueryScope): Promise<void> {
  const queryKey = queryKeys.scopePrefix(scope)
  const cancelling = queryClient.cancelQueries({ queryKey })
  queryClient.removeQueries({ queryKey })
  await cancelling
}

/**
 * Synchronously wipe the entire query cache and cancel in-flight requests on sign-out,
 * session 401/403 revocation, or principal switch (CACHE-SCOPE-01).
 * Clears once synchronously so subsequent writes for a newly signed-in account survive.
 */
export async function resetAccountCache(queryClient: QueryClient): Promise<void> {
  const cancelling = queryClient.cancelQueries()
  queryClient.clear()
  await cancelling
}
